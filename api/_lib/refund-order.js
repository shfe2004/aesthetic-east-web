// （由 api/admin-order.js 调用；对外网址仍是 /api/refund-order，见 vercel.json） —— 后台对已付款订单退款（全额或部分）。
//   POST { order_id, amount?: 美元金额（不填 = 退清剩余全部）, restock?: boolean, reason?: string }
//   Header: Authorization: Bearer <管理员的 Supabase access token>，需要 manage_orders 权限
//
// 顺序：校验 → 向 Stripe 发起退款（带幂等键，连点两次只会退一次）→ 在数据库记账（退款号唯一，可重复调用）
//       → 给顾客发退款邮件（尽力而为）。
// 如果 Stripe 已退款但数据库记账失败：给你发提醒，并把退款号返回，重试同一请求会安全地补记账。
// 注意：只在这里（后台）退款。直接在 Stripe 后台手动退款，网站不会知道（订单状态/库存不会跟着变）。

import { requireAdmin } from './admin.js';
import { sbRequest, sbRpc, stripeRequest, toCents, ServerConfigError } from './common.js';
import { sendOrderEmail } from './email.js';
import { sendOwnerAlert } from './notify.js';

export async function refundOrder(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ error: 'Method not allowed' }); return; }
  const admin = await requireAdmin(req, res, 'manage_orders');
  if (!admin) return;

  const body = req.body || {};
  const orderId = String(body.order_id || '');
  const restock = body.restock === true;
  const reason = String(body.reason || '').slice(0, 300) || null;
  if (!orderId) { res.status(400).json({ error: '缺少订单号。' }); return; }

  try {
    const rows = await sbRequest(`orders?id=eq.${encodeURIComponent(orderId)}&select=*&limit=1`);
    const order = rows && rows[0];
    if (!order) { res.status(404).json({ error: '订单不存在。' }); return; }
    if (order.status !== 'paid') {
      res.status(409).json({ error: order.status === 'refunded' ? '这张订单已经全额退款。' : '只有已付款的订单才能退款（当前状态：' + order.status + '）。' });
      return;
    }
    if (!order.stripe_payment_intent_id) {
      res.status(409).json({ error: '这张订单没有 Stripe 付款记录（可能是旧的模拟订单），无法在这里退款。' });
      return;
    }

    const totalCents = toCents(order.total);
    const alreadyCents = Number(order.refunded_cents || 0);
    const remaining = totalCents - alreadyCents;
    if (remaining <= 0) { res.status(409).json({ error: '这张订单已经全额退款。' }); return; }

    let amountCents = remaining;
    if (body.amount !== undefined && body.amount !== null && body.amount !== '') {
      const n = Number(body.amount);
      if (!Number.isFinite(n) || n <= 0) { res.status(400).json({ error: '退款金额不正确。' }); return; }
      amountCents = toCents(n);
    }
    if (amountCents < 1 || amountCents > remaining) {
      res.status(400).json({ error: `退款金额必须在 $0.01 到 $${(remaining / 100).toFixed(2)}（剩余可退）之间。` });
      return;
    }

    // 退款金额里是否包含运费、税费，由你自己决定金额；这里只保证不超过实收总额
    const refund = await stripeRequest('POST', 'refunds', {
      payment_intent: order.stripe_payment_intent_id,
      amount: amountCents,
      reason: 'requested_by_customer',
      metadata: { order_id: orderId, admin: String(admin.user.email || '').slice(0, 100) }
    }, { idempotencyKey: `refund-${orderId}-${alreadyCents}-${amountCents}` });

    let rec;
    try {
      rec = await sbRpc('record_refund', {
        p_order_id: orderId, p_stripe_refund_id: refund.id, p_amount_cents: amountCents,
        p_restock: restock, p_reason: reason, p_by: String(admin.user.email || '')
      });
    } catch (err) { rec = null; console.error('退款记账失败:', err.message); }

    if (!rec || rec.ok === false) {
      await sendOwnerAlert('🚨 退款已发出但记账失败',
        `订单 ${orderId}：Stripe 退款 ${refund.id}（$${(amountCents / 100).toFixed(2)}）已成功，但数据库没有记上。` +
        `请在后台对这张订单再点一次同样金额的退款（不会重复退款，只会补记账）。原因：${(rec && rec.reason) || 'db error'}`).catch(() => {});
      res.status(500).json({ error: `Stripe 已退款 $${(amountCents / 100).toFixed(2)}（退款号 ${refund.id}），但网站没有记上账。请再点一次同样金额的退款来补记账，不会重复退款。` });
      return;
    }

    const email = await sendOrderEmail(orderId, 'refund', { ref: refund.id });

    const warnings = [];
    if (order.tracking_number && order.label_status === 'success') {
      warnings.push('这张订单已经买了运单。如果货不会寄出，请到 Shippo 后台申请退运单费用（未使用的运单可退）。');
    }
    if (restock && rec.restocked === false && !rec.already) {
      warnings.push('库存没有放回：这张订单之前已经放回过一次库存。');
    }
    if (email.status === 'failed') warnings.push('退款成功，但退款通知邮件发送失败，可在订单明细里点"重发"。');
    if (email.status === 'skipped' && /RESEND/.test(email.reason || '')) warnings.push('退款成功。尚未配置发信服务，所以没有给顾客发邮件。');

    res.status(200).json({
      ok: true, refundId: refund.id, amount: amountCents / 100,
      status: rec.status, refundedTotal: Number(rec.refunded_cents) / 100,
      restocked: !!rec.restocked, email: email.status, warnings
    });
  } catch (err) {
    if (err instanceof ServerConfigError) { res.status(500).json({ error: '支付功能还没配置完整。' }); return; }
    console.error('退款失败:', err.message);
    res.status(502).json({ error: '退款没有成功：' + String(err.message).slice(0, 200) });
  }
}
