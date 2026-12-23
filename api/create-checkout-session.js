// /api/create-checkout-session.js
// Vercel Serverless Function —— 顾客在结算页点"前往安全付款"时调用。
//
// 做的事（顺序很重要）：
//   1. 校验顾客填的信息（收货地址、邮箱等）
//   2. 【价格全部由服务器重算】只接收"买什么、买几件"，单价/折扣/阶梯价/税/包邮一律不采信前端传来的数字
//   3. 【运费由 Shippo 核实】向 Shippo 取回这次询价，确认顾客选的快递方式确实属于这个收货地址，
//      金额用 Shippo 返回的，不用前端传来的
//   4. 在数据库建一条"待付款"订单，同时预留（扣减）库存——库存不够整单失败
//   5. 创建 Stripe Checkout 付款页，把顾客带过去。付款页 31 分钟后自动过期，库存预留 35 分钟
//   6. 真正的"收到钱"由 stripe-webhook.js 确认，这里不会把订单标成已付款
//
// 需要的环境变量见 _lib/common.js 顶部注释。

import crypto from 'node:crypto';
import {
  sbRequest, sbRpc, stripeRequest, loadCatalog, priceCart, toCents,
  CheckoutError, ServerConfigError
} from './_lib/common.js';

const US_STATES = new Set(('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY').split(' '));
const SESSION_MINUTES = 31;       // Stripe 要求付款页有效期至少 30 分钟
const MAX_PENDING_PER_IP = 5;     // 同一个 IP 同时最多占用几张"待付款"订单（防恶意刷单占库存）

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  let orderId = null;
  let orderCreated = false;
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});

    // ---- 1. 顾客信息 ----
    const customer = validateCustomer(body.customer);
    const lang = body.lang === 'zh' ? 'zh' : 'en';
    const ip = String((req.headers['x-forwarded-for'] || '')).split(',')[0].trim()
      || (req.socket && req.socket.remoteAddress) || null;

    // ---- 2. 清理过期订单；同一邮箱重试时先作废上一张待付款订单；限制同一 IP 的并发占用 ----
    await sbRpc('expire_stale_orders').catch(() => {});
    await retireOldPendingOrders(customer.email, ip);

    // ---- 3. 服务器重新计价 ----
    const rawItems = Array.isArray(body.items) ? body.items : [];
    const productIds = [...new Set(rawItems.map(i => i && i.productId).filter(x => typeof x === 'string' && x))];
    if (productIds.length === 0) throw new CheckoutError('empty_cart', '购物车是空的。');
    const catalog = await loadCatalog(productIds);
    const priced = priceCart(rawItems, catalog);

    // ---- 4. 运费：满额包邮由服务器按同一规则判断，运费金额由 Shippo 核实 ----
    const threshold = catalog.settings.freeShippingThreshold;
    const freeShipping = threshold !== null && priced.eligibleSubtotalCents >= toCents(threshold);
    const shipping = await verifyShipping(body.shipping, customer, freeShipping);
    const shippingCents = freeShipping ? 0 : shipping.amountCents;

    // ---- 5. 税：目前仍按后台设置的固定税率（等会计师确认税务方案后再改，见 TAX_NOTE） ----
    const taxCents = Math.round((priced.subtotalCents / 100) * catalog.settings.taxRate * 100);
    const totalCents = priced.subtotalCents + taxCents + shippingCents;

    // 顾客页面上看到的合计和服务器算出来的不一致（比如刚好改了价/促销结束）：不扣款，让前台刷新后重新确认
    if (body.expectedTotalCents !== undefined && Number(body.expectedTotalCents) !== totalCents) {
      throw new CheckoutError('price_changed', '商品价格或运费刚刚有变化，请核对最新金额后再付款。', 409, {
        serverTotalCents: totalCents
      });
    }

    // ---- 6. 建待付款订单 + 预留库存 ----
    orderId = 'ORD-' + Date.now().toString(36).toUpperCase() + '-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    const orderPayload = {
      id: orderId,
      first_name: customer.firstName, last_name: customer.lastName,
      email: customer.email, phone: customer.phone,
      address: customer.address, address2: customer.address2 || null,
      city: customer.city, state: customer.state, zip: customer.zip,
      subtotal: priced.subtotalCents / 100,
      tax: taxCents / 100,
      total: totalCents / 100,
      shipping_cost: shippingCents / 100,
      // 包邮订单顾客看到的运费是 $0，但你实际要付 Shippo 报价；这里记真实成本，方便对账
      shipping_cost_actual: shipping.amountCents / 100,
      shipping_carrier: shipping.carrier,
      shipping_service: shipping.service,
      shippo_rate_id: shipping.rateId,
      shippo_shipment_id: shipping.shipmentId,
      shipping_parcel: shipping.parcel,
      needs_manual_shipping: false,
      client_ip: ip
    };
    const itemsPayload = priced.lines.map(l => ({
      product_id: l.productId,
      title: l.title,
      unit_price: l.unitCents / 100,
      qty: l.qty,
      variant_shape: l.shape,
      variant_size: l.size
    }));

    try {
      await sbRpc('create_pending_order', { p_order: orderPayload, p_items: itemsPayload });
    } catch (err) {
      const msg = (err.body && err.body.message) || '';
      if (msg.indexOf('库存不足') !== -1) throw new CheckoutError('out_of_stock', msg, 409);
      throw err;
    }
    orderCreated = true;

    // ---- 7. 创建 Stripe Checkout 付款页 ----
    const siteUrl = (process.env.SITE_URL || `https://${req.headers.host}`).replace(/\/+$/, '');
    const pct = (catalog.settings.taxRate * 100).toFixed(2).replace(/\.?0+$/, '');
    const lineItems = priced.lines.map(l => ({
      quantity: l.qty,
      price_data: {
        currency: 'usd',
        unit_amount: l.unitCents,
        product_data: {
          name: truncate(l.title, 120),
          ...(l.shape ? { description: `${l.shape} / ${l.size}` } : {}),
          metadata: { product_id: l.productId }
        }
      }
    }));
    if (shippingCents > 0) {
      lineItems.push({
        quantity: 1,
        price_data: {
          currency: 'usd', unit_amount: shippingCents,
          product_data: { name: truncate(`Shipping — ${shipping.carrier} ${shipping.service}`.trim(), 120) }
        }
      });
    }
    if (taxCents > 0) {
      lineItems.push({
        quantity: 1,
        price_data: { currency: 'usd', unit_amount: taxCents, product_data: { name: `Sales tax (${pct}%)` } }
      });
    }

    const policyText = lang === 'zh'
      ? '付款即表示您同意本店的配送与退货政策（网站页脚可查看）。个性化定制商品除质量问题外不支持退换。'
      : 'By paying you agree to our Shipping & Returns Policy (see the website footer). Personalized items are final sale except for defects.';

    const session = await stripeRequest('POST', 'checkout/sessions', {
      mode: 'payment',
      line_items: lineItems,
      customer_email: customer.email,
      client_reference_id: orderId,
      metadata: { order_id: orderId },
      payment_intent_data: {
        metadata: { order_id: orderId },
        description: `Order ${orderId}`,
        receipt_email: customer.email
      },
      success_url: `${siteUrl}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${siteUrl}/?checkout=cancelled`,
      expires_at: Math.floor(Date.now() / 1000) + SESSION_MINUTES * 60,
      locale: lang === 'zh' ? 'zh' : 'en',
      billing_address_collection: 'auto',
      submit_type: 'pay',
      custom_text: { submit: { message: policyText } }
    }, { idempotencyKey: `create-session-${orderId}` });

    await sbRequest(`orders?id=eq.${encodeURIComponent(orderId)}`, {
      method: 'PATCH', body: { stripe_session_id: session.id }
    });

    res.status(200).json({ url: session.url, orderId, livemode: !!session.livemode });
  } catch (err) {
    // 订单已经建好（库存已预留）但后面的步骤失败了：立刻把库存放回去，别让它白白占着
    if (orderCreated && orderId) {
      await sbRpc('release_order_stock', { p_order_id: orderId, p_new_status: 'payment_failed' }).catch(() => {});
    }
    if (err instanceof CheckoutError) {
      res.status(err.status).json({ error: err.message, code: err.code, ...err.extra });
      return;
    }
    if (err instanceof ServerConfigError) {
      console.error('支付配置缺失:', err.message);
      res.status(500).json({ error: '支付功能暂时不可用，请稍后再试或联系客服。', code: 'not_configured' });
      return;
    }
    console.error('创建付款页失败:', err);
    res.status(500).json({ error: '创建付款页面失败，请稍后再试。', code: 'server_error' });
  }
}

