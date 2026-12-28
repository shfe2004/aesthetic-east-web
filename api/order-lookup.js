// /api/order-lookup.js —— 顾客凭"订单号 + 下单邮箱"查询自己的订单状态和物流。
//   POST { order_id, email }  →  { order: {...} } 或 404
//
// 隐私原则：
//   * 必须订单号和邮箱同时匹配才返回；对不上时一律返回同一句话，不透露"订单号存在但邮箱不对"。
//   * 只返回顾客自己需要的信息：状态、商品、金额、承运商/单号、收货城市和州。
//     不返回街道地址、电话、邮箱、Stripe 编号等。
//   * 简单限流：同一 IP 连续猜错太多次会被暂时拒绝（每个服务实例各自计数，是"减速带"，不是完美防线；
//     真正的防线是：猜中订单号还必须同时猜中邮箱）。

import { sbRequest, ServerConfigError } from './_lib/common.js';

const FAILS = new Map();            // ip -> { n, first }
const WINDOW_MS = 10 * 60 * 1000;
const MAX_FAILS = 8;

function clientIp(req) {
  const xf = String((req.headers && (req.headers['x-forwarded-for'] || req.headers['x-real-ip'])) || '');
  return xf.split(',')[0].trim() || 'unknown';
}
function tooMany(ip) {
  const rec = FAILS.get(ip);
  if (!rec) return false;
  if (Date.now() - rec.first > WINDOW_MS) { FAILS.delete(ip); return false; }
  return rec.n >= MAX_FAILS;
}
function noteFail(ip) {
  const rec = FAILS.get(ip);
  if (!rec || Date.now() - rec.first > WINDOW_MS) FAILS.set(ip, { n: 1, first: Date.now() });
  else rec.n += 1;
  if (FAILS.size > 5000) FAILS.clear();
}

function safeHttpUrl(u) { return /^https?:\/\/[^\s"'<>]+$/i.test(String(u || '')) ? String(u) : ''; }

export function describeStage(o) {
  const refundedAll = o.status === 'refunded';
  const refundedSome = o.status === 'paid' && Number(o.refunded_cents) > 0;
  const hasLabel = !!(o.tracking_number && o.label_status === 'success');
  if (o.status === 'awaiting_payment') return { code: 'awaiting_payment', label: 'Awaiting payment', detail: 'We have not received your payment yet.' };
  if (o.status === 'expired') return { code: 'expired', label: 'Payment window expired', detail: 'The payment page expired before payment was completed. No charge was made.' };
  if (o.status === 'payment_failed') return { code: 'payment_failed', label: 'Payment failed', detail: 'The payment did not go through. No charge was made.' };
  if (o.status === 'cancelled') return { code: 'cancelled', label: 'Cancelled', detail: 'This order was cancelled. No charge was made.' };
  if (refundedAll) return { code: 'refunded', label: 'Refunded', detail: 'This order has been refunded to your original payment method.' };
  if (o.status === 'paid') {
    const base = hasLabel
      ? { code: 'shipped', label: 'Shipped', detail: 'Your shipping label has been created and the package is on its way to the carrier.' }
      : { code: 'preparing', label: 'Preparing your order', detail: 'We received your payment and are getting your order ready to ship.' };
    if (refundedSome) base.detail += ' A partial refund has been issued.';
    return base;
  }
  return { code: 'unknown', label: 'Processing', detail: 'Please contact us if you have any questions about this order.' };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ error: 'Method not allowed' }); return; }
  const ip = clientIp(req);
  if (tooMany(ip)) { res.status(429).json({ error: 'Too many attempts. Please wait a few minutes and try again.' }); return; }

  const orderId = String((req.body && req.body.order_id) || '').trim().toUpperCase();
  const email = String((req.body && req.body.email) || '').trim().toLowerCase();
  if (!/^ORD-[A-Z0-9-]{6,40}$/.test(orderId) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) {
    noteFail(ip);
    res.status(404).json({ error: "We couldn't find an order matching that Order ID and email." });
    return;
  }

  try {
    const rows = await sbRequest(`orders?id=eq.${encodeURIComponent(orderId)}&select=*&limit=1`);
    const o = rows && rows[0];
    if (!o || String(o.email || '').trim().toLowerCase() !== email) {
      noteFail(ip);
      res.status(404).json({ error: "We couldn't find an order matching that Order ID and email." });
      return;
    }
    const items = await sbRequest(`order_items?order_id=eq.${encodeURIComponent(orderId)}&select=title,qty,unit_price,variant_shape,variant_size&order=id.asc`).catch(() => []);
    const stage = describeStage(o);
    const hasLabel = !!(o.tracking_number && o.label_status === 'success');
    res.status(200).json({
      order: {
        id: o.id, createdAt: o.created_at, firstName: o.first_name || '',
        stage,
        items: (items || []).map(it => ({
          title: it.title, qty: it.qty, unitPrice: Number(it.unit_price),
          variant: [it.variant_shape, it.variant_size].filter(Boolean).join(' / ')
        })),
        totals: {
          subtotal: Number(o.subtotal), tax: Number(o.tax), shipping: Number(o.shipping_cost), total: Number(o.total),
          refunded: Number(o.refunded_cents || 0) / 100
        },
        shipTo: { city: o.city || '', state: o.state || '', zip: o.zip || '' },
        tracking: hasLabel ? {
          carrier: [o.shipping_carrier, o.shipping_service].filter(Boolean).join(' '),
          number: o.tracking_number, url: safeHttpUrl(o.tracking_url)
        } : null
      }
    });
  } catch (err) {
    if (!(err instanceof ServerConfigError)) console.error('查询订单失败:', err.message);
    res.status(500).json({ error: 'Something went wrong. Please try again in a moment.' });
  }
}
