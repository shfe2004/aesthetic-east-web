// /api/_lib/common.js
// 支付相关几个接口（create-checkout-session / stripe-webhook / order-status / notify-order）
// 共用的工具函数。文件名以下划线开头的目录不会被 Vercel 当成接口暴露出去，只给同目录下的接口 import。
//
// 需要的环境变量（Vercel 项目 Settings -> Environment Variables）：
//   SUPABASE_URL                 已有
//   SUPABASE_SERVICE_ROLE_KEY    已有（权限很大，只能放在服务器环境变量里）
//   SHIPPO_API_TOKEN             已有（运费接口在用）
//   STRIPE_SECRET_KEY            新增：Stripe 后台 -> 开发者 -> API 密钥 -> 私密密钥（测试期是 sk_test_...）
//   STRIPE_WEBHOOK_SECRET        新增：Stripe 后台创建 Webhook 端点后显示的签名密钥（whsec_...）
//   SITE_URL                     可选：支付完成后跳回的网址，默认用当前访问的域名
//   TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID / BARK_DEVICE_KEY / BARK_SERVER_URL   已有（订单通知）

import crypto from 'node:crypto';
import { sendOrderNotification, sendOwnerAlert } from './notify.js';
import { sendOrderEmail } from './email.js';

// ---------------------------------------------------------------------------
// Supabase（用 REST 接口 + 服务角色密钥，不依赖任何 npm 包）
// ---------------------------------------------------------------------------
export function getSupabaseConfig() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new ServerConfigError('服务器还没配置 SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY。');
  return { url: url.replace(/\/+$/, ''), key };
}

export class ServerConfigError extends Error {}

export async function sbRequest(path, { method = 'GET', body, prefer } = {}) {
  const { url, key } = getSupabaseConfig();
  const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  if (prefer) headers.Prefer = prefer;
  const resp = await fetch(`${url}/rest/v1/${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await resp.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
  if (!resp.ok) {
    const err = new Error(`Supabase ${method} ${path.split('?')[0]} -> HTTP ${resp.status}: ${typeof data === 'string' ? data : JSON.stringify(data)}`);
    err.status = resp.status;
    err.body = data;
    throw err;
  }
  return data;
}

export async function sbRpc(name, args) {
  return sbRequest(`rpc/${name}`, { method: 'POST', body: args || {} });
}

// PostgREST 的 in.(...) 过滤：每个值加双引号并转义，再整体 URL 编码
export function inFilter(values) {
  const list = values.map(v => '"' + String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"').join(',');
  return `in.(${encodeURIComponent(list)})`;
}

// ---------------------------------------------------------------------------
// Stripe（直接调 REST 接口，表单编码）
// ---------------------------------------------------------------------------
export function getStripeKey() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new ServerConfigError('服务器还没配置 STRIPE_SECRET_KEY。');
  return key;
}

// Stripe 的请求体是 application/x-www-form-urlencoded，嵌套对象/数组用方括号表示：
// { line_items: [{ quantity: 1 }] } -> line_items[0][quantity]=1
export function encodeForm(obj, prefix = '', out = []) {
  if (obj === null || obj === undefined) return out;
  if (Array.isArray(obj)) {
    obj.forEach((v, i) => encodeForm(v, `${prefix}[${i}]`, out));
  } else if (typeof obj === 'object') {
    Object.keys(obj).forEach(k => encodeForm(obj[k], prefix ? `${prefix}[${k}]` : k, out));
  } else {
    out.push(`${encodeURIComponent(prefix)}=${encodeURIComponent(String(obj))}`);
  }
  return out;
}

export async function stripeRequest(method, path, params, { idempotencyKey } = {}) {
  const headers = { Authorization: `Bearer ${getStripeKey()}` };
  let body;
  let url = `https://api.stripe.com/v1/${path}`;
  const encoded = params ? encodeForm(params).join('&') : '';
  if (method === 'GET') {
    if (encoded) url += `?${encoded}`;
  } else {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = encoded;
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  }
  const resp = await fetch(url, { method, headers, body });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const err = new Error(`Stripe ${method} ${path} -> HTTP ${resp.status}: ${(data && data.error && data.error.message) || JSON.stringify(data)}`);
    err.status = resp.status;
    err.stripe = data && data.error;
    throw err;
  }
  return data;
}