// TAX_NOTE：税费目前沿用"后台设置的一个固定税率 × 商品小计"，跟改造前完全一致（运费不计税）。
// 这对外州订单并不准确，税务方案要等会计师确认后再改——改的时候只需要动上面第 5 步这一处，
// 或者改用 Stripe Tax。正式收款前必须先解决。

function truncate(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

function validateCustomer(c) {
  c = c || {};
  const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const out = {
    firstName: str(c.firstName, 60), lastName: str(c.lastName, 60),
    email: str(c.email, 120).toLowerCase(), phone: str(c.phone, 30),
    address: str(c.address, 100), address2: str(c.address2, 100),
    city: str(c.city, 60), state: str(c.state, 2).toUpperCase(), zip: str(c.zip, 10)
  };
  if (!out.firstName || !out.lastName) throw new CheckoutError('bad_customer', '请填写姓名。');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email)) throw new CheckoutError('bad_customer', '邮箱格式不正确。');
  if (!out.address || !out.city) throw new CheckoutError('bad_customer', '请填写完整的收货地址。');
  if (!US_STATES.has(out.state)) throw new CheckoutError('bad_customer', '收货州无效（目前仅支持美国本土配送）。');
  if (!/^\d{5}(-\d{4})?$/.test(out.zip)) throw new CheckoutError('bad_customer', '邮编格式不正确。');
  return out;
}

