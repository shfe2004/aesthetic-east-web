// /api/track.js —— 访问统计 / 商品浏览兴趣上报的统一入口。
// 对外网址不变：/api/track-visit 和 /api/track-product-interest 由 vercel.json 转到这里（?kind=visit / interest）。
// 合并是为了不超过 Vercel Hobby 套餐 12 个 Serverless Function 的上限；各自的逻辑在 api/_lib/ 下，没有改动。
import { trackVisit } from './_lib/track-visit.js';
import { trackProductInterest } from './_lib/track-product-interest.js';

export default async function handler(req, res) {
  const kind = String((req.query && req.query.kind) || '');
  if (kind === 'visit') return trackVisit(req, res);
  if (kind === 'interest') return trackProductInterest(req, res);
  res.status(404).json({ error: 'Unknown kind' });
}
