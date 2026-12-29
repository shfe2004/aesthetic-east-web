// /api/product-page.js —— 商品详情页的服务端入口：/product/<商品ID>（由 vercel.json 的 rewrites 转进来）
//
// 为什么要在服务端处理：Instagram / Pinterest / Facebook Marketplace 的分享预览、Google 的商品结果，
// 抓取页面时看的是"服务器返回的 HTML"，不会（或不一定会）执行页面里的脚本。所以这里把这件商品的
// 标题、描述、主图、价格、库存状态先写进页面的 <head>（meta / Open Graph / Twitter Card / JSON-LD），
// 再把原来的前台页面（index.html）整个返回；页面里的 js/app.js 加载后读取网址里的商品 ID，把详情视图显示出来。
//
// 数据来自公开可读的表，用 SUPABASE_URL + SUPABASE_ANON_KEY（跟 product-feed.js 同一组环境变量）。
// 可选环境变量：SITE_URL（规范网址，默认 https://www.huahua-art.com）、SITE_NAME（默认 Huahua Art）。

const ID_RE = /^[A-Za-z0-9._~-]{1,100}$/;
const DEFAULT_SITE = 'https://www.huahua-art.com';

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// JSON-LD 放在 <script> 里：把 < 转成 \u003c，防止内容里出现 </script> 提前结束标签
function jsonLd(obj) {
  return JSON.stringify(obj).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}

function plain(s) {
  return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
}

function truncate(s, n) {
  s = plain(s);
  return s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…';
}