// 同一邮箱已有"待付款"订单（顾客返回后重新点付款）：先让旧付款页作废、库存放回，再建新订单，
// 否则顾客自己占着最后一件货，重试时反而提示"库存不足"。同一个 IP 同时挂着太多待付款订单则拒绝。
async function retireOldPendingOrders(email, ip) {
  const pending = await sbRequest(
    'orders?status=eq.awaiting_payment&select=id,email,client_ip,stripe_session_id&order=created_at.desc&limit=200'
  );
  const mine = (pending || []).filter(o => String(o.email || '').toLowerCase() === email);
  for (const o of mine) {
    if (o.stripe_session_id) {
      await stripeRequest('POST', `checkout/sessions/${encodeURIComponent(o.stripe_session_id)}/expire`, {}).catch(() => {});
    }
    await sbRpc('release_order_stock', { p_order_id: o.id, p_new_status: 'cancelled' }).catch(() => {});
  }
  if (ip) {
    const remaining = (pending || []).filter(o => !mine.includes(o) && o.client_ip === ip);
    if (remaining.length >= MAX_PENDING_PER_IP) {
      throw new CheckoutError('rate_limited', '请求过于频繁，请稍后再试。', 429);
    }
  }
}

// 向 Shippo 取回前台询价时生成的那张 shipment，确认：
//   - 顾客选的 rateId 确实属于这张 shipment（不能拿别的订单/别的地址的便宜报价）
//   - 这张 shipment 的收货州/邮编跟现在提交的地址一致
//   - 包裹信息跟前台提交的一致（订单里存的包裹信息就是询价用的那份）
// 满额包邮时：服务器自己选这张 shipment 里最便宜的那个，不看顾客点的是哪个。
async function verifyShipping(ship, customer, freeShipping) {
  const bad = () => new CheckoutError('shipping_invalid', '运费报价已失效，请重新选择快递方式。', 409);
  if (!ship || typeof ship.shipmentId !== 'string' || !ship.shipmentId) throw bad();
  const token = process.env.SHIPPO_API_TOKEN;
  if (!token) throw new ServerConfigError('服务器还没配置 SHIPPO_API_TOKEN。');

  const resp = await fetch(`https://api.goshippo.com/shipments/${encodeURIComponent(ship.shipmentId)}`, {
    headers: { Authorization: `ShippoToken ${token}` }
  });
  if (!resp.ok) throw bad();
  const sh = await resp.json();

  const to = sh.address_to || {};
  if (String(to.state || '').toUpperCase() !== customer.state
      || String(to.zip || '').slice(0, 5) !== customer.zip.slice(0, 5)) throw bad();

  const rates = (sh.rates || [])
    .filter(r => r && r.amount && String(r.currency || 'USD').toUpperCase() === 'USD')
    .map(r => ({
      rateId: r.object_id,
      carrier: r.provider || '',
      service: (r.servicelevel && r.servicelevel.name) || '',
      amountCents: toCents(parseFloat(r.amount))
    }))
    .sort((a, b) => a.amountCents - b.amountCents);
  if (rates.length === 0) throw bad();

  const chosen = freeShipping ? rates[0] : rates.find(r => r.rateId === ship.rateId);
  if (!chosen) throw bad();

  // 包裹：必须跟这张 shipment 里的包裹一致
  const sp = (sh.parcels && sh.parcels[0]) || null;
  const cp = ship.parcel || null;
  if (!sp || !cp) throw bad();
  const same = (a, b) => Math.abs(Number(a) - Number(b)) < 0.01;
  if (!same(sp.weight, cp.weightG) || !same(sp.length, cp.length) || !same(sp.width, cp.width) || !same(sp.height, cp.height)) throw bad();

  return {
    shipmentId: sh.object_id, rateId: chosen.rateId,
    carrier: chosen.carrier, service: chosen.service, amountCents: chosen.amountCents,
    parcel: { length: cp.length, width: cp.width, height: cp.height, weightG: cp.weightG }
  };
}
