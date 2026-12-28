// /api/_lib/email.js
// 给顾客发的交易邮件：订单确认 / 发货通知 / 退款通知。发信服务用 Resend（只用它的 REST 接口，没有依赖）。
//
// 环境变量（Vercel）：
//   RESEND_API_KEY   必填。没配置时所有发信都会被跳过（网站照常工作，只是不发邮件）。
//   EMAIL_FROM       可选。默认 "Huahua Art <orders@huahua-art.com>"，域名必须已在 Resend 验证过。
//   SUPPORT_EMAIL    可选。默认 support@huahua-art.com，用作邮件里的联系方式和 Reply-To。
//   SITE_URL         可选。默认 https://www.huahua-art.com。
//   SITE_NAME        可选。邮件里显示的店名，默认 Huahua Art。
//
// 防重复：每封邮件在 order_emails 表里用 (订单号, 类型, 退款号) 当主键，先"认领"再发送。
// 同一封邮件不管被触发几次（Stripe 重发通知、两条确认收款路径同时到达）只会发一次。
// 发送失败会记成 failed，后台可以点"重发"。发信失败永远不影响订单本身。

const DEFAULT_FROM = 'Huahua Art <orders@huahua-art.com>';
const STALE_CLAIM_MS = 10 * 60 * 1000;

function sbHeaders(extra) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(extra || {}) };
}
function sbUrl(path) { return `${String(process.env.SUPABASE_URL || '').replace(/\/+$/, '')}/rest/v1/${path}`; }

