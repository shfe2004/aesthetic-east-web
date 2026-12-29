// /api/sitemap.js —— sitemap.xml（由 vercel.json 把 /sitemap.xml 转进来）
// 列出首页和所有"在售分类"下的商品详情页，供 Google 等搜索引擎抓取。
const DEFAULT_SITE = 'https://www.huahua-art.com';

function xmlEsc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

async function sb(base, key, path) {
  const r = await fetch(`${base}/rest/v1/${path}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
  if (!r.ok) throw new Error(`${path.split('?')[0]}: HTTP ${r.status}`);
  return r.json();
}

export default async function handler(req, res) {
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_ANON_KEY;
  const siteUrl = (process.env.SITE_URL || DEFAULT_SITE).replace(/\/$/, '');
  if (!supabaseUrl || !supabaseKey) { res.status(500).send('SUPABASE_URL / SUPABASE_ANON_KEY not configured'); return; }
  try {
    const [products, cats] = await Promise.all([
      sb(supabaseUrl, supabaseKey, 'products?select=id,category_id,created_at&order=created_at.desc&limit=5000'),
      sb(supabaseUrl, supabaseKey, 'categories?select=id,is_active').catch(() => [])
    ]);
    const inactive = new Set(cats.filter(c => c.is_active === false).map(c => c.id));
    const urls = [`  <url><loc>${xmlEsc(siteUrl + '/')}</loc></url>`];
    products.filter(p => p.id && !inactive.has(p.category_id)).forEach(p => {
      const lastmod = p.created_at ? `<lastmod>${xmlEsc(String(p.created_at).slice(0, 10))}</lastmod>` : '';
      urls.push(`  <url><loc>${xmlEsc(siteUrl + '/product/' + encodeURIComponent(p.id))}</loc>${lastmod}</url>`);
    });
    res.status(200);
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    res.send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`);
  } catch (e) {
    console.error('sitemap error', e.message);
    res.status(502).send('sitemap temporarily unavailable');
  }
}