async function sb(base, key, path) {
  const r = await fetch(`${base}/rest/v1/${path}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
  if (!r.ok) throw new Error(`${path.split('?')[0]}: HTTP ${r.status}`);
  return r.json();
}

// 这次请求用哪个域名去取 index.html：只在白名单内才信任请求头里的 Host（防止被拿来请求任意网址）
function originForStatic(req, siteUrl) {
  const allowed = new Set();
  try { allowed.add(new URL(siteUrl).host); } catch (e) {}
  try {
    const h = new URL(siteUrl).host;
    allowed.add(h.startsWith('www.') ? h.slice(4) : 'www.' + h);
  } catch (e) {}
  [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL]
    .filter(Boolean).forEach(h => allowed.add(String(h).replace(/^https?:\/\//, '')));
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  return allowed.has(host) ? `https://${host}` : siteUrl;
}

// 第 1 件的价格：跟前台 computeUnitPriceForQty(item, 1) 同一套规则
function unitPriceForOne(product, categoryRow, tiers) {
  const base = parseFloat(product.price) || 0;
  if (tiers && tiers.length > 0) {
    let applicable = null;
    tiers.forEach(t => { if (1 >= t.minQty) applicable = t; });
    return applicable ? applicable.unitPrice : base;
  }
  let d = product.discount_percent;
  if (d === null || d === undefined) d = categoryRow ? categoryRow.default_discount_percent : null;
  if (d !== null && d !== undefined && !isNaN(parseFloat(d))) return base * (1 - parseFloat(d) / 100);
  return base;
}

export default async function handler(req, res) {
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_ANON_KEY;
  const siteUrl = (process.env.SITE_URL || DEFAULT_SITE).replace(/\/$/, '');
  const brand = process.env.SITE_NAME || 'Huahua Art';
  const id = String((req.query && req.query.id) || '');

  const fallbackToHome = () => {
    // 取不到商品数据/页面模板时，退回到首页（带 ?product= 的老深链接会自动滚动到该商品卡片）
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(302, `/?product=${encodeURIComponent(id.slice(0, 100))}`);
  };

  if (!supabaseUrl || !supabaseKey) { console.error('product-page: missing SUPABASE env'); return fallbackToHome(); }

  let html;
  try {
    const r = await fetch(`${originForStatic(req, siteUrl)}/index.html`, { headers: { Accept: 'text/html' } });
    if (!r.ok) throw new Error('index.html HTTP ' + r.status);
    html = await r.text();
  } catch (e) {
    console.error('product-page: cannot load index.html', e.message);
    return fallbackToHome();
  }

  let product = null, images = [], category = null, tiers = [], available = true;
  if (ID_RE.test(id)) {
    try {
      const rows = await sb(supabaseUrl, supabaseKey, `products?id=eq.${encodeURIComponent(id)}&select=*&limit=1`);
      product = rows[0] || null;
      if (product) {
        const [imgRows, catRows] = await Promise.all([
          sb(supabaseUrl, supabaseKey, `product_images?product_id=eq.${encodeURIComponent(id)}&select=image_url,display_order&order=display_order.asc`).catch(() => []),
          sb(supabaseUrl, supabaseKey, `categories?id=eq.${encodeURIComponent(product.category_id)}&select=*&limit=1`).catch(() => [])
        ]);
        images = imgRows.map(r => r.image_url).filter(Boolean);
        category = catRows[0] || null;
        if (category && category.is_active === false) product = null; // 分类已下架：前台不展示，这里也当作不存在
      }
      if (product && product.tiered_pricing_group_id) {
        const t = await sb(supabaseUrl, supabaseKey, `tiered_pricing_tiers?group_id=eq.${encodeURIComponent(product.tiered_pricing_group_id)}&select=min_qty,unit_price&order=min_qty.asc`).catch(() => []);
        tiers = t.map(x => ({ minQty: parseInt(x.min_qty, 10), unitPrice: parseFloat(x.unit_price) }));
      }
      if (product) {
        if (product.category_id === 'nails') {
          // 跟前台一样：没有配置过库存的穿戴甲视为有货；配置过的，只要有一个组合有货就算有货
          const av = await sb(supabaseUrl, supabaseKey, `nail_variant_availability?product_id=eq.${encodeURIComponent(id)}&select=in_stock`).catch(() => []);
          available = av.length === 0 ? true : av.some(r => !!r.in_stock);
        } else {
          available = (parseInt(product.stock_quantity || 0, 10) || 0) > 0;
        }
      }
    } catch (e) {
      console.error('product-page: data error', e.message);
      return fallbackToHome();
    }
  }

  // ---------- 商品不存在：返回 404 + noindex，页面里的脚本会显示"找不到商品" ----------
  if (!product) {
    const head = `<meta name="robots" content="noindex">\n<title>${esc(brand)}</title>\n`;
    html = html.replace(/<title>[\s\S]*?<\/title>/i, '').replace(/<\/head>/i, head + '</head>');
    res.status(404);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=60');
    return res.send(html);
  }

  const url = `${siteUrl}/product/${encodeURIComponent(product.id)}`;
  const title = plain(product.title_en || product.title || product.id);
  const pageTitle = `${title} | ${brand}`;
  const descSource = product.description_en || product.description_zh || product.subtitle_en || title;
  const metaDesc = truncate(descSource, 200);
  const imgList = [...new Set([...(images.length ? images : []), product.spin_image].filter(u => /^https?:\/\//i.test(u || '')))];
  const mainImage = imgList[0] || '';
  const price = unitPriceForOne(product, category, tiers);
  const priceStr = price.toFixed(2);
  const online = !(category && category.allow_online_checkout === false); // 仅咨询的分类（如古董家具）不标价格/不可购买

  const ld = {
    '@context': 'https://schema.org/',
    '@type': 'Product',
    name: title,
    sku: product.id,
    description: truncate(descSource, 5000),
    brand: { '@type': 'Brand', name: brand },
    url
  };
  if (imgList.length) ld.image = imgList;
  if (online) {
    ld.offers = {
      '@type': 'Offer',
      url,
      priceCurrency: 'USD',
      price: priceStr,
      availability: available ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      itemCondition: 'https://schema.org/NewCondition',
      seller: { '@type': 'Organization', name: brand }
    };
  }

  const tags = [
    `<title>${esc(pageTitle)}</title>`,
    `<meta name="description" content="${esc(metaDesc)}">`,
    `<link rel="canonical" href="${esc(url)}">`,
    `<meta property="og:type" content="product">`,
    `<meta property="og:site_name" content="${esc(brand)}">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(metaDesc)}">`,
    `<meta property="og:url" content="${esc(url)}">`,
    mainImage ? `<meta property="og:image" content="${esc(mainImage)}">` : '',
    mainImage ? `<meta name="twitter:card" content="summary_large_image">` : `<meta name="twitter:card" content="summary">`,
    `<meta name="twitter:title" content="${esc(title)}">`,
    `<meta name="twitter:description" content="${esc(metaDesc)}">`,
    mainImage ? `<meta name="twitter:image" content="${esc(mainImage)}">` : '',
    online ? `<meta property="product:price:amount" content="${priceStr}">` : '',
    online ? `<meta property="product:price:currency" content="USD">` : '',
    online ? `<meta property="product:availability" content="${available ? 'in stock' : 'out of stock'}">` : '',
    `<script type="application/ld+json">${jsonLd(ld)}</script>`
  ].filter(Boolean).join('\n');

  // 去掉模板里原有的 <title> 和同名 meta，换成这件商品的
  html = html
    .replace(/<title>[\s\S]*?<\/title>/i, '')
    .replace(/<meta\s+name=["']description["'][^>]*>/gi, '')
    .replace(/<link\s+rel=["']canonical["'][^>]*>/gi, '');
  if (!/<base\s/i.test(html)) html = html.replace(/<head[^>]*>/i, m => `${m}\n<base href="/">`);
  html = html.replace(/<\/head>/i, `${tags}\n</head>`);

  // 不执行脚本的抓取器也能读到的正文摘要（脚本正常运行时会被详情视图盖住/忽略）
  const noscript = `<noscript><h1>${esc(title)}</h1><p>${esc(metaDesc)}</p>${online ? `<p>$${priceStr} USD — ${available ? 'In stock' : 'Out of stock'}</p>` : ''}</noscript>`;
  html = html.replace(/<body[^>]*>/i, m => `${m}\n${noscript}`);

  res.status(200);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  // 边缘缓存 5 分钟：价格/库存变化后，分享预览最多慢 5 分钟更新；页面里实际显示的价格库存永远是实时的
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=3600');
  return res.send(html);
}
