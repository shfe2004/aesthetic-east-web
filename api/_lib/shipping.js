// /api/_lib/shipping.js —— 运费报价的"目的地标记"和下单时的核对（create-checkout-session.js 使用）
import { toCents, CheckoutError, ServerConfigError } from './common.js';

// 询价时（shipping-rates.js）把顾客"填写的"州 + 邮编前五位写进这张 Shippo shipment 的 metadata；
// 下单时拿顾客提交的州/邮编重新生成同样的标记来比对。
//
// 为什么不直接比对 Shippo 返回的 address_to.zip：Shippo 开了地址校验（validate:true）后，
// 会把邮编按 USPS 数据库"纠正"（例如爱达荷州议会大厦 700 W Jefferson St 填 83702，USPS 的
// 正确邮编是 83720），纠正后的邮编跟顾客填的不同，但这是地址本身没问题，不该拒绝下单。
// 标记记录的是"这份报价是为哪个填写的目的地询的价"，不受 USPS 纠正影响，同样能防止
// 拿别的地址的便宜报价来下单。
export function destinationTag(state, zip) {
  return `to=${String(state || '').toUpperCase()}-${String(zip || '').slice(0, 5)}`;
}

// 向 Shippo 取回前台询价时生成的那张 shipment，确认：
//   - 顾客选的 rateId 确实属于这张 shipment（不能拿别的订单/别的地址的便宜报价）
//   - 这张 shipment 是为顾客现在提交的这个目的地（州 + 邮编）询的价
//   - 包裹信息跟前台提交的一致（订单里存的包裹信息就是询价用的那份）
// 满额包邮时：服务器自己选这张 shipment 里最便宜的那个，不看顾客点的是哪个。
export async function verifyShipping(ship, customer, freeShipping) {
  // reason / detail 只写进服务器日志方便排查（不含街道、姓名等个人信息），顾客看到的仍是同一句友好提示
  const bad = (reason, detail) => {
    console.warn('运费核对未通过:', reason, detail ? JSON.stringify(detail) : '');
    return new CheckoutError('shipping_invalid', '运费报价已失效，请重新选择快递方式。', 409);
  };
  if (!ship || typeof ship.shipmentId !== 'string' || !ship.shipmentId) throw bad('no_shipment_id');
  const token = process.env.SHIPPO_API_TOKEN;
  if (!token) throw new ServerConfigError('服务器还没配置 SHIPPO_API_TOKEN。');

  const resp = await fetch(`https://api.goshippo.com/shipments/${encodeURIComponent(ship.shipmentId)}`, {
    headers: { Authorization: `ShippoToken ${token}` }
  });
  if (!resp.ok) throw bad('shipment_fetch_failed', { status: resp.status });
  const sh = await resp.json();

  // 目的地：新报价带标记，按标记比对；没有标记的旧报价（部署前询的价）退回到比对 Shippo 记录的州/邮编
  const tag = typeof sh.metadata === 'string' ? sh.metadata : '';
  if (tag.startsWith('to=')) {
    const want = destinationTag(customer.state, customer.zip);
    if (tag !== want) throw bad('destination_mismatch', { quoted: tag, submitted: want });
  } else {
    const to = sh.address_to || {};
    if (String(to.state || '').toUpperCase() !== customer.state
        || String(to.zip || '').slice(0, 5) !== customer.zip.slice(0, 5)) {
      throw bad('address_mismatch_legacy', { shippoState: to.state, shippoZip: to.zip, state: customer.state, zip: customer.zip });
    }
  }

  const rates = (sh.rates || [])
    .filter(r => r && r.amount && String(r.currency || 'USD').toUpperCase() === 'USD')
    .map(r => ({
      rateId: r.object_id,
      carrier: r.provider || '',
      service: (r.servicelevel && r.servicelevel.name) || '',
      amountCents: toCents(parseFloat(r.amount))
    }))
    .sort((a, b) => a.amountCents - b.amountCents);
  if (rates.length === 0) throw bad('no_rates');

  const chosen = freeShipping ? rates[0] : rates.find(r => r.rateId === ship.rateId);
  if (!chosen) throw bad('rate_not_in_shipment');

  // 包裹：必须跟这张 shipment 里的包裹一致
  const sp = (sh.parcels && sh.parcels[0]) || null;
  const cp = ship.parcel || null;
  if (!sp || !cp) throw bad('no_parcel');
  const same = (a, b) => Math.abs(Number(a) - Number(b)) < 0.01;
  if (!same(sp.weight, cp.weightG) || !same(sp.length, cp.length) || !same(sp.width, cp.width) || !same(sp.height, cp.height)) {
    throw bad('parcel_mismatch', { shippo: [sp.weight, sp.length, sp.width, sp.height], submitted: [cp.weightG, cp.length, cp.width, cp.height] });
  }

  return {
    shipmentId: sh.object_id, rateId: chosen.rateId,
    carrier: chosen.carrier, service: chosen.service, amountCents: chosen.amountCents,
    parcel: { length: cp.length, width: cp.width, height: cp.height, weightG: cp.weightG }
  };
}
