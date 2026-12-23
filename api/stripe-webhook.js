// /api/stripe-webhook.js
// Stripe 把"付款成功 / 付款页过期 / 异步付款失败"等事件主动推送到这个地址。
// 订单是否"已收款"只认这里（以及 order-status.js 里向 Stripe 二次核实的结果），
// 绝不相信浏览器说"我付过了"。
//
// 在 Stripe 后台（开发者 -> Webhooks -> 添加端点）里配置：
//   端点地址：https://www.huahua-art.com/api/stripe-webhook
//   要监听的事件：
//     checkout.session.completed
//     checkout.session.async_payment_succeeded
//     checkout.session.async_payment_failed
//     checkout.session.expired
//   创建后复制"签名密钥"(whsec_...)，填进 Vercel 环境变量 STRIPE_WEBHOOK_SECRET，然后 Redeploy。
//   测试模式和正式模式是两套独立的端点和密钥，切换到正式模式时要在正式模式下重新建一个端点。
//
// 返回码约定：签名不对 -> 400（Stripe 不会重试）；我们这边暂时出错（数据库连不上等）-> 500
// （Stripe 会自动重试，所以处理逻辑必须可以安全地重复执行——数据库函数已经保证了这一点）；
// 其它一律 200。

import { verifyStripeSignature, readRawBody, sbRpc, fulfillPaidSession } from './_lib/common.js';
import { sendOwnerAlert } from './_lib/notify.js';

// 必须关掉 Vercel 默认的 JSON 解析：签名校验要用"一个字节都没改过的原始请求体"
export const config = { api: { bodyParser: false } };

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    console.error('STRIPE_WEBHOOK_SECRET 没有配置');
    res.status(500).json({ error: 'webhook not configured' });
    return;
  }

  let rawBody;
  try { rawBody = await readRawBody(req); } catch (e) { res.status(400).json({ error: 'cannot read body' }); return; }

  if (!verifyStripeSignature(rawBody, req.headers['stripe-signature'], secret)) {
    res.status(400).json({ error: 'invalid signature' });
    return;
  }

  let event;
  try { event = JSON.parse(rawBody); } catch (e) { res.status(400).json({ error: 'invalid json' }); return; }

  try {
    const session = event.data && event.data.object;
    const orderId = session && (session.client_reference_id || (session.metadata && session.metadata.order_id));

    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded':
        // 信用卡：completed 时 payment_status 已经是 paid。
        // 银行转账类的延迟付款方式：completed 时还是 unpaid，要等 async_payment_succeeded。
        await fulfillPaidSession(session);
        break;

      case 'checkout.session.async_payment_failed':
        if (orderId) await sbRpc('release_order_stock', { p_order_id: orderId, p_new_status: 'payment_failed' });
        break;

      case 'checkout.session.expired':
        // 顾客没付款，付款页过期了：把预留的库存放回去
        if (orderId) await sbRpc('release_order_stock', { p_order_id: orderId, p_new_status: 'expired' });
        break;

      default:
        break; // 其它事件不关心，直接确认收到
    }
    res.status(200).json({ received: true });
  } catch (err) {
    console.error('处理 Stripe 事件失败:', event && event.type, err);
    // 返回 500 让 Stripe 稍后重试；同时提醒你（重复提醒没关系，比漏掉一笔收款强）
    await sendOwnerAlert('⚠️ Stripe 事件处理失败', `${event && event.type}\n${String(err && err.message).slice(0, 300)}\nStripe 会自动重试，持续失败请检查 Vercel 日志。`).catch(() => {});
    res.status(500).json({ error: 'processing failed, will retry' });
  }
}
