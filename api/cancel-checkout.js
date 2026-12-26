// /api/cancel-checkout.js
// 顾客在 Stripe 付款页点"返回"（或浏览器后退）回到网站时，前台调用这个接口：
//   POST { session_id: "cs_xxx" }
// 立刻让那张付款页作废，并把预留的库存放回去——不用等 31 分钟自然过期。
//
// 安全顺序（防止"顾客刚好在这一刻付了款"被误取消）：
//   1. 先向 Stripe 查：已付款 -> 走确认收款流程，绝不取消。
//   2. 付款页还开着 -> 先让 Stripe 把它作废（Stripe 是唯一的裁判：一旦作废就不可能再付款）。
//   3. 确认作废成功之后，才释放库存。作废失败且页面其实已完成付款 -> 当作已付款处理。
// 会话号是 Stripe 生成的随机长串，只有这位顾客的浏览器知道，所以不需要登录。

import { sbRequest, sbRpc, stripeRequest, fulfillPaidSession, ServerConfigError } from './_lib/common.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ error: 'Method not allowed' }); return; }
  const sessionId = String((req.body && req.body.session_id) || '');
  if (!/^cs_(test|live)_[A-Za-z0-9]{10,200}$/.test(sessionId)) {
    res.status(400).json({ error: 'invalid session_id' });
    return;
  }

  try {
    const rows = await sbRequest(`orders?stripe_session_id=eq.${encodeURIComponent(sessionId)}&select=id,status&limit=1`);
    const order = rows && rows[0];
    if (!order) { res.status(404).json({ error: 'order not found' }); return; }
    // 已经不是"等待付款"（已付款 / 已过期 / 已取消）：什么都不用做，如实告知当前状态
    if (order.status !== 'awaiting_payment') { res.status(200).json({ status: order.status, released: false }); return; }

    let session = await stripeRequest('GET', `checkout/sessions/${encodeURIComponent(sessionId)}`);
    if (session.payment_status === 'paid') {
      await fulfillPaidSession(session);
      res.status(200).json({ status: 'paid', released: false });
      return;
    }

    if (session.status === 'open') {
      try {
        await stripeRequest('POST', `checkout/sessions/${encodeURIComponent(sessionId)}/expire`, {});
      } catch (err) {
        // 作废失败：可能顾客恰好在这一刻付完了款。重新查一次再决定，不要盲目释放库存。
        session = await stripeRequest('GET', `checkout/sessions/${encodeURIComponent(sessionId)}`);
        if (session.payment_status === 'paid') {
          await fulfillPaidSession(session);
          res.status(200).json({ status: 'paid', released: false });
          return;
        }
        if (session.status === 'open') throw err; // 真的没作废成功：保持库存预留，等自然过期兜底
      }
    } else if (session.status === 'complete') {
      // 付款页已提交但钱还没到账（异步支付方式）：不取消，等 Stripe 通知结果
      res.status(200).json({ status: 'awaiting_payment', released: false });
      return;
    }

    const released = await sbRpc('release_order_stock', { p_order_id: order.id, p_new_status: 'cancelled' });
    res.status(200).json({ status: 'cancelled', released: !!released });
  } catch (err) {
    if (!(err instanceof ServerConfigError)) console.error('取消待付款订单失败:', err.message);
    // 失败也不影响顾客：库存最迟在付款页过期时（约 31 分钟）自动放回
    res.status(500).json({ error: 'server error' });
  }
}
