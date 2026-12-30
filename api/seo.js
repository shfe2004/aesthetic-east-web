// /api/seo.js —— 商品详情页（/product/<ID>）和 sitemap.xml 的统一入口。
// 对外网址由 vercel.json 转进来：/product/:id → ?kind=product&id=…；/sitemap.xml → ?kind=sitemap。
// （合并成一个入口是为了不超过 Vercel Hobby 套餐 12 个 Serverless Function 的上限；逻辑在 api/_lib/ 下。）
import { productPage } from './_lib/product-page.js';
import { sitemapXml } from './_lib/sitemap.js';

export default async function handler(req, res) {
  const kind = String((req.query && req.query.kind) || '');
  if (kind === 'product') return productPage(req, res);
  if (kind === 'sitemap') return sitemapXml(req, res);
  res.status(404).send('Not found');
}
