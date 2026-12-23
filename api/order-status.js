// /api/order-status.js
// 顾客付完款被 Stripe 带回网站后，前台用这个接口取"订单清单"来显示。
//   GET /api/order-status?session_id=cs_xxx
//
// 凭 Stripe 会话号查询：会话号是 Stripe 生成的一长串随机字符，只有付款的那位顾客的浏览器
// 知道（在跳回来的网址里），别人猜不到，所以不需要登录就能安全地查看自己的订单。
//
// 如果订单还显示"等待付款"（Webhook 还没到——通常只慢几秒），这里会主动向 Stripe 核实一次：
// Stripe 说已经付款了，就当场确认收款。这是 Webhook 之外的第二条保险，两条路径共用同一个
// 幂等的确认函数，不会重复处理。

import { sbRequest, stripeRequest, fulfillPaidSession, ServerConfigError } from './_lib/common.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const sessionId = String((req.query && req.query.session_id) || '');
  if (!/^cs_(test|live)_[A-Za-z0-9]{10,200}$/.test(sessionId)) {
    res.status(400).json({ error: 'invalid session_id' });
    return;
  }

  try {
    let order = await fetchOrder(sessionId);
    if (!order) {
      res.status(404).json({ error: 'order not found' });
      return;
    }

    if (order.status === 'awaiting_payment') {
      try {
        const session = await stripeRequest('GET', `checkout/sessions/${encodeURIComponent(sessionId)}`);
        if (session.payment_status === 'paid') {
          await fulfillPaidSession(session);
          order = await fetchOrder(sessionId);
        }
      } catch (err) {
        if (!(err instanceof ServerConfigError)) console.error('向 Stripe 核实付款状态失败:', err.message);
      }
    }

    const items = await sbRequest(
      `order_items?order_id=eq.${encodeURIComponent(order.id)}&select=product_id,title,unit_price,qty,variant_shape,variant_size&order=id.asc`
    );
    const settings = await sbRequest('site_settings?select=tax_rate,ship_promise_hours&limit=1').catch(() => []);
    const s = (settings && settings[0]) || {};

    // 只返回前台订单清单要显示的字段（不返回内部字段，比如 client_ip、Stripe 支付号）
    res.status(200).json({
      status: order.status,
      paid: !['awaiting_payment', 'expired', 'payment_failed', 'cancelled'].includes(order.status),
      order: {
        id: order.id,
        first_name: order.first_name, last_name: order.last_name, email: order.email,
        address: order.address, address2: order.address2, city: order.city, state: order.state, zip: order.zip,
        subtotal: Number(order.subtotal), tax: Number(order.tax), shipping_cost: Number(order.shipping_cost),
        total: Number(order.total),
        freeShippingApplied: Number(order.shipping_cost) === 0 && Number(order.shipping_cost_actual || 0) > 0,
        shipping_carrier: order.shipping_carrier, shipping_service: order.shipping_service,
        needs_manual_shipping: !!order.needs_manual_shipping
      },
      items: items || [],
      taxRate: s.tax_rate !== undefined && s.tax_rate !== null ? parseFloat(s.tax_rate) : null,
      shipPromiseHours: s.ship_promise_hours || null
    });
  } catch (err) {
    console.error('查询订单状态失败:', err);
    res.status(500).json({ error: 'server error' });
  }
}

async function fetchOrder(sessionId) {
  const rows = await sbRequest(`orders?stripe_session_id=eq.${encodeURIComponent(sessionId)}&select=*&limit=1`);
  return rows && rows[0] ? rows[0] : null;
}
