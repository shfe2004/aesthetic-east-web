// /api/admin-order.js —— 后台订单操作的统一入口（退款 / 重发邮件）。
// 对外网址不变：/api/refund-order 和 /api/resend-order-email 由 vercel.json 转到这里（?action=refund / resend-email）。
// 这样做是因为 Vercel 免费（Hobby）套餐一个项目最多 12 个 Serverless Function，
// 把几个小接口合并成一个入口，省出名额；各自的逻辑在 api/_lib/ 下，没有改动。
import { refundOrder } from './_lib/refund-order.js';
import { resendOrderEmail } from './_lib/resend-order-email.js';

export default async function handler(req, res) {
  const action = String((req.query && req.query.action) || '');
  if (action === 'refund') return refundOrder(req, res);
  if (action === 'resend-email') return resendOrderEmail(req, res);
  res.setHeader('Cache-Control', 'no-store');
  res.status(404).json({ error: 'Unknown action' });
}
