// （由 api/admin-order.js 调用；对外网址仍是 /api/resend-order-email，见 vercel.json） —— 后台在订单明细里手动（重新）发送给顾客的邮件。
//   POST { order_id, kind: 'confirmation' | 'shipped' | 'refund', ref?: 退款号（仅 refund） }
//   需要 manage_orders 权限。已发送过的也会重发（这是管理员的明确操作）。

import { requireAdmin } from './admin.js';
import { sendOrderEmail } from './email.js';

export async function resendOrderEmail(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ error: 'Method not allowed' }); return; }
  const admin = await requireAdmin(req, res, 'manage_orders');
  if (!admin) return;
  const { order_id, kind, ref } = req.body || {};
  if (!order_id || !['confirmation', 'shipped', 'refund'].includes(kind)) {
    res.status(400).json({ error: '参数不正确。' });
    return;
  }
  const r = await sendOrderEmail(String(order_id), kind, { ref, force: true });
  if (r.status === 'sent') { res.status(200).json({ ok: true, status: 'sent' }); return; }
  if (r.status === 'skipped' && /RESEND/.test(r.reason || '')) {
    res.status(503).json({ error: '还没有配置发信服务（RESEND_API_KEY），所以无法发送邮件。' });
    return;
  }
  res.status(r.status === 'skipped' ? 409 : 502).json({ error: '没有发送：' + (r.reason || r.status) });
}
