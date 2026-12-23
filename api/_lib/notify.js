// /api/_lib/notify.js
// 订单通知（Telegram + Bark）。原来写在 api/notify-order.js 里，现在抽出来，
// 由 Stripe 确认收款之后（webhook / 成功页校验）调用，不再由浏览器触发。
//
// 防重复通知：用一条"仅当 notified_at 还是空的时候才设成现在"的原子更新"认领"通知资格，
// 同一个订单不管被调用几次，最多只会通知一次。
// 只通知 status = 'paid' 的订单——没付款的订单不会打扰你。
// 通知是"尽力而为"：失败只打印日志，不影响收款确认本身。

function sbHeaders() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
}

export async function sendOrderNotification(orderId) {
  const supabaseUrl = process.env.SUPABASE_URL;
  if (!supabaseUrl || !process.env.SUPABASE_SERVICE_ROLE_KEY) return { skipped: 'supabase not configured' };

  const claimRes = await fetch(
    `${supabaseUrl}/rest/v1/orders?id=eq.${encodeURIComponent(orderId)}&notified_at=is.null&status=eq.paid`,
    {
      method: 'PATCH',
      headers: { ...sbHeaders(), Prefer: 'return=representation' },
      body: JSON.stringify({ notified_at: new Date().toISOString() })
    }
  );
  if (!claimRes.ok) throw new Error(`claim order failed: HTTP ${claimRes.status} ${await claimRes.text()}`);
  const claimed = await claimRes.json();
  if (!claimed || claimed.length === 0) return { skipped: 'not found, not paid, or already notified' };
  const order = claimed[0];

  const itemsRes = await fetch(
    `${supabaseUrl}/rest/v1/order_items?order_id=eq.${encodeURIComponent(orderId)}&select=*`,
    { headers: sbHeaders() }
  );
  const items = itemsRes.ok ? await itemsRes.json() : [];
  const message = buildOrderMessage(order, items);

  const results = await Promise.allSettled([
    sendTelegramMessage(message.telegramText),
    sendBarkPush(message.title, message.barkBody)
  ]);
  results.forEach((r, i) => {
    if (r.status === 'rejected') console.error(`订单通知发送失败 (${i === 0 ? 'Telegram' : 'Bark'}):`, r.reason);
  });
  return { sent: true };
}

// 给你自己的"异常提醒"（收款对不上、库存问题等），同样走 Telegram + Bark
export async function sendOwnerAlert(title, body) {
  const results = await Promise.allSettled([
    sendTelegramMessage(`*${escapeMarkdown(title)}*\n${escapeMarkdown(body)}`),
    sendBarkPush(title, body)
  ]);
  results.forEach((r, i) => {
    if (r.status === 'rejected') console.error(`异常提醒发送失败 (${i === 0 ? 'Telegram' : 'Bark'}):`, r.reason);
  });
}

export function buildOrderMessage(order, items) {
  const customerName = `${order.first_name || ''} ${order.last_name || ''}`.trim() || '(未填写姓名)';
  const addressLine = [order.address, order.address2, order.city, order.state, order.zip].filter(Boolean).join(', ');
  const itemLines = (items || []).map(it => {
    const variant = [it.variant_shape, it.variant_size].filter(Boolean).join(' / ');
    return `• ${it.title || it.product_id} x${it.qty}${variant ? `（${variant}）` : ''} - $${Number(it.unit_price || 0).toFixed(2)}`;
  }).join('\n') || '(没有读到商品明细)';

  const shippingLine = order.needs_manual_shipping
    ? '运费需人工核算'
    : `${order.shipping_carrier || ''} ${order.shipping_service || ''}`.trim() || '(未选择快递方式)';

  const title = `🛒 新订单 ${order.id}`;
  const bodyLines = [
    `👤 ${customerName}  📞 ${order.phone || '(无)'}`,
    `📧 ${order.email || '(无)'}`,
    `📍 ${addressLine || '(无地址)'}`,
    '',
    '商品:',
    itemLines,
    '',
    `小计 $${Number(order.subtotal || 0).toFixed(2)}  税费 $${Number(order.tax || 0).toFixed(2)}  运费 $${Number(order.shipping_cost || 0).toFixed(2)}`,
    `总计: $${Number(order.total || 0).toFixed(2)}`,
    `快递: ${shippingLine}`,
    '',
    order.status === 'paid'
      ? `✅ 已通过 Stripe 收款${order.stripe_payment_intent_id ? `（${order.stripe_payment_intent_id}）` : ''}`
      : `⚠️ 订单状态：${order.status}`
  ];
  const body = bodyLines.join('\n');
  return { title, telegramText: `*${escapeMarkdown(title)}*\n${escapeMarkdown(body)}`, barkBody: body };
}

// Telegram 的 MarkdownV2 对一堆符号有特殊含义，订单里的姓名/地址/商品名都可能带这些字符，必须转义
export function escapeMarkdown(text) {
  return String(text).replace(/([_*[\]()~`>#+\-=|{}.!])/g, '\\$1');
}

async function sendTelegramMessage(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return;
  const resp = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'MarkdownV2' })
  });
  if (!resp.ok) throw new Error(`Telegram API HTTP ${resp.status}: ${await resp.text()}`);
}

async function sendBarkPush(title, body) {
  const deviceKey = process.env.BARK_DEVICE_KEY;
  if (!deviceKey) return;
  const server = (process.env.BARK_SERVER_URL || 'https://api.day.app').replace(/\/+$/, '');
  const resp = await fetch(`${server}/push`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ device_key: deviceKey, title, body, group: 'orders', sound: 'bell' })
  });
  if (!resp.ok) throw new Error(`Bark API HTTP ${resp.status}: ${await resp.text()}`);
}
