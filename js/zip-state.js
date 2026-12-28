/* js/zip-state.js
 * 邮编前三位 → 所属州。只用来在结算页给顾客一个"州和邮编好像对不上"的软提示，
 * 不是权威校验（真正的地址校验仍然是 Shippo / USPS）。
 *   ZipState.statesForZip('96732') -> ['HI']
 *   ZipState.statesForZip('20500') -> ['DC','MD','VA']   （华盛顿特区周边，三个都算对）
 *   ZipState.statesForZip('09001') -> null               （军邮 / 未分配 / 查不到：不做任何提示）
 * 表按 USPS 的 ZIP-3 分区整理。州界附近少数邮编前缀会跨州，所以只要查到的州里"包含"顾客选的州就不提示，
 * 并且提示出现后顾客可以点"保持不变"继续，绝不会因为这张表误判而无法下单。
 */
(function (root) {
  var RANGES = [
    [5, 5, 'NY'], [6, 7, 'PR'], [8, 8, 'VI'], [9, 9, 'PR'],
    [10, 27, 'MA'], [28, 29, 'RI'], [30, 38, 'NH'], [39, 49, 'ME'],
    [50, 54, 'VT'], [55, 55, 'MA'], [56, 59, 'VT'], [60, 69, 'CT'], [70, 89, 'NJ'],
    [100, 149, 'NY'], [150, 196, 'PA'], [197, 199, 'DE'],
    [200, 205, 'DC'], [206, 219, 'MD'], [220, 246, 'VA'], [247, 268, 'WV'],
    [270, 289, 'NC'], [290, 299, 'SC'], [300, 319, 'GA'], [320, 339, 'FL'], [341, 349, 'FL'],
    [350, 369, 'AL'], [370, 385, 'TN'], [386, 397, 'MS'], [398, 399, 'GA'],
    [400, 427, 'KY'], [430, 459, 'OH'], [460, 479, 'IN'], [480, 499, 'MI'],
    [500, 528, 'IA'], [530, 549, 'WI'], [550, 567, 'MN'], [569, 569, 'DC'],
    [570, 577, 'SD'], [580, 588, 'ND'], [590, 599, 'MT'],
    [600, 629, 'IL'], [630, 658, 'MO'], [660, 679, 'KS'], [680, 693, 'NE'],
    [700, 715, 'LA'], [716, 729, 'AR'], [730, 749, 'OK'], [750, 799, 'TX'],
    [800, 816, 'CO'], [820, 831, 'WY'], [832, 838, 'ID'],
    [840, 847, 'UT'], [850, 865, 'AZ'], [870, 884, 'NM'], [885, 885, 'TX'], [889, 898, 'NV'],
    [900, 961, 'CA'], [967, 968, 'HI'], [969, 969, 'GU'],
    [970, 979, 'OR'], [980, 994, 'WA'], [995, 999, 'AK']
  ];
  // 已知会跨州的前缀：这些前缀下，列出的州都算"对"
  var MULTI = {
    200: ['DC', 'MD', 'VA'], 201: ['VA', 'DC', 'MD'], 202: ['DC', 'MD', 'VA'], 203: ['DC', 'MD', 'VA'],
    204: ['DC', 'MD', 'VA'], 205: ['DC', 'MD', 'VA'], 206: ['MD', 'DC', 'VA'], 207: ['MD', 'DC', 'VA'],
    208: ['MD', 'DC', 'VA'], 209: ['MD', 'DC', 'VA'], 220: ['VA', 'DC', 'MD'], 221: ['VA', 'DC', 'MD'],
    222: ['VA', 'DC', 'MD'], 223: ['VA', 'DC', 'MD'],
    247: ['WV', 'VA'], 248: ['WV', 'VA'], 249: ['WV', 'VA'],
    834: ['ID', 'WY'], 733: ['TX'], 424: ['KY', 'IN'], 479: ['IN', 'KY'],
    718: ['AR', 'LA', 'TX'], 719: ['AR', 'TX'], 755: ['TX', 'AR'], 756: ['TX', 'AR', 'LA'],
    386: ['MS', 'TN'], 387: ['MS', 'LA'], 395: ['MS', 'LA'], 397: ['MS', 'TN', 'AL'],
    638: ['MO', 'IL', 'KY'], 639: ['MO', 'AR', 'TN'], 654: ['MO', 'AR'], 656: ['MO', 'AR'],
    415: ['KY', 'WV', 'VA'], 416: ['KY', 'WV', 'VA'], 417: ['KY', 'VA', 'TN'], 418: ['KY', 'VA', 'TN'],
    597: ['MT', 'ID'], 838: ['ID', 'WA'], 897: ['NV', 'CA'], 961: ['CA', 'NV'], 799: ['TX', 'NM'], 885: ['TX', 'NM'],
    856: ['AZ', 'NM'], 863: ['AZ', 'NV'], 864: ['AZ', 'NV', 'CA'], 865: ['AZ', 'NM', 'UT']
  };
  var TABLE = null;
  function build() {
    TABLE = new Array(1000);
    RANGES.forEach(function (r) { for (var i = r[0]; i <= r[1]; i++) TABLE[i] = [r[2]]; });
    Object.keys(MULTI).forEach(function (k) { TABLE[Number(k)] = MULTI[k]; });
  }
  function statesForZip(zip) {
    var z = String(zip || '').trim();
    if (!/^\d{5}(-\d{4})?$/.test(z)) return null;
    if (!TABLE) build();
    var s = TABLE[parseInt(z.slice(0, 3), 10)];
    return s ? s.slice() : null;
  }
  var api = { statesForZip: statesForZip };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ZipState = api;
})(typeof window !== 'undefined' ? window : this);