export function esc(v) {
  return String(v === null || v === undefined ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
export function money(n) { return '$' + Number(n || 0).toFixed(2); }
function safeHttpUrl(u) { return /^https?:\/\/[^\s"'<>]+$/i.test(String(u || '')) ? String(u) : ''; }

function config() {
  return {
    from: process.env.EMAIL_FROM || DEFAULT_FROM,
    brand: process.env.SITE_NAME || 'Huahua Art',
    support: process.env.SUPPORT_EMAIL || 'support@huahua-art.com',
    site: String(process.env.SITE_URL || 'https://www.huahua-art.com').replace(/\/+$/, '')
  };
}

// ------------------------------------------------------------------ 内容模板 ----
function layout(cfg, heading, bodyHtml) {
  return `<!doctype html><html><body style="margin:0;background:#f5f1ea;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1c1917;">
<div style="max-width:560px;margin:0 auto;padding:24px 16px;">
  <div style="font-size:18px;font-weight:700;letter-spacing:.5px;color:#7c2d12;padding:0 4px 12px;">${esc(cfg.brand)}</div>
  <div style="background:#ffffff;border-radius:14px;padding:24px 22px;border:1px solid #e7e0d5;">
    <h1 style="font-size:20px;margin:0 0 14px;color:#1c1917;">${esc(heading)}</h1>
    ${bodyHtml}
  </div>
  <p style="font-size:12px;color:#78716c;line-height:1.6;padding:14px 4px 0;margin:0;">
    Questions? Just reply to this email or write to <a href="mailto:${esc(cfg.support)}" style="color:#7c2d12;">${esc(cfg.support)}</a> and include your Order ID.<br>
    <a href="${esc(cfg.site)}" style="color:#78716c;">${esc(cfg.site.replace(/^https?:\/\//, ''))}</a>
  </p>
</div></body></html>`;
}

function statusLinkHtml(cfg, order) {
  const url = `${cfg.site}/track.html?order=${encodeURIComponent(order.id)}`;
  return `<p style="font-size:13px;line-height:1.6;margin:14px 0 0;"><a href="${esc(url)}" style="color:#7c2d12;font-weight:600;">Check your order status any time</a> <span style="color:#78716c;">(you will need your Order ID and this email address)</span></p>`;
}

function itemsTableHtml(items) {
  const rows = (items || []).map(it => {
    const variant = [it.variant_shape, it.variant_size].filter(Boolean).join(' / ');
    return `<tr>
      <td style="padding:8px 0;border-bottom:1px solid #f0ebe3;font-size:14px;">${esc(it.title || it.product_id)}${variant ? `<div style="font-size:12px;color:#78716c;">${esc(variant)}</div>` : ''}</td>
      <td style="padding:8px 8px;border-bottom:1px solid #f0ebe3;font-size:14px;text-align:center;color:#57534e;">× ${esc(it.qty)}</td>
      <td style="padding:8px 0;border-bottom:1px solid #f0ebe3;font-size:14px;text-align:right;">${money(Number(it.unit_price) * Number(it.qty))}</td></tr>`;
  }).join('');
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:6px 0 4px;">${rows}</table>`;
}
function itemsText(items) {
  return (items || []).map(it => {
    const variant = [it.variant_shape, it.variant_size].filter(Boolean).join(' / ');
    return `- ${it.title || it.product_id}${variant ? ` (${variant})` : ''} x${it.qty}  ${money(Number(it.unit_price) * Number(it.qty))}`;
  }).join('\n');
}
function addressLines(o) {
  const name = `${o.first_name || ''} ${o.last_name || ''}`.trim();
  return [name, o.address, o.address2, [o.city, o.state].filter(Boolean).join(', ') + (o.zip ? ' ' + o.zip : '')].filter(Boolean);
}
function totalsHtml(o) {
  const row = (l, v, strong) => `<tr><td style="padding:3px 0;font-size:${strong ? 15 : 13}px;${strong ? 'font-weight:700;' : 'color:#57534e;'}">${l}</td><td style="padding:3px 0;font-size:${strong ? 15 : 13}px;text-align:right;${strong ? 'font-weight:700;' : 'color:#57534e;'}">${v}</td></tr>`;
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:10px;">
    ${row('Subtotal', money(o.subtotal))}${row('Sales tax', money(o.tax))}${row('Shipping', Number(o.shipping_cost) === 0 ? 'Free' : money(o.shipping_cost))}${row('Total', money(o.total), true)}</table>`;
}

export function buildConfirmationEmail(order, items, settings) {
  const cfg = config();
  const hours = settings && Number(settings.ship_promise_hours) > 0 ? Number(settings.ship_promise_hours) : null;
  const shipLine = order.needs_manual_shipping
    ? 'Your shipping cost is being finalized by hand, so we will email you the exact amount shortly.'
    : hours
      ? `We ship within ${hours} hours of your order. You will get another email with tracking as soon as it is on its way.`
      : 'You will get another email with tracking as soon as your order is on its way.';
  const addr = addressLines(order);
  const html = layout(cfg, `Thank you, ${order.first_name || 'friend'} — your order is confirmed`, `
    <p style="font-size:14px;line-height:1.6;margin:0 0 12px;">We received your payment. Your Order ID is <b style="font-family:monospace;color:#7c2d12;">${esc(order.id)}</b>. Please keep it for any question, cancellation or return.</p>
    ${itemsTableHtml(items)}${totalsHtml(order)}
    <p style="font-size:13px;line-height:1.6;margin:16px 0 4px;"><b>Shipping to</b><br>${addr.map(esc).join('<br>')}</p>
    <p style="font-size:13px;line-height:1.6;margin:12px 0 0;color:#44403c;">${esc(shipLine)}</p>
    ${statusLinkHtml(cfg, order)}
    <p style="font-size:12px;line-height:1.6;margin:14px 0 0;color:#78716c;">You can cancel any time before your order ships — email us with your Order ID for a full refund, including tax and shipping.</p>`);
  const text = [
    `Thank you, ${order.first_name || 'friend'} — your order is confirmed.`,
    `Order ID: ${order.id}`, '', itemsText(items), '',
    `Subtotal: ${money(order.subtotal)}`, `Sales tax: ${money(order.tax)}`,
    `Shipping: ${Number(order.shipping_cost) === 0 ? 'Free' : money(order.shipping_cost)}`, `Total: ${money(order.total)}`, '',
    'Shipping to:', ...addr, '', shipLine, '',
    `Check your order status any time: ${cfg.site}/track.html?order=${encodeURIComponent(order.id)} (you will need your Order ID and this email address)`, '',
    'You can cancel any time before your order ships — email us with your Order ID for a full refund, including tax and shipping.',
    `Questions: ${cfg.support}`
  ].join('\n');
  return { subject: `Order ${order.id} confirmed — ${cfg.brand}`, html, text };
}

export function buildShippedEmail(order, items) {
  const cfg = config();
  const track = safeHttpUrl(order.tracking_url);
  const carrier = [order.shipping_carrier, order.shipping_service].filter(Boolean).join(' ');
  const html = layout(cfg, 'Your order is on its way', `
    <p style="font-size:14px;line-height:1.6;margin:0 0 12px;">Good news, ${esc(order.first_name || '')} — your order <b style="font-family:monospace;color:#7c2d12;">${esc(order.id)}</b> is being prepared for delivery, and your shipping label has been created.</p>
    <table role="presentation" cellspacing="0" cellpadding="0" style="margin:8px 0 14px;font-size:14px;">
      ${carrier ? `<tr><td style="padding:3px 14px 3px 0;color:#78716c;">Carrier</td><td>${esc(carrier)}</td></tr>` : ''}
      <tr><td style="padding:3px 14px 3px 0;color:#78716c;">Tracking number</td><td style="font-family:monospace;">${esc(order.tracking_number)}</td></tr>
    </table>
    ${track ? `<p style="margin:0 0 14px;"><a href="${esc(track)}" style="display:inline-block;background:#7c2d12;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:10px;font-size:14px;font-weight:600;">Track your package</a></p>` : ''}
    <p style="font-size:12px;line-height:1.6;margin:0 0 12px;color:#78716c;">Tracking can take up to 24 hours to show movement after the carrier first scans the package.</p>
    ${statusLinkHtml(cfg, order)}
    ${itemsTableHtml(items)}
    <p style="font-size:13px;line-height:1.6;margin:14px 0 0;"><b>Shipping to</b><br>${addressLines(order).map(esc).join('<br>')}</p>`);
  const text = [
    `Your order ${order.id} is being prepared for delivery, and your shipping label has been created.`, carrier ? `Carrier: ${carrier}` : '', `Tracking number: ${order.tracking_number}`,
    track ? `Track it: ${track}` : '', 'Tracking can take up to 24 hours to show movement after the first carrier scan.',
    `Check your order status any time: ${cfg.site}/track.html?order=${encodeURIComponent(order.id)} (you will need your Order ID and this email address)`, '',
    itemsText(items), '', 'Shipping to:', ...addressLines(order), '', `Questions: ${cfg.support}`
  ].filter(l => l !== undefined).join('\n');
  return { subject: `Your order ${order.id} has shipped — ${cfg.brand}`, html, text };
}

export function buildRefundEmail(order, refund, isFull) {
  const cfg = config();
  const amount = money(refund.amount_cents / 100);
  const html = layout(cfg, isFull ? 'Your refund has been issued' : 'A partial refund has been issued', `
    <p style="font-size:14px;line-height:1.6;margin:0 0 12px;">We have refunded <b>${esc(amount)}</b> for order <b style="font-family:monospace;color:#7c2d12;">${esc(order.id)}</b> to your original payment method.</p>
    <p style="font-size:14px;line-height:1.6;margin:0 0 12px;">Your bank or card issuer usually shows the refund within 5–10 business days.${isFull ? '' : ` In total, ${esc(money(order.refunded_cents / 100))} of ${esc(money(order.total))} has been refunded on this order.`}</p>
    <p style="font-size:12px;line-height:1.6;margin:0;color:#78716c;">If you do not see it after 10 business days, reply to this email and we will help trace it.</p>`);
  const text = [
    `We have refunded ${amount} for order ${order.id} to your original payment method.`,
    'Your bank or card issuer usually shows the refund within 5–10 business days.',
    isFull ? '' : `In total, ${money(order.refunded_cents / 100)} of ${money(order.total)} has been refunded on this order.`,
    `Questions: ${cfg.support}`
  ].filter(Boolean).join('\n');
  return { subject: `Refund issued for order ${order.id} — ${cfg.brand}`, html, text };
}

// ------------------------------------------------------------------ 发送 ----
async function sbJson(path, opts) {
  const resp = await fetch(sbUrl(path), { ...opts, headers: sbHeaders(opts && opts.headers) });
  if (!resp.ok) throw new Error(`Supabase ${path.split('?')[0]} -> HTTP ${resp.status}: ${await resp.text()}`);
  const t = await resp.text();
  return t ? JSON.parse(t) : null;
}

async function claim(orderId, kind, ref, toEmail, force) {
  const now = new Date().toISOString();
  const inserted = await sbJson('order_emails', {
    method: 'POST',
    headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
    body: JSON.stringify({ order_id: orderId, kind, ref, status: 'sending', to_email: toEmail, updated_at: now })
  });
  if (inserted && inserted.length) return { ok: true, stamp: now };

  // 已有记录：失败的、卡住超过 10 分钟的，可以重新认领；管理员手动"重发"时已发送的也可以
  const staleIso = new Date(Date.now() - STALE_CLAIM_MS).toISOString();
  const conds = [`status.eq.failed`, `and(status.eq.sending,updated_at.lt.${staleIso})`];
  if (force) conds.push('status.eq.sent');
  const reclaimed = await sbJson(
    `order_emails?order_id=eq.${encodeURIComponent(orderId)}&kind=eq.${kind}&ref=eq.${encodeURIComponent(ref)}&or=(${conds.join(',')})`,
    { method: 'PATCH', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ status: 'sending', error: null, to_email: toEmail, updated_at: now }) }
  );
  return reclaimed && reclaimed.length ? { ok: true, stamp: now } : { ok: false };
}

async function resendSend(cfg, to, mail, idemKey) {
  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': idemKey },
    body: JSON.stringify({ from: cfg.from, to: [to], reply_to: cfg.support, subject: mail.subject, html: mail.html, text: mail.text })
  });
  const body = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(`Resend HTTP ${resp.status}: ${(body && (body.message || body.name)) || 'unknown error'}`);
  return body.id || null;
}

// kind: 'confirmation' | 'shipped' | 'refund'。refund 需要 opts.ref = Stripe 退款号。
// 返回 { status: 'sent' | 'skipped' | 'failed', reason? }；永远不抛错。
export async function sendOrderEmail(orderId, kind, opts = {}) {
  try {
    if (!process.env.RESEND_API_KEY) return { status: 'skipped', reason: 'RESEND_API_KEY not configured' };
    if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return { status: 'skipped', reason: 'supabase not configured' };
    const ref = kind === 'refund' ? String(opts.ref || '') : '';
    if (kind === 'refund' && !ref) return { status: 'skipped', reason: 'refund email needs refund id' };

    const orders = await sbJson(`orders?id=eq.${encodeURIComponent(orderId)}&select=*&limit=1`);
    const order = orders && orders[0];
    if (!order) return { status: 'skipped', reason: 'order not found' };
    const to = String(order.email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return { status: 'skipped', reason: 'no valid customer email' };

    if (kind === 'confirmation' && !['paid', 'refunded'].includes(order.status)) return { status: 'skipped', reason: 'order not paid' };
    if (kind === 'shipped' && !(order.tracking_number && order.label_status === 'success')) return { status: 'skipped', reason: 'no label yet' };

    const items = await sbJson(`order_items?order_id=eq.${encodeURIComponent(orderId)}&select=*&order=id.asc`).catch(() => []);
    let mail;
    if (kind === 'confirmation') {
      const s = await sbJson('site_settings?select=ship_promise_hours&limit=1').catch(() => []);
      mail = buildConfirmationEmail(order, items, (s && s[0]) || {});
    } else if (kind === 'shipped') {
      mail = buildShippedEmail(order, items);
    } else if (kind === 'refund') {
      const rs = await sbJson(`order_refunds?stripe_refund_id=eq.${encodeURIComponent(ref)}&order_id=eq.${encodeURIComponent(orderId)}&select=amount_cents&limit=1`);
      if (!rs || !rs[0]) return { status: 'skipped', reason: 'refund not recorded' };
      mail = buildRefundEmail(order, rs[0], Number(order.refunded_cents) >= Math.round(Number(order.total) * 100));
    } else {
      return { status: 'skipped', reason: 'unknown kind' };
    }

    const cl = await claim(orderId, kind, ref, to, !!opts.force);
    if (!cl.ok) return { status: 'skipped', reason: 'already sent or in progress' };

    const cfg = config();
    try {
      const providerId = await resendSend(cfg, to, mail, `${orderId}:${kind}:${ref}:${cl.stamp}`);
      await sbJson(`order_emails?order_id=eq.${encodeURIComponent(orderId)}&kind=eq.${kind}&ref=eq.${encodeURIComponent(ref)}`, {
        method: 'PATCH', headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ status: 'sent', provider_id: providerId, error: null, updated_at: new Date().toISOString() })
      });
      return { status: 'sent' };
    } catch (err) {
      console.error(`发送${kind}邮件失败:`, err.message);
      await sbJson(`order_emails?order_id=eq.${encodeURIComponent(orderId)}&kind=eq.${kind}&ref=eq.${encodeURIComponent(ref)}`, {
        method: 'PATCH', headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ status: 'failed', error: String(err.message).slice(0, 300), updated_at: new Date().toISOString() })
      }).catch(() => {});
      return { status: 'failed', reason: String(err.message).slice(0, 200) };
    }
  } catch (err) {
    console.error('邮件流程出错:', err.message);
    return { status: 'failed', reason: String(err.message).slice(0, 200) };
  }
}
