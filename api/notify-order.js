// /api/notify-order.js
// 旧版里由浏览器在"模拟支付"成功后调用。接入 Stripe 之后，订单通知改由服务器在
// "Stripe 确认收款"时自动发送（见 stripe-webhook.js），浏览器不再需要调用这个接口。
// 这个文件保留只是为了兼容：万一还有旧版页面在调用，它也只会对"已付款"的订单、
// 且最多一次地发送通知，不会再因为模拟订单打扰你。
import { sendOrderNotification } from './_lib/notify.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const orderId = typeof (req.body && req.body.orderId) === 'string' ? req.body.orderId.trim() : '';
  if (!orderId) {
    res.status(400).json({ error: 'missing orderId' });
    return;
  }
  try {
    await sendOrderNotification(orderId);
  } catch (err) {
    console.error('订单通知流程出现异常:', err);
  }
  res.status(204).end();
}