// 校验 Stripe Webhook 签名（Stripe-Signature 头：t=时间戳,v1=签名[,v1=...]）。
// 签名内容是 `${t}.${原始请求体}` 的 HMAC-SHA256，必须用"未经任何解析的原始请求体"。
export function verifyStripeSignature(rawBody, header, secret, toleranceSec = 300, nowMs = Date.now()) {
  if (!header || !secret) return false;
  const parts = String(header).split(',').map(s => s.trim());
  const t = (parts.find(p => p.startsWith('t=')) || '').slice(2);
  const sigs = parts.filter(p => p.startsWith('v1=')).map(p => p.slice(3));
  if (!t || sigs.length === 0) return false;
  const ts = parseInt(t, 10);
  if (!Number.isFinite(ts) || Math.abs(nowMs / 1000 - ts) > toleranceSec) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`, 'utf8').digest('hex');
  const expectedBuf = Buffer.from(expected, 'utf8');
  return sigs.some(s => {
    const buf = Buffer.from(s, 'utf8');
    return buf.length === expectedBuf.length && crypto.timingSafeEqual(buf, expectedBuf);
  });
}

export async function readRawBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  return Buffer.concat(chunks).toString('utf8');
}

// ---------------------------------------------------------------------------
// 金额：全部用"分"(整数)计算。取整公式和前台 js/app.js 完全一致（Math.round(x*100)），
// 保证服务器算出的金额和顾客在页面上看到的一模一样。
// ---------------------------------------------------------------------------
export function toCents(amount) { return Math.round(Number(amount) * 100); }
export function centsToAmount(cents) { return cents / 100; }

// 前台 js/app.js 里 computeUnitPriceForQty 的服务器版本：
//   有阶梯定价分组且价目表不为空 -> 看分组内合计数量命中的档位，未达最低档按原价（折扣被忽略）
//   否则 -> 商品自己的折扣，没设置就用分类默认折扣，都没有就是原价
export function unitPriceFor(product, category, groupTiers, qtyForTier) {
  const base = parseFloat(product.price) || 0;
  const tiers = groupTiers || [];
  if (tiers.length > 0) {
    let applicable = null;
    tiers.forEach(t => { if (qtyForTier >= t.minQty) applicable = t; });
    return applicable ? applicable.unitPrice : base;
  }
  let discount = null;
  if (product.discount_percent !== null && product.discount_percent !== undefined) discount = parseFloat(product.discount_percent);
  else if (category && category.default_discount_percent !== null && category.default_discount_percent !== undefined) discount = parseFloat(category.default_discount_percent);
  if (discount !== null && !isNaN(discount)) return base * (1 - discount / 100);
  return base;
}

// 读取下单要用的全部目录数据（商品、分类、阶梯价、站点设置）
export async function loadCatalog(productIds) {
  const [products, categories, groups, tiers, settingsRows, nailOptions] = await Promise.all([
    sbRequest(`products?id=${inFilter(productIds)}&select=*`),
    sbRequest('categories?select=id,default_discount_percent,counts_toward_free_shipping,allow_online_checkout,is_active'),
    sbRequest('tiered_pricing_groups?select=id').catch(() => []),
    sbRequest('tiered_pricing_tiers?select=group_id,min_qty,unit_price&order=min_qty.asc').catch(() => []),
    sbRequest('site_settings?select=tax_rate,free_shipping_threshold,ship_promise_hours&limit=1'),
    sbRequest(`nail_options?product_id=${inFilter(productIds)}&select=*`).catch(() => [])
  ]);
  const productsById = {};
  (products || []).forEach(p => { productsById[p.id] = p; });
  const categoriesById = {};
  (categories || []).forEach(c => { categoriesById[c.id] = c; });
  const groupTiers = {};
  (groups || []).forEach(g => { groupTiers[g.id] = []; });
  (tiers || []).forEach(t => {
    if (!groupTiers[t.group_id]) groupTiers[t.group_id] = [];
    groupTiers[t.group_id].push({ minQty: parseInt(t.min_qty, 10), unitPrice: parseFloat(t.unit_price) });
  });
  const s = (settingsRows && settingsRows[0]) || {};
  const settings = {
    taxRate: (s.tax_rate !== null && s.tax_rate !== undefined) ? parseFloat(s.tax_rate) : 0.08,
    freeShippingThreshold: (s.free_shipping_threshold !== null && s.free_shipping_threshold !== undefined)
      ? parseFloat(s.free_shipping_threshold) : null,
    shipPromiseHours: s.ship_promise_hours || null
  };
  const nailOptionsById = {};
  (nailOptions || []).forEach(o => { nailOptionsById[o.product_id] = o; });
  return { productsById, categoriesById, groupTiers, settings, nailOptionsById };
}

function parseSpecList(input) {
  if (!input) return [];
  if (Array.isArray(input)) return input;
  if (typeof input === 'string') {
    // 和前台 robustParseSpec 保持一致：JSON 数组 / 逗号分隔文字 / 单个值
    try { const p = JSON.parse(input); if (Array.isArray(p)) return p; } catch (e) { /* 不是 JSON，继续往下 */ }
    if (input.includes(',')) return input.split(',').map(x => x.trim()).filter(Boolean);
    return input.trim() ? [input.trim()] : [];
  }
  return [];
}

export class CheckoutError extends Error {
  constructor(code, message, status = 400, extra = {}) {
    super(message);
    this.code = code;
    this.status = status;
    this.extra = extra;
  }
}

// 按目录数据重新计价：顾客只能提交"买什么、买几件"，价格全部由服务器算。
// 返回每一行的成交单价（分）、小计（分）、满额包邮用的小计（分）。
export function priceCart(rawItems, catalog) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) throw new CheckoutError('empty_cart', '购物车是空的。');
  if (rawItems.length > 50) throw new CheckoutError('too_many_items', '购物车商品太多。');

  // 先把同一商品同一规格的重复行合并（不应该出现，但不能信任前端）
  const merged = new Map();
  rawItems.forEach(it => {
    const productId = typeof it.productId === 'string' ? it.productId.trim() : '';
    const qty = Number(it.qty);
    if (!productId || !Number.isInteger(qty) || qty < 1 || qty > 50) {
      throw new CheckoutError('bad_item', '购物车里有无效的商品或数量。');
    }
    const shape = it.shape ? String(it.shape) : null;
    const size = it.size ? String(it.size) : null;
    const key = [productId, shape || '', size || ''].join('\u0001');
    if (merged.has(key)) merged.get(key).qty += qty;
    else merged.set(key, { productId, qty, shape, size });
  });
  const lines = [...merged.values()];

  const qtyByGroup = {};
  const qtyByProduct = {};
  lines.forEach(l => {
    const p = catalog.productsById[l.productId];
    if (!p) throw new CheckoutError('product_unavailable', `商品 ${l.productId} 已下架或不存在，请刷新页面后重新选择。`);
    qtyByProduct[l.productId] = (qtyByProduct[l.productId] || 0) + l.qty;
    if (p.tiered_pricing_group_id) {
      qtyByGroup[p.tiered_pricing_group_id] = (qtyByGroup[p.tiered_pricing_group_id] || 0) + l.qty;
    }
  });

  let subtotalCents = 0;
  let eligibleSubtotalCents = 0;
  const priced = lines.map(l => {
    const p = catalog.productsById[l.productId];
    const cat = catalog.categoriesById[p.category_id];
    if (!cat || cat.is_active === false) {
      throw new CheckoutError('category_unavailable', `商品 ${l.productId} 所在栏目暂未开放，请刷新页面。`);
    }
    if (cat.allow_online_checkout === false) {
      throw new CheckoutError('inquiry_only', `「${p.title_en || p.title || l.productId}」暂不支持在线付款，请通过邮件咨询报价。`);
    }
    // 穿戴甲这类带规格的商品：必须带甲型+尺寸；选项列表是字符串数组时校验必须在列表内
    const opt = catalog.nailOptionsById[l.productId];
    const shapes = opt ? parseSpecList(opt.shapes) : [];
    const sizes = opt ? parseSpecList(opt.sizes) : [];
    if (shapes.length > 0 || sizes.length > 0) {
      if (!l.shape || !l.size) throw new CheckoutError('missing_variant', `请为「${p.title_en || p.title}」选择甲型和尺寸。`);
      const asStrings = arr => arr.every(x => typeof x === 'string');
      if (asStrings(shapes) && shapes.length > 0 && !shapes.includes(l.shape)) throw new CheckoutError('bad_variant', '所选甲型无效，请刷新页面。');
      if (asStrings(sizes) && sizes.length > 0 && !sizes.includes(l.size)) throw new CheckoutError('bad_variant', '所选尺寸无效，请刷新页面。');
    } else if (l.shape || l.size) {
      throw new CheckoutError('bad_variant', '该商品没有可选规格，请刷新页面。');
    }

    const groupId = p.tiered_pricing_group_id;
    const tiers = groupId ? (catalog.groupTiers[groupId] || []) : [];
    const qtyForTier = groupId ? (qtyByGroup[groupId] || l.qty) : (qtyByProduct[l.productId] || l.qty);
    const unitCents = toCents(unitPriceFor(p, cat, tiers, qtyForTier));
    const lineCents = unitCents * l.qty;
    subtotalCents += lineCents;
    if (cat.counts_toward_free_shipping !== false) eligibleSubtotalCents += lineCents;
    return {
      productId: l.productId,
      title: p.title_en || p.title || l.productId,
      qty: l.qty,
      shape: l.shape,
      size: l.size,
      unitCents,
      lineCents,
      categoryId: p.category_id
    };
  });
  return { lines: priced, subtotalCents, eligibleSubtotalCents };
}

// ---------------------------------------------------------------------------
// 收款确认：把订单标成已付款，并发送"新订单"通知。Webhook 和成功页查询共用这一个入口，
// 数据库函数保证重复调用是安全的（已处理过的订单直接返回 already:true，不会重复通知）。
// ---------------------------------------------------------------------------
export async function fulfillPaidSession(session) {
  const orderId = session.client_reference_id || (session.metadata && session.metadata.order_id);
  if (!orderId) return { ok: false, reason: 'no_order_id' };
  if (session.payment_status !== 'paid') return { ok: false, reason: 'not_paid_yet', pending: true };

  const result = await sbRpc('mark_order_paid', {
    p_order_id: orderId,
    p_session_id: session.id,
    p_payment_intent: typeof session.payment_intent === 'string' ? session.payment_intent : (session.payment_intent && session.payment_intent.id) || null,
    p_amount_total_cents: session.amount_total
  });

  if (!result || result.ok === false) {
    // 收到了钱但订单对不上：不能自动处理，立刻提醒你人工查看（不抛错，避免 Stripe 无限重试）
    await sendOwnerAlert(
      '🚨 收款异常，需要人工处理',
      `订单 ${orderId} 收到 Stripe 付款，但校验没通过：${(result && result.reason) || 'unknown'}\n` +
      `Stripe 会话：${session.id}\n付款金额(分)：${session.amount_total}` +
      (result && result.expected_cents !== undefined ? `\n订单应收(分)：${result.expected_cents}` : '') +
      '\n请到 Stripe 后台核对这笔付款，必要时退款。'
    ).catch(() => {});
    return { ok: false, reason: result && result.reason };
  }

  // 确认邮件：重复调用是安全的（已发送过的会自动跳过；上次发送失败的会借这次机会重试）
  await sendOrderEmail(orderId, 'confirmation').catch(err => console.error('确认邮件出错:', err));

  if (!result.already) {
    await sendOrderNotification(orderId).catch(err => console.error('订单通知失败:', err));
    if (result.review_note) {
      await sendOwnerAlert('⚠️ 订单需要人工处理', `订单 ${orderId}：${result.review_note}`).catch(() => {});
    }
  }
  return { ok: true, already: !!result.already, orderId };
}
