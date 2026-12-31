// 服务端用的"第 1 件的价格"——跟前台 js/app.js 的 computeUnitPriceForQty(item, 1) 同一套规则：
// 有阶梯价就按阶梯；否则看商品自己的折扣，没有再用分类的默认折扣。
// 商品详情页（结构化数据）和商品目录 feed 都用它，保证两边给搜索引擎/Meta 的价格一致。
export function unitPriceForOne(product, categoryRow, tiers) {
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
