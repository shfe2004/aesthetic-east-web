// /api/seo.js —— 商品详情页（/product/<ID>）、sitemap.xml、商品目录 feed（/api/product-feed）的统一入口。
// 对外网址由 vercel.json 转进来：/product/:id → ?kind=product&id=…；/sitemap.xml → ?kind=sitemap；/api/product-feed → ?kind=feed。
// （合并成一个入口是为了不超过 Vercel Hobby 套餐 12 个 Serverless Function 的上限；逻辑在 api/_lib/ 下。）
import { productPage } from './_lib/product-page.js';
import { sitemapXml } from './_lib/sitemap.js';
import { productFeed } from './_lib/product-feed.js';

export default async function handler(req, res) {
  const kind = String((req.query && req.query.kind) || '');
  if (kind === 'product') return productPage(req, res);
  if (kind === 'sitemap') return sitemapXml(req, res);
  if (kind === 'feed') return productFeed(req, res);
  res.status(404).send('Not found');
}
