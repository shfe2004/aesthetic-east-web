/* =================================================_
   Aesthetic East - 前台全功能控制脚本 (毫米mm与英寸in实时换算版)
   ================================================= */

// 语言状态：优先读取 localStorage 里保存的选择（与后台管理页共用同一个 key，切换一次全站同步）
let currentLang = localStorage.getItem('site_lang') || 'en';
let cart = [];
// 购物车里每一项的实时库存核对结果：key 是购物车项自己的 cartItemId，value 是
// { qtyAvailable, sufficient }，由 refreshCartStockStatus() 向后端 check_cart_stock 这个
// RPC 查询后填充。这样库存不够能在购物车里就提醒顾客，不用等到结算最后一步才发现
// （最后一步的 create_order_with_stock_check 仍然保留，作为真正下单时的最终防线）。
let cartStockStatus = {};
let cartStockCheckSeq = 0;
// 当前订单选中的快递方式（点击"计算运费"后由 Shippo 返回，顾客选一个后存在这里）
let selectedShippingRate = null;
let currentShippoShipmentId = null;
// 这次询价用的包裹重量/尺寸（见 js/shipping-config.js 的 computeParcelForCart），跟着订单
// 一起存下来——后台"生成运单"时如果发现这次报价已经过期，需要拿这份包裹信息重新问一次价。
let currentShippingParcel = null;
// Shippo 地址校验结果：地址询价成功，但 Shippo 认为这个收货地址不太对（比如找不到唯一匹配、
// 门牌号/公寓号有疑问）时是 true——不直接拦死下单（Shippo 的校验本身偶尔会有误判），
// 而是要求顾客勾选"我已确认地址无误"之后才能继续付款，见 processPayment() 里的检查。
let addressValidationFailed = false;
// 结算税率，从后台 site_settings 里读，读不到时兜底用 8%（跟原来硬编码的值保持一致）
let siteTaxRate = 0.08;
// 满额包邮门槛（$），从后台 site_settings.free_shipping_threshold 里读；null 表示没开启这个功能
let siteFreeShippingThreshold = null;
// 承诺发货时间（小时），从后台 site_settings.ship_promise_hours 里读；null/0 表示没开启这条提示
let shipPromiseHours = null;
// 穿戴甲手工制作视频的地址，读到了才显示这个模块；真正开始加载视频文件延迟到它滚动进可视区域时
let nailsVideoUrl = null;
let activeSelections = {};
let isSpinning = false;
let spinStartX = 0;
let currentRotationY = 0;
let zoomScale = 1;
let zoomTranslateX = 0;
let zoomTranslateY = 0;
let isZoomDragging = false;
let zoomStartX = 0;
let zoomStartY = 0;

// 当前正在查看尺寸指南的商品 ID
let currentDimensionProductId = null;

// 当前正在查看穿戴甲尺码对照的商品 ID
let currentSizeGuideProductId = null;

// 穿戴甲行业参考尺码对照表（单位 mm，指甲床最宽处宽度）。
// 商家没有针对某个尺码/某根手指填写自定义值时，用这份数据兜底显示，仅供参考，具体以到手实物为准。
const NAIL_STANDARD_SIZE_CHART = {
  XS: { thumb: 13.0, index: 10.0, middle: 10.5, ring: 10.0, pinky: 8.0 },
  S:  { thumb: 14.5, index: 11.0, middle: 11.5, ring: 11.0, pinky: 8.5 },
  M:  { thumb: 16.0, index: 12.0, middle: 13.0, ring: 12.0, pinky: 9.5 },
  L:  { thumb: 17.5, index: 13.5, middle: 14.5, ring: 13.5, pinky: 10.5 }
};
const NAIL_SIZE_FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];

// 全站唯一的双语翻译字典（原先 index.html 底部还有一份重复的 translations 字典，
// 两处都用 `let currentLang` 在全局作用域声明，浏览器解析第二个 <script> 时会直接抛出
// "Identifier 'currentLang' has already been declared" 的 SyntaxError，导致那整段内联脚本
// 完全不执行——这就是横幅/Hero文案/结算表单/footer 等大部分文字点"中文/EN"按钮没反应的真正原因。
// 现在把两份字典合并成这一份，index.html 里重复的那段内联脚本已经删除。
const i18n = {
  en: {
    topBanner: "✨ Free US Shipping on Nails & Merch over $50",
    adminBtn: "Admin",
    heroTag: "Curated Asian Aesthetics",
    heroTitle: "Handcrafted Press-Ons & Chinese Furniture",
    heroDesc: "Bringing oriental craftsmanship and pop art into modern American homes.",
    nailsSectionTitle: "Handcrafted Press-On Nails",
    nailsSubTitle: "Click image to enlarge · View custom size specs inside",
    merchSectionTitle: "Original Acrylic Merch",
    merchSubTitle: "High definition printing & standees",
    furnitureSectionTitle: "Restored Antique Furniture",
    furnitureSubTitle: "One-of-a-kind pieces · See each listing for condition details",
    loadingText: "Loading...",
    noItemsInFilter: "No items yet.",
    cartTitle: "Shopping Bag",
    cartEmpty: "Your cart is empty.",
    subtotalLabel: "Subtotal",
    checkoutBtn: "Proceed to Checkout",
    dimModalTitle: "Product Dimensions",
    unitConversionLabel: "Unit Conversion:",
    closeBtn: "Close",
    shippingCheckoutTitle: "Shipping & Checkout",
    placeholderFirstName: "First Name *",
    placeholderLastName: "Last Name *",
    placeholderEmail: "Email Address *",
    placeholderPhone: "Phone (10 digits) *",
    placeholderAddress: "Street Address (e.g., 123 Main St) *",
    placeholderAddress2: "Apt / Suite / Unit (optional)",
    addressHouseNumberWarning: "Please include a house/building number (e.g., \"123 Main St\"), not just the street name.",
    addressValidationWarningDefault: "We couldn't confirm this exact address. Please double-check it before continuing.",
    addressValidationOverrideLabel: "I've double-checked and this address is correct — continue anyway.",
    addressValidationBlockedAlert: "We couldn't verify your shipping address. Please check the box confirming it's correct, or fix the address above, before placing your order.",
    placeholderCity: "City *",
    selectState: "Select State *",
    selectStateShort: "Select",
    placeholderZip: "Zip (5 digits) *",
    taxLabel: "Est. Tax (8%):",
    totalLabel: "Total:",
    payBtn: "Continue to Secure Payment",
    zipSuggestionText: "USPS suggests ZIP code {zip} for this address.",
    zipSuggestionUse: "Use {zip}",
    payRedirectNote: "You'll be taken to Stripe's secure page to pay. We never see or store your card number.",
    inquireBtn: "Inquire for Quote",
    inquireNote: "Antique furniture is quoted individually (including freight). Email us and we'll reply with a quote and payment link.",
    cartInquiryRemoved: "Some items can't be paid for online and were removed from your bag. Please email us for a quote.",
    confirmingTitle: "Confirming your payment…",
    confirmingDesc: "This usually takes a few seconds. Please don't close this page.",
    confirmingSlow: "Your payment is taking longer than usual to confirm. If you were charged, your order is safe — we'll email a receipt, or contact us with the order number below.",
    paymentCancelled: "Payment cancelled — no charge was made. Your bag is still saved.",
    priceChangedMsg: "Prices or shipping just changed. Please review the updated total and try again.",
    checkoutGenericError: "We couldn't start the payment. Please try again in a moment, or email us if it keeps happening.",
    orderExpiredMsg: "This payment session expired and no charge was made. Please check out again.",
    successDesc: "Payment received. Your order summary for",
    processingBtn: "Processing...",
    successTitle: "Thank You for Your Order!",
    continueShoppingBtn: "Continue Shopping",
    receiptTitle: "Order Summary",
    labelFirstName: "First Name *",
    labelLastName: "Last Name *",
    labelEmail: "Email Address *",
    labelPhone: "Phone (10 digits) *",
    labelAddress: "Street Address *",
    labelAddress2: "Apt / Suite / Unit (optional)",
    labelCity: "City *",
    labelState: "State *",
    labelZip: "ZIP Code *",
    labelCountry: "Country",
    checkoutItemsTitle: "Your items",
    soldOutLegend: "Crossed-out options are sold out.",
    removeItem: "Remove",
    cartFreeShipRemaining: "Add ${amt} more to get free US shipping (nails & merch).",
    cartFreeShipReached: "You qualify for free US shipping!",
    totalBeforeShipping: "Total before shipping:",
    shippingPendingShort: "Calculated after address",
    nailsVideoLabel: "How it's made",
    closeLabel: "Close",
    receiptOrderId: "Order ID",
    receiptSaveHint: "Please keep your Order ID. You will need it for any question, cancellation or return.",
    receiptItems: "Items",
    receiptQty: "Qty",
    receiptSubtotal: "Subtotal",
    receiptTax: "Sales Tax",
    receiptShipping: "Shipping",
    receiptShippingFree: "Free",
    receiptShippingTbd: "To be quoted",
    receiptTotal: "Total",
    receiptShipTo: "Ship To",
    receiptShipMethod: "Shipping Method",
    receiptShipMethodFreight: "Freight / manually quoted",
    receiptContactEmail: "Order contact email",
    receiptTrackingNote: "Your tracking number is not available yet. It is created when your order ships, and we will send it to {email}.",
    receiptFurnitureShipNote: "Your order contains antique furniture. The shipping cost will be quoted separately and confirmed with you before it ships. The total above does not include it yet.",
    receiptQuestions: "Questions, cancellations or returns: email {email} and include your Order ID.",
    policyLinkLabel: "Shipping & Returns Policy",
    policyTitle: "Shipping & Returns Policy",
    policyFooterLink: "Shipping & Returns Policy",
    trackOrderLink: "Track your order",
    shareBtn: "Share", shareCopy: "Copy link", shareCopied: "Link copied!", shareEmail: "Email", shareEmailBody: "Thought you might like this:",
    viewDetails: "View details", backToShop: "← Back to shop", productNotFound: "Sorry, we couldn't find that product.", productDescriptionTitle: "About this piece", productDimensionsLabel: "Dimensions", pdShape: "Shape:", pdSize: "Size:",
    stateZipWarningText: "ZIP code {zip} is in {states}, but you selected {state}. Please check which one is correct.",
    stateZipUse: "Use {st}", stateZipKeep: "Keep {st}",
    stateZipBlockedAlert: "Your state and ZIP code don't seem to match. Please choose the correct state, or confirm that what you entered is right, before continuing.",
    policyCartNote: "Custom-made and personalized items are final sale once shipped (defects excepted).",
    policyCheckoutNote: "By placing your order you agree to our",
    nailsPolicyNote: "Made to order. Final sale once shipped, except defects.",
    policyLinkShort: "Return policy",
    policyNote_merch: "Personalized items are final sale once shipped, except defects.",
    policyNote_furniture: "One of a kind. Quoted individually (incl. freight) — email us for a quote. Final sale once shipped, except damage or not as described.",
    footerSub: "Mobile-First Dynamic E-Commerce Storefront",
    sizeGuide: "Size Guide",
    calcShippingBtn: "Recalculate Shipping",
    calculatingShippingBtn: "Calculating...",
    shippingLabel: "Shipping:",
    chooseShippingPrompt: "Select a shipping option:",
    shippingAutoHint: "Shipping cost will appear automatically once your address is complete.",
    manualShippingNote: "This order contains antique furniture — shipping cost will be quoted manually and confirmed with you after checkout.",
    shipPromiseTemplate: "📦 Ships within {h} hours of order confirmation (excludes antique furniture).",
    shippingCalcError: "Could not get shipping rates. Please check your address and try again.",
    shippingNotCalculatedYet: "Please finish entering your address so we can calculate shipping before completing payment.",
    fillAddressFirst: "Please fill in your address, city, state and zip first.",
    soldOutBtn: "Sold Out",
    variantSoldOutAlert: "Sorry, this option is currently sold out or you have reached the available stock.",
    orderFailedGeneric: "Order failed, please adjust the quantity and try again.",
    cartStockInsufficientOne: "Only 1 left in stock",
    cartStockInsufficientMany: "Only {n} left in stock",
    cartStockOutOfStock: "Out of stock",
    cartStockWarningBanner: "Some items in your bag exceed available stock. Please adjust the quantity before checkout.",
    checkingStockBtn: "Checking stock...",
    nailsVideoCaption: "Handmade, start to finish",
    tryOnBtn: "Try On",
    tryonModalTitle: "Virtual Try-On",
    tryonDisclaimer: "Simulated preview on a standard hand model — actual color, shine and fit may vary from real nails.",
    tryonSwitchLabel: "Try another design:",
    tryonLoadError: "Could not load this design's preview image.",
    freeShippingAppliedMsg: "🎉 Your order qualifies for free US shipping!",
    tieredPricingFromLabel: "from"
  },
  zh: {
    topBanner: "✨ 穿戴甲与周边满$50免美国境内运费",
    adminBtn: "管理后台",
    heroTag: "精选东方美学",
    heroTitle: "手工穿戴甲与东方家具",
    heroDesc: "将东方手工艺与现代波普艺术完美融入北美现代家居生活。",
    nailsSectionTitle: "纯手工定制穿戴甲",
    nailsSubTitle: "点击图片放大 · 内含标准与定制尺寸规格指南",
    merchSectionTitle: "原创动漫与艺术周边",
    merchSubTitle: "高清数码印花与精品亚克力立牌",
    furnitureSectionTitle: "经典修复古董家具",
    furnitureSubTitle: "每件均为独一无二的单品 · 成色与修复情况详见商品说明",
    loadingText: "加载中...",
    noItemsInFilter: "暂无商品。",
    cartTitle: "购物袋",
    cartEmpty: "您的购物车是空的。",
    subtotalLabel: "小计",
    checkoutBtn: "前往结账",
    dimModalTitle: "商品尺寸与规格",
    unitConversionLabel: "单位换算：",
    closeBtn: "关闭",
    shippingCheckoutTitle: "配送与结算信息",
    placeholderFirstName: "名 (First Name) *",
    placeholderLastName: "姓 (Last Name) *",
    placeholderEmail: "电子邮箱 (Email) *",
    placeholderPhone: "手机号码 (10位数字) *",
    placeholderAddress: "详细街道地址 *",
    placeholderAddress2: "公寓/门牌号 Apt/Suite/Unit（选填）",
    addressHouseNumberWarning: "请填写门牌号（例如 \"123 Main St\"），不能只写街道名。",
    addressValidationWarningDefault: "系统无法确认这个地址是否准确，请再检查一遍再继续。",
    addressValidationOverrideLabel: "我已经核对过，这个地址没问题——仍要继续。",
    addressValidationBlockedAlert: "系统无法核实这个收货地址。请勾选确认地址无误，或修改上面的地址后再下单。",
    placeholderCity: "城市 (City) *",
    selectState: "选择州 (State) *",
    selectStateShort: "请选择",
    placeholderZip: "邮编 (5位数字) *",
    taxLabel: "预估税费 (8%):",
    totalLabel: "总计:",
    payBtn: "前往安全付款",
    zipSuggestionText: "USPS 建议这个地址的邮编是 {zip}。",
    zipSuggestionUse: "改用 {zip}",
    payRedirectNote: "点击后将跳转到 Stripe 的安全付款页面完成支付。我们不会接触或保存您的银行卡号。",
    inquireBtn: "咨询报价",
    inquireNote: "古董家具需单独报价（含货运）。请发邮件给我们，我们会回复报价和付款链接。",
    cartInquiryRemoved: "部分商品不支持在线付款，已从购物袋移除。请发邮件向我们咨询报价。",
    confirmingTitle: "正在确认您的付款…",
    confirmingDesc: "通常只需几秒钟，请不要关闭此页面。",
    confirmingSlow: "付款确认比平时慢。如果您已被扣款，订单是安全的——我们会发送收据邮件，或凭下方订单号联系我们。",
    paymentCancelled: "付款已取消，没有扣款。您的购物袋仍然保留。",
    priceChangedMsg: "商品价格或运费刚刚有变化，请核对最新金额后重试。",
    checkoutGenericError: "暂时无法发起付款，请稍后重试；如果持续出现，请发邮件联系我们。",
    orderExpiredMsg: "这次付款已过期，没有扣款。请重新结算。",
    successDesc: "已收到付款，订单清单如下，收件人：",
    processingBtn: "处理中...",
    successTitle: "感谢您的订购！",
    continueShoppingBtn: "继续购物",
    receiptTitle: "订单清单",
    labelFirstName: "名 *",
    labelLastName: "姓 *",
    labelEmail: "邮箱 *",
    labelPhone: "手机号（10 位数字）*",
    labelAddress: "街道地址 *",
    labelAddress2: "公寓 / 单元号（选填）",
    labelCity: "城市 *",
    labelState: "州 *",
    labelZip: "邮编 *",
    labelCountry: "国家",
    checkoutItemsTitle: "您的商品",
    soldOutLegend: "带删除线的选项已售罄。",
    removeItem: "移除",
    cartFreeShipRemaining: "再买 ${amt} 即可享受美国境内免运费（穿戴甲与周边）。",
    cartFreeShipReached: "已满足美国境内免运费条件！",
    totalBeforeShipping: "合计（不含运费）：",
    shippingPendingShort: "填完地址后计算",
    nailsVideoLabel: "制作过程",
    closeLabel: "关闭",
    receiptOrderId: "订单号",
    receiptSaveHint: "请保存好订单号，咨询、取消订单或退货时都需要提供。",
    receiptItems: "商品",
    receiptQty: "数量",
    receiptSubtotal: "商品小计",
    receiptTax: "销售税",
    receiptShipping: "运费",
    receiptShippingFree: "免运费",
    receiptShippingTbd: "待报价",
    receiptTotal: "合计",
    receiptShipTo: "收货信息",
    receiptShipMethod: "配送方式",
    receiptShipMethodFreight: "货运 / 人工报价",
    receiptContactEmail: "订单联系邮箱",
    receiptTrackingNote: "运单号暂未生成，订单发货时才会产生，我们会发送到 {email}。",
    receiptFurnitureShipNote: "您的订单包含古董家具，运费将另行报价，发货前会与您确认。上方合计暂不含这部分运费。",
    receiptQuestions: "咨询、取消订单或退货请发邮件至 {email}，并注明订单号。",
    policyLinkLabel: "配送与退货政策",
    policyTitle: "配送与退货政策",
    policyFooterLink: "配送与退货政策",
    trackOrderLink: "查询订单",
    shareBtn: "分享", shareCopy: "复制链接", shareCopied: "链接已复制！", shareEmail: "邮件", shareEmailBody: "我看到这个，觉得你可能会喜欢：",
    viewDetails: "查看详情", backToShop: "← 返回商店", productNotFound: "抱歉，找不到这件商品。", productDescriptionTitle: "商品介绍", productDimensionsLabel: "尺寸", pdShape: "甲型：", pdSize: "尺码：",
    stateZipWarningText: "邮编 {zip} 属于 {states}，但你选的是 {state}。请确认哪一个才是对的。",
    stateZipUse: "改用 {st}", stateZipKeep: "保持 {st}",
    stateZipBlockedAlert: "你选的州和邮编好像对不上。请改成正确的州，或者确认你填的就是对的，再继续。",
    policyCartNote: "定制与个性化商品发货后不接受退货（存在质量问题除外）。",
    policyCheckoutNote: "提交订单即表示您同意我们的",
    nailsPolicyNote: "接单后制作，发货后不接受退换（质量问题除外）。",
    policyLinkShort: "退货政策",
    policyNote_merch: "个性化商品发货后不接受退货（质量问题除外）。",
    policyNote_furniture: "每件独一无二，单独报价（含货运），请邮件咨询。发货后不接受退货（运输损坏或与描述不符除外）。",
    footerSub: "移动优先的高性能动态电商前台",
    sizeGuide: "尺寸指南",
    calcShippingBtn: "重新计算运费",
    calculatingShippingBtn: "计算中...",
    shippingLabel: "运费：",
    chooseShippingPrompt: "请选择一种快递方式：",
    shippingAutoHint: "地址填写完整后将自动显示运费。",
    manualShippingNote: "此订单包含古董家具，运费将在下单后由客服人工核算并与您确认。",
    shipPromiseTemplate: "📦 下单确认后 {h} 小时内发货（不含古董家具）。",
    shippingCalcError: "获取运费失败，请检查地址信息后重试。",
    shippingNotCalculatedYet: "请先填写完整地址以便计算运费，再完成支付。",
    fillAddressFirst: "请先填写详细地址、城市、州和邮编。",
    soldOutBtn: "已售罄",
    variantSoldOutAlert: "抱歉，这个选项目前缺货，或者已经达到现有库存上限。",
    orderFailedGeneric: "下单失败，请调整购买数量后重试。",
    cartStockInsufficientOne: "仅剩 1 件库存",
    cartStockInsufficientMany: "仅剩 {n} 件库存",
    cartStockOutOfStock: "已无库存",
    cartStockWarningBanner: "购物车内有商品数量超过现有库存，请先调整数量再结算。",
    checkingStockBtn: "正在核对库存...",
    nailsVideoCaption: "纯手工制作全过程",
    tryOnBtn: "虚拟试戴",
    tryonModalTitle: "虚拟试戴",
    tryonDisclaimer: "此效果为在标准手模上的模拟贴图预览，实际颜色、光泽与佩戴效果可能与真实产品略有差异。",
    tryonSwitchLabel: "试试其他款式：",
    tryonLoadError: "该款式的预览图片加载失败。",
    freeShippingAppliedMsg: "🎉 您的订单已达到包邮门槛，本单免美国境内运费！",
    tieredPricingFromLabel: "起"
  }
};

// ===================== 网站访问统计（来源 + 地理位置）=====================
// 每次打开首页只记一次，交给后端 /api/track-visit 存进 Supabase 的 site_visits 表，
// 供后台"网站访问统计"板块汇总展示。地理位置在后端通过 Vercel 自带的请求头直接拿到，
// 这里前台只需要负责判断"这个访客是从哪个渠道点进来的"。
//
// 判断逻辑分两层：
// 1. 先看浏览器 UA 里有没有 Instagram/FBAN/FBAV/TikTok 这些"App 内置浏览器"的特征字符串——
//    顾客从 IG/FB/TikTok App 里直接点链接打开时，用的是这些 App 自带的内置浏览器，
//    这种情况下 document.referrer 经常是空的，必须靠 UA 识别，单看 referrer 会漏判。
// 2. UA 没命中的话，再看 document.referrer 的域名：instagram.com/facebook.com/tiktok.com 归到
//    对应渠道；google/bing/duckduckgo 等搜索引擎归到"搜索"；referrer 为空归到"直接访问"
//    （比如直接输入网址、或者从浏览器收藏夹/书签打开）；其余有 referrer 但域名对不上以上几种的，
//    归到"其它网站引荐"，并记下具体域名，方便以后发现新的重要来源渠道。
function classifyTrafficSource() {
  const ua = navigator.userAgent || '';
  if (/Instagram/i.test(ua)) return { source: 'instagram', referralDomain: null };
  if (/FBAN|FBAV|FB_IAB/i.test(ua)) return { source: 'facebook', referralDomain: null };
  if (/TikTok|musical_ly/i.test(ua)) return { source: 'tiktok', referralDomain: null };

  const referrer = document.referrer || '';
  if (!referrer) return { source: 'direct', referralDomain: null };

  let host = '';
  try { host = new URL(referrer).hostname.toLowerCase(); } catch { host = ''; }

  if (!host) return { source: 'direct', referralDomain: null };
  if (host.includes('instagram.com')) return { source: 'instagram', referralDomain: null };
  if (host.includes('facebook.com') || host.includes('fb.com')) return { source: 'facebook', referralDomain: null };
  if (host.includes('tiktok.com')) return { source: 'tiktok', referralDomain: null };
  if (/google\.|bing\.com|duckduckgo\.com|yahoo\./.test(host)) return { source: 'search', referralDomain: null };
  // 同站内部跳转（比如从首页跳到自己的另一个页面）不算外部引荐，当作直接访问
  if (host === location.hostname) return { source: 'direct', referralDomain: null };
  return { source: 'referral', referralDomain: host };
}

// 匿名访客 ID：不是登录账号，只是存在浏览器本地 localStorage 里的一串随机字符，用来把
// "同一个人"多次访问/多次浏览串起来，不记录姓名、邮箱、IP 等能直接识别身份的信息。
// 跟后台语言设置一样用 localStorage 长期保存，所以同一台设备/同一个浏览器下次再来，
// 用的还是同一个 ID；换设备、换浏览器、清除过网站数据，则会被当成"新访客"。
function getOrCreateVisitorId() {
  try {
    let id = localStorage.getItem('ae_visitor_id');
    if (!id) {
      id = 'v_' + (window.crypto && crypto.randomUUID ? crypto.randomUUID() : (Date.now().toString(36) + Math.random().toString(36).slice(2)));
      localStorage.setItem('ae_visitor_id', id);
    }
    return id;
  } catch {
    // localStorage 不可用（比如浏览器隐私模式），退化成只在这次页面停留期间有效的临时 ID——
    // 没法跨多次访问串联，但不影响这一次访问本身的统计
    if (!window.__aeTempVisitorId) {
      window.__aeTempVisitorId = 'v_temp_' + Date.now().toString(36) + Math.random().toString(36).slice(2);
    }
    return window.__aeTempVisitorId;
  }
}

const currentVisitorId = getOrCreateVisitorId();

function trackSiteVisit() {
  try {
    const { source, referralDomain } = classifyTrafficSource();
    fetch('/api/track-visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true, // 页面可能在请求完成前就被关闭/跳转，keepalive 让请求仍能发出去
      body: JSON.stringify({
        path: location.pathname,
        referrer: document.referrer || '',
        source,
        referralDomain,
        visitorId: currentVisitorId
      })
    }).catch(() => {}); // 统计功能失败不应该影响正常顾客浏览购物，安静忽略即可
  } catch (err) {
    console.error('访问统计上报失败:', err);
  }
}

// ===================== 商品浏览兴趣追踪（商品卡片在屏幕上的累计停留时长）=====================
// 这个站是"一个长页面滚动浏览"的结构，没有单独的商品详情页，所以没法靠"打开了哪个页面"
// 判断对哪件商品感兴趣，而是用 IntersectionObserver 监测每张商品卡片是否滚动进了屏幕可视
// 区域（卡片至少 50% 可见才算"正在看"），从"进入可视区域"到"离开可视区域"之间的时间差
// 就是这次的停留时长。这是个相对参考值（比如挂着页面去睡觉也会被计入"停留时间"，见后端
// api/track-product-interest.js 里对单条停留时长的封顶处理），不是精确的"注视时长"，
// 但足够用来在后台比较"相对哪些商品更能留住人"。
//
// key 是商品 id，value 是 { category, ms: 这次还没上报的累计停留毫秒数,
// visibleSince: 当前这段"正在可视区域内"从什么时间戳(ms)开始算，不在可视区域内时为 null }
const productDwellState = {};
let productDwellObserver = null;

function ensureDwellObserver() {
  if (productDwellObserver) return productDwellObserver;
  productDwellObserver = new IntersectionObserver((entries) => {
    const now = Date.now();
    entries.forEach(entry => {
      const id = entry.target.dataset.dwellProductId;
      if (!id) return;
      const category = entry.target.dataset.dwellCategory || null;
      if (!productDwellState[id]) productDwellState[id] = { category, ms: 0, visibleSince: null };
      const state = productDwellState[id];
      state.category = category;
      if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
        if (state.visibleSince === null) state.visibleSince = now;
      } else if (state.visibleSince !== null) {
        state.ms += now - state.visibleSince;
        state.visibleSince = null;
      }
    });
  }, { threshold: [0, 0.5] });
  return productDwellObserver;
}

// 商品卡片的整个 DOM 每次筛选/切换语言/选规格都会被整体重新生成（见 renderSimpleCategory /
// renderNails 里的 container.innerHTML = ...），旧卡片节点会被直接丢弃，不会触发
// IntersectionObserver 的"离开可视区域"回调。所以在每次重新生成卡片 HTML 之前，先结算一次
// 当前所有"正在计时"的商品（计入已经攒下的可见时长，重置成"未在计时"状态），避免旧卡片
// 节点消失后计时器找不到归宿、一直停在很久以前的时间戳上，导致下次结算时把这段"假的停留
// 时间"也算进去。重新生成完 HTML 后，再用 observeAllProductCardsForDwell() 重新监测所有
// 卡片——如果某张卡片这时候确实还在屏幕可视区域内，IntersectionObserver 会在下一帧自动
// 发一次初始回调，重新把计时接上，中间断开的这一小段时间（通常几毫秒到几十毫秒）可以忽略。
function pauseAllDwellTimers() {
  const now = Date.now();
  Object.values(productDwellState).forEach(state => {
    if (state.visibleSince !== null) {
      state.ms += now - state.visibleSince;
      state.visibleSince = null;
    }
  });
}

function observeAllProductCardsForDwell() {
  const observer = ensureDwellObserver();
  document.querySelectorAll('[id^="product-card-"]').forEach(card => {
    const id = card.id.replace('product-card-', '');
    card.dataset.dwellProductId = id;
    card.dataset.dwellCategory = card.dataset.category || '';
    observer.observe(card);
  });
}

// 把目前累计的停留时长批量上报给后端，上报过的部分清零（没清零的话下次会重复计入）。
// useBeacon=true 用于"页面即将关闭/切到后台"这种场合——这时候再用普通 fetch 很可能来不及
// 发出请求就被浏览器中断了，必须用专门为这种场景设计的 navigator.sendBeacon。
function flushProductDwell(opts) {
  opts = opts || {};
  const now = Date.now();
  // 先把目前还"正在计时"（卡片仍在可视区域内）的部分也结算进来，不然这些还没"离开"的
  // 商品这次就不会被计入——但又不能真的停止计时（比如只是定时上报，用户还在继续看），
  // 所以这里按 opts.keepTimersRunning 决定结算完是重新从现在开始计时，还是彻底停止。
  Object.values(productDwellState).forEach(state => {
    if (state.visibleSince !== null) {
      state.ms += now - state.visibleSince;
      state.visibleSince = opts.keepTimersRunning ? now : null;
    }
  });

  const entries = Object.keys(productDwellState)
    .map(id => ({ productId: id, category: productDwellState[id].category, dwellMs: productDwellState[id].ms }))
    .filter(e => e.dwellMs > 0);

  if (entries.length === 0) return;

  try {
    const payload = JSON.stringify({ visitorId: currentVisitorId, entries });
    if (opts.useBeacon && navigator.sendBeacon) {
      navigator.sendBeacon('/api/track-product-interest', new Blob([payload], { type: 'application/json' }));
    } else {
      fetch('/api/track-product-interest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: payload
      }).catch(() => {});
    }
  } catch (err) {
    console.error('商品浏览兴趣上报失败:', err);
  }

  // 已经打包上报的这部分清零，避免下次重复计入；没达到门槛（dwellMs 为 0）的商品不受影响
  entries.forEach(e => { productDwellState[e.productId].ms = 0; });
}

function setupProductDwellTracking() {
  // 每 20 秒批量上报一次已经攒下的停留时长，不用等到关闭页面才一次性发——万一中途崩溃/
  // 断网/直接划掉 App，至少已经发出去的这部分数据不会丢。keepTimersRunning: true 表示
  // 对仍在可视区域里的商品，结算完当前这段后立刻重新开始计时，不会打断正在进行的浏览。
  setInterval(() => flushProductDwell({ useBeacon: false, keepTimersRunning: true }), 20000);

  // 切到后台标签页 / 锁屏 / 切到其它 App：先把当前已经攒下的停留时长用 sendBeacon 发出去
  // （这个时间点之后浏览器可能随时暂停这个页面的 JS 执行，必须用专门设计成"即使页面马上
  // 不活跃也能可靠发出"的 sendBeacon，普通 fetch 在这种场合经常来不及发完就被打断）。
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushProductDwell({ useBeacon: true, keepTimersRunning: false });
    } else {
      // 切回前台：IntersectionObserver 不会因为"标签页从后台切回前台"这件事本身重新触发
      // 回调（它只在页面布局/滚动位置真的发生变化时才触发），所以这里手动检查一遍哪些
      // 卡片这时候确实还在可视区域内，给它们重新接上计时。
      const now = Date.now();
      const vh = window.innerHeight || document.documentElement.clientHeight;
      document.querySelectorAll('[id^="product-card-"]').forEach(card => {
        const id = card.dataset.dwellProductId;
        if (!id || !productDwellState[id] || productDwellState[id].visibleSince !== null) return;
        const rect = card.getBoundingClientRect();
        const visibleHeight = Math.max(0, Math.min(rect.bottom, vh) - Math.max(rect.top, 0));
        const visibleRatio = rect.height > 0 ? visibleHeight / rect.height : 0;
        if (visibleRatio >= 0.5) productDwellState[id].visibleSince = now;
      });
    }
  });

  // 彻底关闭/跳转离开页面前的最后一次上报，同样必须用 sendBeacon
  window.addEventListener('pagehide', () => flushProductDwell({ useBeacon: true, keepTimersRunning: false }));
}

document.addEventListener('DOMContentLoaded', async () => {
  await loadSiteDynamicConfig();
  const cloudData = await fetchProductsIndependentJoin();
  if (cloudData) {
    window.productsData = cloudData;
  }
  initSelections();
  renderPage();
  restoreCart();
  setupZoomEvents();
  setupSpin360Events();
  setupNailsVideoLazyPlay();
  setupShippingAutoCalc();
  setupStateZipCheck();
  trackSiteVisit();
  setupProductDwellTracking();
  scrollToDeepLinkedProduct();
  initProductRouting();
  handleCheckoutReturn();
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeZoomModal();
      close360Modal();
      closeSizeModal();
      closeDimensionsModal();
    }
  });
});

// 独立并发查询 products、nail_options、product_images，全面组装尺寸与属性
async function fetchProductsIndependentJoin() {
  try {
    const [prodRes, optRes, imgRes, stockAvailRes, categoriesRes, subtypesRes, tierGroupsRes, tierTiersRes] = await Promise.all([
      supabaseClient.from("products").select("*").order("created_at", { ascending: false }),
      supabaseClient.from("nail_options").select("*"),
      supabaseClient.from("product_images").select("*"),
      // 只读"有没有货"的布尔视图，读不到具体库存数字（见 sql/add_nail_stock_public_view.sql）
      supabaseClient.from("nail_variant_availability").select("*"),
      // 分类列表和子类型标签：见 sql/add_categories_system.sql。旧数据库没跑过这份 SQL 时
      // 查询会失败，这里不阻断整个页面——categoriesData 为空数组时，下面 renderCategorySections()
      // 会什么都不画，只是亚克力/家具/以后新增的分类栏目不显示，穿戴甲那个写死的栏目不受影响。
      supabaseClient.from("categories").select("*").eq("is_active", true).order("display_order", { ascending: true }),
      supabaseClient.from("product_subtypes").select("*").order("display_order", { ascending: true }),
      // 阶梯定价分组：见 sql/add_tiered_pricing_groups.sql，旧数据库没跑过这份 SQL 时查询会失败，
      // 这里同样不阻断整个页面——没有分组数据，所有商品就都按原价/折扣价算
      supabaseClient.from("tiered_pricing_groups").select("*"),
      supabaseClient.from("tiered_pricing_tiers").select("*").order("min_qty", { ascending: true })
    ]);
    if (prodRes.error) throw prodRes.error;
    const products = prodRes.data || [];
    const nailOptions = optRes.data || [];
    const productImages = imgRes.data || [];
    // 视图可能还没建（旧数据库没跑过那份 SQL），查询失败时不阻断整个页面，只是不做缺货判断
    const stockAvailRows = (!stockAvailRes.error && stockAvailRes.data) ? stockAvailRes.data : [];
    window.categoriesData = (!categoriesRes.error && categoriesRes.data) ? categoriesRes.data : [];
    window.subtypesData = (!subtypesRes.error && subtypesRes.data) ? subtypesRes.data : [];
    const tierGroupRows = (!tierGroupsRes.error && tierGroupsRes.data) ? tierGroupsRes.data : [];
    const tierTierRows = (!tierTiersRes.error && tierTiersRes.data) ? tierTiersRes.data : [];
    // 阶梯定价分组速查表：groupId -> 排好序的价目表（见 sql/add_tiered_pricing_groups.sql）。
    // 购物车计算时按"商品所属的分组"查这里的价目表，不再是商品自己带一份价目表。
    window.tieredPricingGroups = {};
    tierGroupRows.forEach(g => {
      window.tieredPricingGroups[g.id] = {
        categoryId: g.category_id,
        tiers: tierTierRows.filter(t => t.group_id === g.id).map(t => ({ minQty: parseInt(t.min_qty, 10), unitPrice: parseFloat(t.unit_price) }))
      };
    });
    // 分类默认折扣：商品自己没设置折扣时的兜底值，按分类 id 建个速查表
    const categoryDefaultDiscount = {};
    window.categoriesData.forEach(c => { categoryDefaultDiscount[c.id] = c.default_discount_percent; });
    const nails = [];
    const merch = [];
    const furniture = [];
    // 通用的"按分类归好类的商品"——包含上面三个分类，也包含后台"分类管理"里新建的
    // 任何其它分类（比如首饰），renderCategorySections() 就是靠这个画出对应栏目的
    const byCategory = {};
    // 按商品 ID 能直接查到完整数据的速查表，购物车小计/阶梯定价计算用这个，
    // 不用每次都去 productsData[category] 里遍历数组查找
    window.productsById = {};

    products.forEach(item => {
      const nailOpt = nailOptions.find(o => o.product_id === item.id) || {};
      const parsedShapes = robustParseSpec(nailOpt.shapes);
      const parsedSizes = robustParseSpec(nailOpt.sizes);
      const parsedSizeChart = robustParseSizeChart(nailOpt.size_chart);

      // 把这个商品的库存可售状态拼成 { 甲型: { 尺寸: true/false } } 方便渲染时查
      const stockMap = {};
      stockAvailRows.filter(r => r.product_id === item.id).forEach(r => {
        if (!stockMap[r.shape]) stockMap[r.shape] = {};
        stockMap[r.shape][r.size] = !!r.in_stock;
      });

      const imgs = productImages
        .filter(img => img.product_id === item.id)
        .sort((a, b) => a.display_order - b.display_order)
        .map(img => img.image_url);

      const formattedItem = {
        id: item.id,
        categoryId: item.category_id,
        title: item.title_en || item.title || '',
        subtitle: item.subtitle_en || item.subtitle || '',
        // 商品描述（中英文，可为空）；只填了一种语言时另一种回退到它。商品详情页用，见 sql/add_product_descriptions.sql
        descriptionEn: item.description_en || item.description_zh || '',
        descriptionZh: item.description_zh || item.description_en || '',
        price: parseFloat(item.price || 0),
        tagKey: item.tag_key || 'New',
        tagClass: item.tag_class || 'bg-stone-900 text-white',
        spinImage: item.spin_image || '',
        images: imgs.length > 0 ? imgs : (item.spin_image ? [item.spin_image] : []),
        shapes: parsedShapes,
        sizes: parsedSizes,
        stockMap: stockMap,
        // 亚克力制品/古董家具用的总库存（穿戴甲走上面按甲型+尺寸的 stockMap，这个字段对穿戴甲没意义）
        stockQuantity: parseInt(item.stock_quantity || 0, 10),
        // 穿戴甲专属：商家自定义的指围尺码对照表（可能只填了部分尺码/部分手指，其余用行业标准兜底）
        sizeChart: parsedSizeChart,
        // 全品类通用的长宽高尺寸字段（后台维护的毫米 mm 数据）
        length: parseFloat(item.length || 0),
        width: parseFloat(item.width || 0),
        height: parseFloat(item.height || 0),
        // 虚拟试戴"框图方案"：后台用框图工具配置过的商品才会有这两个字段，
        // 没配置过的（null）前台会自动回退到整图贴纸的老方案，见 js/tryon.js
        tryonSourceImageUrl: item.tryon_source_image_url || '',
        tryonNailQuads: item.tryon_nail_quads || null,
        // 方案C：浏览器端AI抠图的结果（每根手指一张透明背景PNG），见 sql/add_tryon_cutouts_column.sql
        tryonNailCutouts: item.tryon_nail_cutouts || null,
        // 指甲形状蒙版：贴图时按这个形状裁掉方框四个角，见 sql/add_tryon_nail_shape.sql
        tryonNailShape: item.tryon_nail_shape || 'square',
        tryonNailShapeFlip: !!item.tryon_nail_shape_flip,
        // 子类型（分类内部的筛选标签，比如"首饰"分类下的耳环/项链），见 sql/add_categories_system.sql；
        // 穿戴甲/亚克力/家具这三个现有分类目前都不用这个字段，值会是 null
        subtypeId: item.subtype_id || null,
        // 折扣/阶梯定价：见 sql/add_discount_tiered_pricing_shipping.sql 和 sql/add_tiered_pricing_groups.sql
        // discountPercent：商品自己设置过折扣（哪怕是 0）就用商品自己的，否则用所属分类的默认折扣，
        // 两者都没设置就是 null（不打折）。如果这件商品加入了阶梯定价分组，折扣会被完全忽略——
        // 这里不提前清空 discountPercent，交给下面统一计价的 computeUnitPriceForQty() 处理，
        // 这样其它只是想单纯显示"折扣信息"的地方也能查到商品本来配置的折扣是多少。
        discountPercent: (item.discount_percent !== null && item.discount_percent !== undefined)
          ? parseFloat(item.discount_percent)
          : (categoryDefaultDiscount[item.category_id] !== null && categoryDefaultDiscount[item.category_id] !== undefined)
            ? parseFloat(categoryDefaultDiscount[item.category_id])
            : null,
        // 这件商品所属的阶梯定价分组（没有就是 null）。同一个分组里的商品，购物车里的数量
        // 会合并计算来决定用哪一档单价——不再是只看这一件商品自己买了几件。
        tieredPricingGroupId: item.tiered_pricing_group_id || null
      };

      if (item.category_id === 'nails') nails.push(formattedItem);
      if (item.category_id === 'merch') merch.push(formattedItem);
      if (item.category_id === 'furniture') furniture.push(formattedItem);
      if (!byCategory[item.category_id]) byCategory[item.category_id] = [];
      byCategory[item.category_id].push(formattedItem);
      window.productsById[item.id] = formattedItem;
    });

    console.log("【组装成功】全品类商品及尺寸加载完毕:", { nails, merch, furniture, byCategory });
    // 把 byCategory 里每个分类都展开成顶层字段（productsData.jewelry、productsData.merch...），
    // 这样 addSimpleToCart(category, id) 这些已有函数不用改一行代码，就能直接支持
    // 后台"分类管理"里新建的任何分类——它们读的就是 window.productsData[category]
    return Object.assign({ nails, merch, furniture }, byCategory);
  } catch (err) {
    console.error("加载数据库商品出错:", err);
    return null;
  }
}

// ============================================================
// 折扣 / 阶梯定价 的统一计价逻辑（见 sql/add_discount_tiered_pricing_shipping.sql）
// 全站只有这一处算"这件商品该卖多少钱"，购物车小计、购物车抽屉里每一行的显示、
// 结算页小计都调这几个函数，避免到处各写一套算法算出不一样的结果。
// ============================================================

// productItem：window.productsById[productId] 查出来的完整商品数据；
// qty：这个商品用来匹配阶梯定价档位的数量——如果这款商品属于某个"阶梯定价分组"
// (tieredPricingGroupId)，这个数量应该是"同一个分组里所有商品在购物车里加起来的总件数"
// （由 buildQtyByGroupMap 算出来），不再只是这一款商品自己买了几件；
// 如果商品不属于任何分组，这个数量就是这款商品自己的总件数，走的是普通折扣逻辑。
function computeUnitPriceForQty(productItem, qty) {
  if (!productItem) return 0;
  const basePrice = parseFloat(productItem.price) || 0;
  const groupId = productItem.tieredPricingGroupId;
  const group = groupId && window.tieredPricingGroups ? window.tieredPricingGroups[groupId] : null;
  const tiers = group ? group.tiers : [];
  if (tiers.length > 0) {
    // 阶梯定价优先于折扣、完全忽略折扣：找到"门槛数量 <= qty"里门槛最高的那一档
    let applicable = null;
    tiers.forEach(tier => {
      if (qty >= tier.minQty) applicable = tier;
    });
    // 买的数量还没达到最低那一档的门槛（比如最低档是买2件，但购物车里只有1件），
    // 这种情况按原价算，不套用任何一档
    return applicable ? applicable.unitPrice : basePrice;
  }
  const discountPercent = productItem.discountPercent;
  if (discountPercent !== null && discountPercent !== undefined && !isNaN(discountPercent)) {
    return basePrice * (1 - discountPercent / 100);
  }
  return basePrice;
}

// 按 productId 把购物车里所有行的数量加总——商品没有加入阶梯定价分组时，
// 折扣逻辑仍然是"看这款商品自己买了几件"（目前折扣本身不分档，这个总数暂时没用在计价上，
// 只是保留给 getCartItemUnitPrice 在找不到分组时做兜底）。
function buildQtyByProductMap(cartItems) {
  const map = {};
  cartItems.forEach(item => { map[item.productId] = (map[item.productId] || 0) + item.qty; });
  return map;
}

// 按"阶梯定价分组"把购物车里所有商品的数量加总——同一个分组里不管是哪几款商品、
// 各买了几件，统统加在一起去匹配这个分组的价目表。不属于任何分组的商品不会出现在这个表里。
function buildQtyByGroupMap(cartItems) {
  const map = {};
  cartItems.forEach(item => {
    const productItem = window.productsById ? window.productsById[item.productId] : null;
    const groupId = productItem ? productItem.tieredPricingGroupId : null;
    if (!groupId) return;
    map[groupId] = (map[groupId] || 0) + item.qty;
  });
  return map;
}

// 某一行购物车现在的实际单价（用于购物车抽屉/结算页逐行显示）。
// qtyByGroup/qtyByProduct 都是可选的预先算好的数量表，批量计算小计时传进来避免重复遍历购物车；
// 单独算一行时不传也可以，函数自己会按当前这一份购物车（cart）现算。
function getCartItemUnitPrice(item, qtyByGroup, qtyByProduct) {
  // 单价统一四舍五入到分——Stripe 收款是按"分"计的整数，服务器 (api/_lib/common.js) 用的是
  // 完全相同的取整公式，页面上看到的金额和最终扣款金额一分钱都不会差。
  return Math.round(getCartItemUnitPriceRaw(item, qtyByGroup, qtyByProduct) * 100) / 100;
}
function getCartItemUnitPriceRaw(item, qtyByGroup, qtyByProduct) {
  const productItem = window.productsById ? window.productsById[item.productId] : null;
  if (!productItem) return item.price; // 查不到商品数据（比如商品已被下架删除），退回购物车里存的原价
  const groupId = productItem.tieredPricingGroupId;
  if (groupId) {
    const groupMap = qtyByGroup || buildQtyByGroupMap(cart);
    const totalQtyForGroup = groupMap[groupId] || item.qty;
    return computeUnitPriceForQty(productItem, totalQtyForGroup);
  }
  const productMap = qtyByProduct || buildQtyByProductMap(cart);
  const totalQtyForProduct = productMap[item.productId] || item.qty;
  return computeUnitPriceForQty(productItem, totalQtyForProduct);
}

// 购物车/结算页小计：每一行按"这一行的实际单价 × 这一行自己的数量"累加。
// 分组数量和商品数量分别算一次、传给每一行用，避免每行都重新遍历一次购物车。
function computeCartSubtotal(cartItems) {
  const qtyByGroup = buildQtyByGroupMap(cartItems);
  const qtyByProduct = buildQtyByProductMap(cartItems);
  return Math.round(cartItems.reduce((sum, item) => sum + getCartItemUnitPrice(item, qtyByGroup, qtyByProduct) * item.qty, 0) * 100) / 100;
}

// 满额包邮用的"小件商品小计"：只把所属分类 counts_toward_free_shipping !== false 的
// 购物车行计入，家具这类大件默认不计入（见 sql 迁移里的 update ... where id = 'furniture'）
function computeFreeShippingEligibleSubtotal(cartItems) {
  const categoryEligible = {};
  (window.categoriesData || []).forEach(c => { categoryEligible[c.id] = c.counts_toward_free_shipping !== false; });
  // 每一行的单价必须按"整个购物车"的数量算（和购物车里显示的、服务器收的价格一致），
  // 再只把合格分类的行加起来——不能把合格商品单独拿出来重新套阶梯价。
  const qtyByGroup = buildQtyByGroupMap(cartItems);
  const qtyByProduct = buildQtyByProductMap(cartItems);
  const eligibleItems = cartItems.filter(item => categoryEligible[item.category] !== false);
  return Math.round(eligibleItems.reduce((sum, item) => sum + getCartItemUnitPrice(item, qtyByGroup, qtyByProduct) * item.qty, 0) * 100) / 100;
}

// nail_options.size_chart 是 jsonb 列，supabase-js 通常直接返回解析好的对象；
// 兼容极少数情况下它以字符串形式返回，做一次安全解析，解析失败或为空一律兜底为 {}。
function robustParseSizeChart(input) {
  if (!input) return {};
  if (typeof input === 'object') return input;
  if (typeof input === 'string') {
    try {
      const parsed = JSON.parse(input);
      if (parsed && typeof parsed === 'object') return parsed;
    } catch (e) {}
  }
  return {};
}

function robustParseSpec(input) {
  if (!input) return [];
  if (Array.isArray(input)) return input;
  if (typeof input === 'string') {
    try {
      const parsed = JSON.parse(input);
      if (Array.isArray(parsed)) return parsed;
    } catch(e){}
    if (input.includes(',')) return input.split(',').map(s=>s.trim());
    return [input];
  }
  return [];
}

// 站点全局文案/背景图：从 Supabase 的 site_settings 表读取（单行 id=1）
// 之前的版本读 localStorage，只在管理员自己的浏览器里生效，顾客端永远看不到——已修复为云端读取。
async function loadSiteDynamicConfig() {
  try {
    const { data: cfg, error } = await supabaseClient
      .from("site_settings")
      .select("*")
      .eq("id", 1)
      .single();

    if (error) throw error;
    if (!cfg) return;

    if (cfg.logo && document.getElementById("site-logo-text")) {
      document.getElementById("site-logo-text").innerText = cfg.logo;
    }
    if (cfg.banner && document.getElementById("site-banner-text")) {
      document.getElementById("site-banner-text").innerText = cfg.banner;
    }
    if (cfg.hero_title && document.getElementById("site-hero-title")) {
      document.getElementById("site-hero-title").innerText = cfg.hero_title;
    }
    if (cfg.hero_desc && document.getElementById("site-hero-desc")) {
      document.getElementById("site-hero-desc").innerText = cfg.hero_desc;
    }
    if (cfg.hero_bg) {
      const heroBanner = document.getElementById("site-hero-banner");
      if (heroBanner) {
        heroBanner.style.backgroundImage = `linear-gradient(rgba(0,0,0,0.4), rgba(0,0,0,0.4)), url('${cfg.hero_bg}')`;
        heroBanner.style.backgroundSize = 'cover';
        heroBanner.style.backgroundPosition = 'center';
      }
    }
    if (cfg.tax_rate !== null && cfg.tax_rate !== undefined) {
      siteTaxRate = parseFloat(cfg.tax_rate);
    }
    siteFreeShippingThreshold = (cfg.free_shipping_threshold !== null && cfg.free_shipping_threshold !== undefined)
      ? parseFloat(cfg.free_shipping_threshold)
      : null;
    shipPromiseHours = (cfg.ship_promise_hours !== null && cfg.ship_promise_hours !== undefined)
      ? parseInt(cfg.ship_promise_hours, 10)
      : null;
    // 虚拟试戴·手模型标定结果（见 sql/add_tryon_hand_zones_column.sql）：后台标定过就用
    // 标定过的精确坐标，没标定过就保持 js/tryon.js 里的默认兜底坐标，不影响正常使用。
    if (cfg.tryon_hand_zones && typeof tryonApplyHandZonesOverride === 'function') {
      tryonApplyHandZonesOverride(cfg.tryon_hand_zones);
    }
    if (cfg.nails_video_url) {
      nailsVideoUrl = cfg.nails_video_url;
      const wrap = document.getElementById('nails-video-wrap');
      if (wrap) wrap.classList.remove('hidden');
    }
    // Microsoft Clarity（免费的网站行为分析工具，自带会话录屏/热力图，这里只负责"有没有
    // 配置项目 ID、有的话就把官方跟踪代码动态插进页面"，不需要改代码就能在后台随时开关——
    // 后台"网站全局配置"里填了 ID 才会加载，留空则完全不加载，不会给没配置的人凭空加流量。
    if (cfg.clarity_project_id && !document.getElementById('ms-clarity-script')) {
      injectClarityScript(cfg.clarity_project_id);
    }
  } catch (err) {
    console.error("加载站点配置失败，使用页面默认文案:", err);
  }
}

// 官方 Microsoft Clarity 跟踪代码的标准写法（来自 clarity.microsoft.com 后台"安装代码"页面），
// 这里只是把项目 ID 换成动态读取的配置值，其它部分原样照抄，方便以后对照官方文档排查问题。
function injectClarityScript(projectId) {
  try {
    const script = document.createElement('script');
    script.id = 'ms-clarity-script';
    script.innerHTML = `
      (function(c,l,a,r,i,t,y){
        c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
        t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
        y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
      })(window, document, "clarity", "script", ${JSON.stringify(projectId)});
    `;
    document.head.appendChild(script);
  } catch (err) {
    console.error('Microsoft Clarity 脚本注入失败:', err);
  }
}

// 默认选中"第一个有货的甲型 + 这个甲型下第一个有货的尺寸"，而不是不管有没有货都选列表里的
// 第一项——否则第一项恰好售罄时，整张卡会显示 Sold Out，顾客得先点一下别的尺码才能加购。
// 只有所有甲型/尺寸全部售罄时才会退回到第一项（此时整卡显示 Sold Out 是对的）。
function pickDefaultSelection(item) {
  const shapes = Array.isArray(item.shapes) ? item.shapes : [];
  const sizes = Array.isArray(item.sizes) ? item.sizes : [];
  let shape = shapes.find(s => isShapeInStock(item, s));
  if (shape === undefined) shape = shapes[0] || '';
  let size = sizes.find(sz => isSizeInStock(item, shape, sz));
  if (size === undefined) size = sizes[0] || '';
  return { shape: shape, size: size };
}

function initSelections() {
  if (!window.productsData || !window.productsData.nails) return;
  window.productsData.nails.forEach(item => {
    activeSelections[item.id] = pickDefaultSelection(item);
  });
}

function toggleLanguage() {
  currentLang = currentLang === 'zh' ? 'en' : 'zh';
  localStorage.setItem('site_lang', currentLang);
  const langText = document.getElementById('lang-btn-text');
  if (langText) langText.innerText = currentLang === 'zh' ? '中文' : 'EN';
  renderPage();
  // 结算弹窗开着的时候切语言，renderPage 里那份 data-i18n 批量替换会把税率标签冲回默认的 "8%" 文案，
  // 这里再刷新一次让它显示回真实税率
  const checkoutModal = document.getElementById('modal-checkout');
  if (checkoutModal && !checkoutModal.classList.contains('hidden')) {
    updateCheckoutTotalsUI();
  }
}

function renderPage() {
  const langText = document.getElementById('lang-btn-text');
  if (langText) langText.innerText = currentLang === 'zh' ? '中文' : 'EN';
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.getAttribute('data-i18n');
    if (i18n[currentLang] && i18n[currentLang][key]) {
      el.innerText = i18n[currentLang][key];
    }
  });
  // 结算表单等输入框的 placeholder 文案（原来只有被删掉的那份重复脚本在处理这个）
  document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
    const key = el.getAttribute('data-i18n-placeholder');
    if (i18n[currentLang] && i18n[currentLang][key]) {
      el.placeholder = i18n[currentLang][key];
    }
  });
  renderNails();
  renderCategorySections();
  if (typeof renderProductDetail === 'function' && pdOpenId) renderProductDetail();
  updateCartUI();
  if (lastReceipt) renderOrderReceipt();
  syncStatePlaceholder();
  // 结算弹窗如果正好开着（比如顾客在结算页中途切换了语言），这条提示也要跟着换语言；
  // updateCartUI() 只会刷新购物车抽屉那一份，结算弹窗这份要单独再刷新一次
  renderShipPromiseNote('checkout-ship-promise-note');
}

// 当前每个分类栏目选中的子类型筛选（key 是 categoryId，value 是 subtypeId 或 'all'）
let activeSubtypeFilter = {};

// 按"分类管理"里维护的分类列表（除了穿戴甲——那个栏目因为有试戴/360°/视频徽章这些
// 专属功能，还是保持写死在 index.html 里，不走这套通用渲染），动态生成亚克力/家具/
// 以后新增的任何分类栏目，画进 index.html 里的 #dynamic-categories-root 容器。
function renderCategorySections() {
  const root = document.getElementById('dynamic-categories-root');
  if (!root || !window.categoriesData) return;

  const categories = window.categoriesData.filter(c => c.id !== 'nails');
  if (categories.length === 0) {
    root.innerHTML = '';
    return;
  }

  root.innerHTML = categories.map(cat => {
    const items = (window.productsData && window.productsData[cat.id]) || [];
    const subtypes = (window.subtypesData || []).filter(s => s.category_id === cat.id);
    const titleText = currentLang === 'zh' ? cat.name_zh : cat.name_en;
    const subtitleText = currentLang === 'zh' ? (cat.subtitle_zh || '') : (cat.subtitle_en || '');

    // 只有维护过子类型标签的分类才会显示"全部/头饰/耳环/..."这排筛选按钮
    let chipsHtml = '';
    if (subtypes.length > 0) {
      const currentFilter = activeSubtypeFilter[cat.id] || 'all';
      const allLang = currentLang === 'zh' ? '全部' : 'All';
      chipsHtml = `
        <div class="flex flex-wrap gap-1.5 mt-3">
          <button onclick="setSubtypeFilter('${cat.id}', 'all')" class="px-3 py-1 rounded-lg text-xs font-medium transition-all ${currentFilter === 'all' ? 'bg-stone-900 text-white shadow-sm' : 'bg-stone-100 text-stone-600 hover:bg-stone-200'}">${allLang}</button>
          ${subtypes.map(s => {
            const label = currentLang === 'zh' ? s.name_zh : s.name_en;
            const isActive = String(currentFilter) === String(s.id);
            return `<button onclick="setSubtypeFilter('${cat.id}', ${s.id})" class="px-3 py-1 rounded-lg text-xs font-medium transition-all ${isActive ? 'bg-stone-900 text-white shadow-sm' : 'bg-stone-100 text-stone-600 hover:bg-stone-200'}">${label}</button>`;
          }).join('')}
        </div>
      `;
    }

    return `
      <section>
        <div class="mb-6 border-b border-stone-200 pb-3">
          <div class="flex items-end justify-between">
            <div>
              <h2 class="text-xl font-bold text-stone-900 font-serif">${titleText}</h2>
              ${subtitleText ? `<p class="text-xs text-stone-400 mt-0.5">${subtitleText}</p>` : ''}
              ${(i18n[currentLang] && i18n[currentLang]['policyNote_' + cat.id]) ? `<p class="text-[11px] text-amber-800 mt-1">${i18n[currentLang]['policyNote_' + cat.id]} <a href="#" onclick="openPolicyModal(); return false;" class="underline font-semibold">${i18n[currentLang].policyLinkShort || i18n[currentLang].policyLinkLabel}</a></p>` : ''}
            </div>
          </div>
          ${chipsHtml}
        </div>
        <div id="category-grid-${cat.id}" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6"></div>
      </section>
    `;
  }).join('');

  categories.forEach(cat => renderSimpleCategory(cat));
}

function setSubtypeFilter(categoryId, subtypeIdOrAll) {
  activeSubtypeFilter[categoryId] = subtypeIdOrAll;
  renderCategorySections();
}

// 商品卡片上的价格展示：根据折扣/阶梯定价配置，决定显示原价、折扣价(划线+折扣价)，
// 还是阶梯定价的"起价 + 价目表"。跟购物车/结算页用的是同一份折扣/阶梯定价数据，
// 只是展示形式不同（卡片上还没确定购买数量，阶梯定价这里只能展示"买多少、单价多少"
// 的价目表，不能像购物车那样按"已经买了几件"精确算出当前单价）。
function buildPriceDisplayHtml(item) {
  const basePrice = parseFloat(item.price) || 0;
  const groupId = item.tieredPricingGroupId;
  const group = groupId && window.tieredPricingGroups ? window.tieredPricingGroups[groupId] : null;
  const tiers = group ? group.tiers : [];
  if (tiers.length > 0) {
    const fromLabel = (i18n[currentLang] && i18n[currentLang].tieredPricingFromLabel) ? i18n[currentLang].tieredPricingFromLabel : 'from';
    const lowestUnitPrice = Math.min(...tiers.map(t => t.unitPrice));
    const tierListText = tiers.map(t => `${t.minQty}+: $${t.unitPrice.toFixed(2)}`).join(' · ');
    return `
      <div>
        <div><span class="text-[10px] text-stone-400 uppercase tracking-wide">${fromLabel}</span> <span class="text-xl font-extrabold text-stone-900">$${lowestUnitPrice.toFixed(2)}</span></div>
        <p class="text-[10px] text-stone-400 mt-0.5">${tierListText}</p>
      </div>
    `;
  }
  const discountPercent = item.discountPercent;
  if (discountPercent !== null && discountPercent !== undefined && !isNaN(discountPercent) && discountPercent > 0) {
    const discountedPrice = basePrice * (1 - discountPercent / 100);
    return `
      <div class="flex items-center gap-2">
        <span class="text-xl font-extrabold text-red-600">$${discountedPrice.toFixed(2)}</span>
        <span class="text-xs line-through text-stone-400">$${basePrice.toFixed(2)}</span>
      </div>
    `;
  }
  return `<span class="text-xl font-extrabold text-stone-900">$${basePrice.toFixed(2)}</span>`;
}

// 通用的"固定数量库存"商品卡片渲染——亚克力/家具现在用这个，以后任何新分类
// （比如首饰）默认也是这个模式。accent 和 aspect 由分类自己的配置决定视觉风格，
// 保证不管加多少个新分类，整站看起来还是统一协调的（见 sql/add_categories_system.sql
// 里 categories.card_aspect_ratio / categories.accent 字段的说明）。
function renderSimpleCategory(cat) {
  const container = document.getElementById(`category-grid-${cat.id}`);
  if (!container || !window.productsData) return;

  const currentFilter = activeSubtypeFilter[cat.id] || 'all';
  const allItems = window.productsData[cat.id] || [];
  const items = currentFilter === 'all' ? allItems : allItems.filter(item => String(item.subtypeId) === String(currentFilter));

  const isAmber = cat.accent === 'amber';
  const tagDefaultClass = isAmber ? 'bg-amber-900 text-amber-100' : 'bg-stone-900 text-white';
  const btn360Class = isAmber ? 'bg-amber-800/90 hover:bg-amber-900' : 'bg-black/70 hover:bg-black/90';
  const aspectClass = cat.card_aspect_ratio || 'aspect-square';

  // 商品卡片整个 DOM 马上要被下面的 innerHTML 重新生成一遍，先把目前正在计时的停留时长
  // 结算掉（具体原因见 pauseAllDwellTimers() 定义处的注释），避免旧卡片节点消失后计时器
  // 找不到归宿、一直停在很久以前的时间戳上。
  pauseAllDwellTimers();

  if (items.length === 0) {
    container.innerHTML = `<div class="col-span-full text-center py-12 text-stone-400">${(i18n[currentLang] && i18n[currentLang].noItemsInFilter) ? i18n[currentLang].noItemsInFilter : 'No items yet.'}</div>`;
    return;
  }

  container.innerHTML = items.map(item => {
    const mainImg = (item.images && item.images.length > 0) ? item.images[0] : (item.spinImage || 'https://via.placeholder.com/400');
    const hasDimensions = (item.length > 0 || item.width > 0 || item.height > 0);
    return `
      <div id="product-card-${item.id}" data-category="${cat.id}" class="bg-white rounded-2xl shadow-sm hover:shadow-md transition-all duration-300 overflow-hidden border border-stone-100 flex flex-col justify-between h-full">
        <div>
          <div class="relative bg-white ${aspectClass} overflow-hidden group cursor-pointer ae-imgbox" onclick="openZoomModal('${mainImg}')">
            <img src="${mainImg}" class="w-full h-full object-contain transition-transform duration-500 group-hover:scale-105 ae-img">
            <span class="absolute top-3 left-3 ${item.tagClass || tagDefaultClass} text-xs font-semibold px-3 py-1 rounded-full shadow-sm">
              ${item.tagKey || 'New'}
            </span>
            <button onclick="event.stopPropagation(); open360Modal('${item.id}')" class="absolute bottom-3 right-3 ${btn360Class} backdrop-blur-md text-white text-xs px-2.5 py-1.5 rounded-lg font-medium flex items-center gap-1 transition-colors shadow-sm">
              <i class="fa-solid fa-rotate"></i> 360°
            </button>
          </div>
          <div class="p-5 space-y-3">
            <div class="flex items-start justify-between gap-2">
              <div>
                <h3 class="text-base font-bold text-stone-900 line-clamp-1"><a href="/product/${encodeURIComponent(item.id)}" onclick="return openProductLink(event, '${item.id}')" style="color:inherit;text-decoration:none">${item.title}</a></h3>
                <p class="text-xs text-stone-500 line-clamp-1 mt-0.5">${item.subtitle || ''}</p>
                <a href="/product/${encodeURIComponent(item.id)}" onclick="return openProductLink(event, '${item.id}')" class="ae-pd-more">${(i18n[currentLang] && i18n[currentLang].viewDetails) || 'View details'} ›</a>
              </div>
              ${hasDimensions ? `
                <button onclick="openDimensionsModal('${item.id}', '${cat.id}')" class="text-xs text-amber-800 hover:text-amber-900 underline flex-shrink-0 font-medium">Size Guide</button>
              ` : ''}
            </div>
          </div>
        </div>
        <div class="p-5 pt-0 flex items-center justify-between mt-auto border-t border-stone-50 pt-3">
          ${buildPriceDisplayHtml(item)}
          ${item.stockQuantity > 0 ? (!isOnlineCheckoutAllowed(cat.id) ? `
          <a href="${buildInquiryHref(item).replace(/"/g, '&quot;')}" class="bg-stone-900 hover:bg-stone-800 active:scale-95 text-white text-xs font-bold px-5 py-2.5 rounded-xl transition-all shadow-sm ae-btn44 ae-add-full" style="display:inline-flex;align-items:center;justify-content:center;text-decoration:none">
            ${(i18n[currentLang] && i18n[currentLang].inquireBtn) ? i18n[currentLang].inquireBtn : 'Inquire for Quote'}
          </a>` : `
          <button onclick="addSimpleToCart('${cat.id}', '${item.id}')" class="bg-stone-900 hover:bg-stone-800 active:scale-95 text-white text-xs font-bold px-5 py-2.5 rounded-xl transition-all shadow-sm ae-btn44 ae-add-full">
            + Add
          </button>`) : `
          <button disabled class="bg-stone-200 text-stone-400 cursor-not-allowed text-xs font-bold px-5 py-2.5 rounded-xl ae-btn44 ae-add-full">
            ${(i18n[currentLang] && i18n[currentLang].soldOutBtn) ? i18n[currentLang].soldOutBtn : 'Sold Out'}
          </button>`}
        </div>
      </div>
    `;
  }).join('');
  observeAllProductCardsForDwell();
}

function renderNails() {
  const container = document.getElementById('nails-grid');
  if (!container || !window.productsData) return;
  // 原因同 renderSimpleCategory() 里一样：卡片 DOM 马上要被整体重新生成了，先结算停留时长
  pauseAllDwellTimers();
  container.innerHTML = window.productsData.nails.map(item => {
    // 当前选中的组合如果因为库存变化（别人刚买走、刷新数据后）已经没货，自动换成第一个有货的组合
    {
      const sel0 = activeSelections[item.id];
      if (!sel0 || !isShapeInStock(item, sel0.shape) || !isSizeInStock(item, sel0.shape, sel0.size)) {
        activeSelections[item.id] = pickDefaultSelection(item);
      }
    }
    const currentShape = activeSelections[item.id]?.shape || '';
    const currentSize = activeSelections[item.id]?.size || '';
    const shapes = Array.isArray(item.shapes) ? item.shapes : [];
    const sizes = Array.isArray(item.sizes) ? item.sizes : [];
    const anySoldOutOption = shapes.some(s => !isShapeInStock(item, s)) || sizes.some(sz => !isSizeInStock(item, currentShape, sz));
    const mainImg = (item.images && item.images.length > 0) ? item.images[0] : (item.spinImage || 'https://via.placeholder.com/400');
    return `
      <div id="product-card-${item.id}" data-category="nails" class="bg-white rounded-2xl shadow-sm hover:shadow-md transition-all duration-300 overflow-hidden border border-stone-100 flex flex-col justify-between h-full">
        <div>
          <div class="relative bg-white aspect-square overflow-hidden group cursor-pointer ae-imgbox" onclick="openZoomModal('${mainImg}')">
            <img id="main-img-${item.id}" src="${mainImg}" class="w-full h-full object-contain transition-transform duration-500 group-hover:scale-105 ae-img">
            <span class="absolute top-3 left-3 ${item.tagClass || 'bg-stone-900 text-white'} text-xs font-semibold px-3 py-1 rounded-full shadow-sm">
              ${item.tagKey || 'New'}
            </span>
            <button onclick="event.stopPropagation(); open360Modal('${item.id}')" class="absolute bottom-3 right-3 bg-black/70 hover:bg-black/90 backdrop-blur-md text-white text-xs px-2.5 py-1.5 rounded-lg font-medium flex items-center gap-1 transition-colors shadow-sm">
              <i class="fa-solid fa-rotate"></i> 360°
            </button>
            <!-- "Try On" 虚拟试戴按钮已暂时从前台下线：这个功能在手机上弹窗会超出屏幕且关不掉，
                 属于还没做好的半成品，先藏起来避免影响顾客下单体验。后台"虚拟试戴·手模型指甲位置
                 标定"那个标定工具还在，数据也都留着，等把手机端的弹窗尺寸问题修好之后随时可以
                 把这个按钮加回来，不用重新标定。 -->
          </div>
          <div class="flex gap-2 p-3 bg-stone-50/50 border-b border-stone-100 overflow-x-auto ae-thumbs">
            ${(item.images && item.images.length > 0 ? item.images : [mainImg]).map(img => `
              <button onclick="switchImage('${item.id}', '${img}')" class="w-12 h-12 rounded-lg border-2 border-transparent hover:border-amber-600 overflow-hidden transition-all flex-shrink-0 focus:border-amber-600">
                <img src="${img}" class="w-full h-full object-cover">
              </button>
            `).join('')}
          </div>
          <div class="p-5 space-y-4">
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <h3 class="text-base font-bold text-stone-900 line-clamp-1"><a href="/product/${encodeURIComponent(item.id)}" onclick="return openProductLink(event, '${item.id}')" style="color:inherit;text-decoration:none">${item.title}</a></h3>
                <p class="text-xs text-stone-500 mt-0.5 line-clamp-1">${item.subtitle || ''}</p>
                <a href="/product/${encodeURIComponent(item.id)}" onclick="return openProductLink(event, '${item.id}')" class="ae-pd-more">${(i18n[currentLang] && i18n[currentLang].viewDetails) || 'View details'} ›</a>
              </div>
              <!-- 手机上价格放到标题右边，一进卡片就能看到价格；下面的价格行在手机上隐藏，只留一个整行宽的 + Add -->
              <div class="ae-price-top flex-shrink-0" style="text-align:right">${buildPriceDisplayHtml(item)}</div>
            </div>
            ${shapes.length > 0 ? `
              <div class="space-y-1.5">
                <span class="text-xs font-semibold text-stone-400 uppercase tracking-wider block">Shape:</span>
                <div class="ae-chips">
                  ${shapes.map(s => {
                    const inStock = isShapeInStock(item, s);
                    const isCurrent = currentShape === s;
                    const cls = isCurrent
                      ? 'bg-stone-900 text-white shadow-sm'
                      : (inStock ? 'bg-stone-100 text-stone-600 hover:bg-stone-200' : 'bg-stone-50 text-stone-300 line-through cursor-not-allowed');
                    return `
                    <button ${inStock ? `onclick="selectOption('${item.id}', 'shape', '${s}')"` : 'disabled'} ${inStock ? '' : 'title="Sold out"'} class="ae-chip rounded-lg text-xs font-medium transition-all ${cls}">
                      ${s}
                    </button>
                  `;}).join('')}
                </div>
              </div>
            ` : ''}
            ${sizes.length > 0 ? `
              <div class="space-y-1.5">
                <div class="flex items-center justify-between">
                  <span class="text-xs font-semibold text-stone-400 uppercase tracking-wider">Size:</span>
                  <button onclick="openSizeModal('${item.id}')" class="text-xs text-amber-800 underline hover:text-amber-900 ae-tap">Size Guide</button>
                </div>
                <div class="ae-chips">
                  ${sizes.map(sz => {
                    const inStock = isSizeInStock(item, currentShape, sz);
                    const isCurrent = currentSize === sz;
                    const cls = isCurrent
                      ? 'bg-stone-900 text-white shadow-sm'
                      : (inStock ? 'bg-stone-100 text-stone-600 hover:bg-stone-200' : 'bg-stone-50 text-stone-300 line-through cursor-not-allowed');
                    return `
                    <button ${inStock ? `onclick="selectOption('${item.id}', 'size', '${sz}')"` : 'disabled'} ${inStock ? '' : 'title="Sold out"'} class="ae-chip rounded-lg text-xs font-medium transition-all ${cls}">
                      ${sz}
                    </button>
                  `;}).join('')}
                </div>
                ${anySoldOutOption ? `<p class="text-[11px] text-stone-400">${(i18n[currentLang] && i18n[currentLang].soldOutLegend) || 'Crossed-out options are sold out.'}</p>` : ''}
              </div>
            ` : ''}
          </div>
        </div>
        <div class="p-5 pt-0 flex items-center justify-between mt-auto border-t border-stone-50 pt-3">
          <div class="ae-price-foot">${buildPriceDisplayHtml(item)}</div>
          ${(isShapeInStock(item, currentShape) && isSizeInStock(item, currentShape, currentSize)) ? `
          <button onclick="addNailToCart('${item.id}')" class="bg-stone-900 hover:bg-stone-800 active:scale-95 text-white text-xs font-bold px-5 py-2.5 rounded-xl transition-all shadow-sm ae-btn44">
            + Add
          </button>` : `
          <button disabled class="bg-stone-200 text-stone-400 cursor-not-allowed text-xs font-bold px-5 py-2.5 rounded-xl ae-btn44">
            ${(i18n[currentLang] && i18n[currentLang].soldOutBtn) ? i18n[currentLang].soldOutBtn : 'Sold Out'}
          </button>`}
        </div>
      </div>
    `;
  }).join('');
  observeAllProductCardsForDwell();
}

// 原来这里是 renderMerch() / renderFurniture() 两个几乎一模一样的函数，各自写死
// 对应 '#merch-grid' / '#furniture-grid'。现在亚克力和家具都和以后新增的分类一样，
// 统一交给上面的 renderCategorySections() / renderSimpleCategory() 动态生成和渲染，
// 这两个函数已经不再被调用，删掉以免跟新逻辑并存造成混淆。

// --- 通用商品尺寸/规格指南弹窗控制与 毫米(mm) / 英寸(in) 实时双向换算 ---
function openDimensionsModal(id, category) {
  const item = window.productsData[category]?.find(i => i.id === id);
  if (!item) return;
  currentDimensionProductId = id;

  document.getElementById('dim-modal-title').innerText = item.title;

  // 默认以毫米 mm 展示
  updateDimensionsModalContent('mm');

  // 重置单位按钮样式
  document.getElementById('dim-btn-mm').className = "px-3 py-1 rounded-md bg-stone-900 text-white text-xs font-semibold transition-all";
  document.getElementById('dim-btn-in').className = "px-3 py-1 rounded-md text-stone-600 hover:text-stone-900 text-xs font-semibold transition-all";

  document.getElementById('modal-dimensions')?.classList.remove('hidden');
}

function closeDimensionsModal() {
  document.getElementById('modal-dimensions')?.classList.add('hidden');
  currentDimensionProductId = null;
}

function switchDimensionsUnit(unit) {
  const btnMm = document.getElementById('dim-btn-mm');
  const btnIn = document.getElementById('dim-btn-in');
  if (unit === 'in') {
    btnIn.className = "px-3 py-1 rounded-md bg-stone-900 text-white text-xs font-semibold transition-all";
    btnMm.className = "px-3 py-1 rounded-md text-stone-600 hover:text-stone-900 text-xs font-semibold transition-all";
  } else {
    btnMm.className = "px-3 py-1 rounded-md bg-stone-900 text-white text-xs font-semibold transition-all";
    btnIn.className = "px-3 py-1 rounded-md text-stone-600 hover:text-stone-900 text-xs font-semibold transition-all";
  }
  updateDimensionsModalContent(unit);
}

function updateDimensionsModalContent(unit) {
  if (!currentDimensionProductId) return;
  let item = window.productsData.merch?.find(i => i.id === currentDimensionProductId) ||
             window.productsData.furniture?.find(i => i.id === currentDimensionProductId);
  if (!item) return;

  const l = item.length || 0;
  const w = item.width || 0;
  const h = item.height || 0;

  const container = document.getElementById('dim-modal-values');
  if (!container) return;

  if (unit === 'in') {
    // 毫米转英寸：除以 25.4，保留 2 位小数
    container.innerHTML = `
      <div class="flex justify-between py-2 border-b border-stone-100"><span class="text-stone-500">Length</span><span class="font-bold text-stone-800">${(l / 25.4).toFixed(2)} in</span></div>
      <div class="flex justify-between py-2 border-b border-stone-100"><span class="text-stone-500">Width</span><span class="font-bold text-stone-800">${(w / 25.4).toFixed(2)} in</span></div>
      <div class="flex justify-between py-2"><span class="text-stone-500">Height</span><span class="font-bold text-stone-800">${(h / 25.4).toFixed(2)} in</span></div>
    `;
  } else {
    // 毫米原值展示
    container.innerHTML = `
      <div class="flex justify-between py-2 border-b border-stone-100"><span class="text-stone-500">Length</span><span class="font-bold text-stone-800">${l} mm</span></div>
      <div class="flex justify-between py-2 border-b border-stone-100"><span class="text-stone-500">Width</span><span class="font-bold text-stone-800">${w} mm</span></div>
      <div class="flex justify-between py-2"><span class="text-stone-500">Height</span><span class="font-bold text-stone-800">${h} mm</span></div>
    `;
  }
}

// 商品完全没有 nail_variant_stock 记录时视为"库存未配置"，沿用老行为不阻拦购买
function nailStockConfigured(item) {
  return !!item.stockMap && Object.keys(item.stockMap).length > 0;
}
// 某个甲型下是否还有至少一个尺寸有货
function isShapeInStock(item, shape) {
  if (!nailStockConfigured(item)) return true;
  const sizesForShape = item.stockMap[shape] || {};
  const sizes = Array.isArray(item.sizes) ? item.sizes : [];
  if (sizes.length === 0) return Object.values(sizesForShape).some(v => v);
  return sizes.some(sz => !!sizesForShape[sz]);
}
// 某个甲型 + 尺寸的组合是否有货
function isSizeInStock(item, shape, size) {
  if (!nailStockConfigured(item)) return true;
  if (!shape) return true;
  const sizesForShape = item.stockMap[shape] || {};
  return !!sizesForShape[size];
}

function selectOption(id, type, value) {
  if (!activeSelections[id]) activeSelections[id] = {};
  activeSelections[id][type] = value;
  if (type === 'shape') {
    const item = window.productsData.nails.find(n => n.id === id);
    if (item) {
      const sizes = Array.isArray(item.sizes) ? item.sizes : [];
      const currentSize = activeSelections[id].size;
      // 切换甲型后，如果原来选的尺寸在新甲型下缺货，自动换成这个甲型下第一个有货的尺寸
      if (!isSizeInStock(item, value, currentSize)) {
        const firstAvailable = sizes.find(sz => isSizeInStock(item, value, sz));
        if (firstAvailable) activeSelections[id].size = firstAvailable;
      }
    }
  }
  renderNails();
}

function switchImage(id, src) {
  const img = document.getElementById(`main-img-${id}`);
  if (img) img.src = src;
}

// 向后端 check_cart_stock 这个 RPC 核对一遍购物车里每一项现在是否还有足够库存
// （古董家具数量本来就是1，不参与这个检查；穿戴甲/亚克力制品都会查）。
// 用"请求序号"丢弃过时结果的写法跟运费询价那边是同一个套路：购物车在请求还没返回时
// 又被改了（比如连续点了好几次加减号），只采纳最后一次请求的结果。
async function refreshCartStockStatus() {
  if (cart.length === 0) {
    cartStockStatus = {};
    updateCartUI();
    return;
  }
  const mySeq = ++cartStockCheckSeq;
  const snapshot = cart.slice(); // 这次查询对应的购物车快照，用下标对齐结果，不靠重新拼 key
  const items = snapshot.map(item => ({
    product_id: item.productId,
    qty: item.qty,
    variant_shape: item.shape || null,
    variant_size: item.size || null
  }));
  try {
    const { data, error } = await supabaseClient.rpc('check_cart_stock', { p_items: items });
    if (mySeq !== cartStockCheckSeq) return; // 购物车在请求过程中又变了，这次结果已经过时，丢弃
    if (error) throw error;
    const statusMap = {};
    (data || []).forEach((row, idx) => {
      const cartItem = snapshot[idx];
      if (cartItem) statusMap[cartItem.cartItemId] = { qtyAvailable: row.qty_available, sufficient: row.sufficient };
    });
    cartStockStatus = statusMap;
  } catch (err) {
    console.error('购物车库存核对失败:', err);
    // 查询本身失败就不拦着顾客——这只是提前提醒，真正兜底的原子检查在下单那一步还在
  }
  updateCartUI();
}

// 购物车数量用 +/- 按钮连续点击时，库存核对加个小防抖，不用每点一下就请求一次
let cartStockCheckTimer = null;
function scheduleCartStockCheck() {
  if (cartStockCheckTimer) clearTimeout(cartStockCheckTimer);
  cartStockCheckTimer = setTimeout(refreshCartStockStatus, 400);
}

function addNailToCart(id) {
  const item = window.productsData.nails.find(n => n.id === id);
  if (!item) return;
  const sel = activeSelections[id] || {};
  // 兜底检查：就算按钮意外被点到（比如页面没来得及重新渲染），这里再挡一次已售罄的规格
  if (!isShapeInStock(item, sel.shape) || !isSizeInStock(item, sel.shape, sel.size)) {
    alert((i18n[currentLang] && i18n[currentLang].variantSoldOutAlert) ? i18n[currentLang].variantSoldOutAlert : 'Sorry, this shape/size is currently sold out.');
    renderNails();
    return;
  }
  const cartItemId = `${id}-${sel.shape || ''}-${sel.size || ''}`;
  const existing = cart.find(c => c.cartItemId === cartItemId);
  if (existing) {
    existing.qty += 1;
  } else {
    cart.push({
      cartItemId,
      productId: id,
      category: 'nails',
      title: item.title,
      price: parseFloat(item.price),
      image: (item.images && item.images.length > 0) ? item.images[0] : item.spinImage,
      shape: sel.shape,
      size: sel.size,
      qty: 1
    });
  }
  updateCartUI();
  openCartDrawer();
  refreshCartStockStatus();
}

function addSimpleToCart(category, id) {
  const item = window.productsData[category].find(i => i.id === id);
  if (!item) return;
  if (!isOnlineCheckoutAllowed(category)) { window.location.href = buildInquiryHref(item); return; }
  const existing = cart.find(c => c.cartItemId === id);
  const nextQty = (existing ? existing.qty : 0) + 1;
  if (nextQty > (item.stockQuantity || 0)) {
    alert((i18n[currentLang] && i18n[currentLang].variantSoldOutAlert) ? i18n[currentLang].variantSoldOutAlert : 'Sorry, this item is currently sold out or you have reached the available stock.');
    renderPage();
    return;
  }
  if (existing) {
    existing.qty += 1;
  } else {
    cart.push({
      cartItemId: id,
      productId: id,
      category: category,
      title: item.title,
      price: parseFloat(item.price),
      image: (item.images && item.images.length > 0) ? item.images[0] : item.spinImage,
      qty: 1
    });
  }
  updateCartUI();
  openCartDrawer();
  refreshCartStockStatus();
}

// 承诺发货时间提示："下单确认后 N 小时内发货"，N 是后台"网站全局配置"里填的
// ship_promise_hours（留空/0 就完全不显示）。古董家具走人工核算运费/货代对接，不是
// 标准发货流程，所以购物车里只要含有任意一件古董家具（不管是不是还有别的商品混在一起），
// 这条提示就不显示，避免对家具订单做出不适用的时间承诺（家具相关的运费说明走的是
// 已有的 manualShippingNote，两者不会同时出现在同一个购物车状态里）。
//
// elementIds：同一份渲染逻辑同时供购物车抽屉和结算弹窗两个位置的 <p> 标签复用，
// 调用方传各自的元素 id 进来即可。
function renderShipPromiseNote(elementId) {
  const el = document.getElementById(elementId);
  if (!el) return;
  const hasFurniture = cart.some(item => item.category === 'furniture');
  if (!shipPromiseHours || hasFurniture) {
    el.classList.add('hidden');
    return;
  }
  const template = (i18n[currentLang] && i18n[currentLang].shipPromiseTemplate) || '📦 Ships within {h} hours of order confirmation (excludes antique furniture).';
  el.innerText = template.replace('{h}', shipPromiseHours);
  el.classList.remove('hidden');
}

function updateCartUI() {
  persistCart();
  const badge = document.getElementById('cart-badge');
  const container = document.getElementById('cart-items');
  const totalEl = document.getElementById('cart-total');
  const totalCount = cart.reduce((sum, item) => sum + item.qty, 0);
  const subtotal = computeCartSubtotal(cart);
  if (badge) {
    badge.innerText = totalCount;
    badge.style.display = totalCount > 0 ? 'flex' : 'none';
  }
  if (totalEl) totalEl.innerText = `$${subtotal.toFixed(2)}`;
  renderShipPromiseNote('cart-ship-promise-note');

  // 任意一项库存核对结果为"不够"，就不让顾客进到结算页，先在购物车里把它解决掉
  const anyInsufficient = cart.some(item => {
    const status = cartStockStatus[item.cartItemId];
    return status && status.sufficient === false;
  });
  const checkoutBtn = document.getElementById('proceed-checkout-btn');
  const warningBanner = document.getElementById('cart-stock-warning-banner');
  const cartIsEmpty = cart.length === 0;
  if (checkoutBtn) {
    const blocked = anyInsufficient || cartIsEmpty;
    checkoutBtn.disabled = blocked;
    checkoutBtn.classList.toggle('opacity-50', blocked);
    checkoutBtn.classList.toggle('cursor-not-allowed', blocked);
  }
  // 空购物车：底部的小计/结账按钮整块隐藏，只留"购物袋是空的"和一个继续购物按钮
  const cartFooter = document.getElementById('cart-footer');
  if (cartFooter) cartFooter.classList.toggle('hidden', cartIsEmpty);
  // 离免邮门槛还差多少（只统计参与免邮的商品，家具不计入，跟结算时的判断是同一个口径）
  const freeShipEl = document.getElementById('cart-free-ship-note');
  if (freeShipEl) {
    const th = siteFreeShippingThreshold;
    const eligible = computeFreeShippingEligibleSubtotal(cart);
    if (th !== null && th !== undefined && th > 0 && eligible > 0) {
      const L0 = i18n[currentLang] || i18n.en;
      const reached = eligible >= th;
      const pct = Math.min(100, Math.round(eligible / th * 100));
      const msg = reached ? L0.cartFreeShipReached : (L0.cartFreeShipRemaining || '').replace('${amt}', '$' + (th - eligible).toFixed(2));
      freeShipEl.innerHTML = `<p class="text-[11px] ${reached ? 'text-emerald-700' : 'text-stone-600'}">${msg}</p>`
        + `<div style="height:6px;background:#e7e5e4;border-radius:3px;margin-top:6px"><div style="width:${pct}%;height:6px;background:${reached ? '#047857' : '#92400e'};border-radius:3px"></div></div>`;
      freeShipEl.classList.remove('hidden');
    } else {
      freeShipEl.classList.add('hidden');
    }
  }
  if (warningBanner) {
    warningBanner.classList.toggle('hidden', !anyInsufficient);
    warningBanner.textContent = i18n[currentLang] ? i18n[currentLang].cartStockWarningBanner : 'Some items in your bag exceed available stock. Please adjust the quantity before checkout.';
  }

  if (!container) return;
  if (cart.length === 0) {
    container.innerHTML = `
      <div class="text-center py-16 text-stone-400 space-y-3">
        <i class="fa-solid fa-bag-shopping text-4xl"></i>
        <p class="text-sm font-medium" data-i18n="cartEmpty">${i18n[currentLang] ? i18n[currentLang].cartEmpty : 'Your cart is empty.'}</p>
        <button onclick="closeCartDrawer()" class="ae-btn44 bg-stone-900 text-white text-xs font-bold px-5 rounded-xl">${(i18n[currentLang] && i18n[currentLang].continueShoppingBtn) || 'Continue Shopping'}</button>
      </div>
    `;
    return;
  }
  const qtyByGroup = buildQtyByGroupMap(cart);
  const qtyByProduct = buildQtyByProductMap(cart);
  container.innerHTML = cart.map(item => {
    const status = cartStockStatus[item.cartItemId];
    let stockWarningHtml = '';
    if (status && status.sufficient === false) {
      const avail = status.qtyAvailable;
      const lang = i18n[currentLang] || i18n.en;
      let text;
      if (!avail || avail <= 0) {
        text = lang.cartStockOutOfStock;
      } else if (avail === 1) {
        text = lang.cartStockInsufficientOne;
      } else {
        text = (lang.cartStockInsufficientMany || 'Only {n} left in stock').replace('{n}', avail);
      }
      stockWarningHtml = `<p class="text-[11px] text-red-600 font-semibold mt-1"><i class="fa-solid fa-triangle-exclamation"></i> ${text}</p>`;
    }
    // 这一行现在的实际单价（已经套用折扣/阶梯定价）。跟购物车里存的原价不一样时，
    // 原价划线显示，实际单价用深色加粗突出，方便顾客看出"为什么比标价便宜"。
    const unitPrice = getCartItemUnitPrice(item, qtyByGroup, qtyByProduct);
    const hasPriceAdjustment = Math.abs(unitPrice - item.price) > 0.004;
    const priceHtml = hasPriceAdjustment
      ? `<p class="text-xs mt-1"><span class="line-through text-stone-400 mr-1.5">$${item.price.toFixed(2)}</span><span class="font-extrabold text-amber-700">$${unitPrice.toFixed(2)}</span></p>`
      : `<p class="text-xs font-extrabold text-amber-700 mt-1">$${unitPrice.toFixed(2)}</p>`;
    const L = i18n[currentLang] || i18n.en;
    return `
    <div class="bg-stone-50 p-3.5 rounded-xl border ${status && status.sufficient === false ? 'border-red-300' : 'border-stone-100'}">
      <div class="flex items-start gap-3">
        <img src="${item.image}" class="w-16 h-16 object-cover rounded-lg bg-white shadow-sm flex-shrink-0">
        <div class="flex-1 min-w-0">
          <h4 class="text-xs font-bold text-stone-900">${item.title}</h4>
          ${item.shape ? `<p class="text-[11px] text-stone-500 mt-0.5">${item.shape} /${item.size}</p>` : ''}
          ${priceHtml}
          ${stockWarningHtml}
        </div>
      </div>
      <div class="flex items-center justify-between mt-2">
        <button onclick="removeCartItem('${item.cartItemId}')" class="text-xs text-stone-500 underline ae-tap">
          <i class="fa-solid fa-trash-can" style="margin-right:4px"></i>${L.removeItem || 'Remove'}
        </button>
        <div class="flex items-center bg-white rounded-lg border border-stone-200">
          <button onclick="changeQty('${item.cartItemId}', -1)" class="ae-qty-btn text-stone-600 font-bold" aria-label="-">\u2212</button>
          <input type="number" min="1" step="1" value="${item.qty}"
            onchange="setQty('${item.cartItemId}', this.value)"
            class="ae-qty-input font-bold text-center text-stone-800 border-0 focus:ring-0 focus:outline-none bg-transparent [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none">
          <button onclick="changeQty('${item.cartItemId}', 1)" class="ae-qty-btn text-stone-600 font-bold" aria-label="+">+</button>
        </div>
      </div>
    </div>
  `;
  }).join('');
}

// 亚克力制品/古董家具能查到确切总库存，用来当数量上限；穿戴甲按甲型+尺寸只公开"有没有货"的布尔值，
// 查不到具体数字，这里就不做硬性数量上限（下单时后台触发器仍然会把库存扣到 0 为止，不会扣成负数）
function getMaxQtyForCartItem(item) {
  if (!item.category || item.category === 'nails') return Infinity;
  const productItem = window.productsData[item.category]?.find(p => p.id === item.productId);
  return productItem ? (productItem.stockQuantity || 0) : Infinity;
}

// 直接从购物车移除一件商品（不用把数量一路点减到 0）
function removeCartItem(cartItemId) {
  cart = cart.filter(c => c.cartItemId !== cartItemId);
  updateCartUI();
  scheduleCartStockCheck();
}

function changeQty(cartItemId, delta) {
  const item = cart.find(c => c.cartItemId === cartItemId);
  if (!item) return;
  const maxQty = getMaxQtyForCartItem(item);
  const nextQty = item.qty + delta;
  if (delta > 0 && nextQty > maxQty) {
    alert((i18n[currentLang] && i18n[currentLang].variantSoldOutAlert) ? i18n[currentLang].variantSoldOutAlert : 'Sorry, you have reached the available stock.');
    return;
  }
  item.qty = nextQty;
  if (item.qty <= 0) {
    cart = cart.filter(c => c.cartItemId !== cartItemId);
  }
  updateCartUI();
  scheduleCartStockCheck();
}

// 购物车数量输入框手动填数字：清理非法输入、按库存封顶，填 0 或空则直接从购物车移除
function setQty(cartItemId, rawValue) {
  const item = cart.find(c => c.cartItemId === cartItemId);
  if (!item) return;
  let val = parseInt(rawValue, 10);
  if (isNaN(val) || val < 1) {
    cart = cart.filter(c => c.cartItemId !== cartItemId);
    updateCartUI();
    return;
  }
  const maxQty = getMaxQtyForCartItem(item);
  if (val > maxQty) {
    alert((i18n[currentLang] && i18n[currentLang].variantSoldOutAlert) ? i18n[currentLang].variantSoldOutAlert : 'Sorry, you have reached the available stock.');
    val = maxQty;
  }
  item.qty = val;
  updateCartUI();
  scheduleCartStockCheck();
}

function openCartDrawer() {
  const drawer = document.getElementById('cart-drawer');
  const overlay = document.getElementById('cart-overlay');
  const panel = document.getElementById('cart-panel');
  if (!drawer) return;
  drawer.classList.remove('pointer-events-none');
  overlay.classList.remove('opacity-0');
  panel.classList.remove('translate-x-full');
  // 每次打开购物车都顺手核对一遍库存——顾客可能隔了一段时间才回来看购物车，
  // 这段时间里别的顾客可能已经把某个规格买完了
  refreshCartStockStatus();
}

function closeCartDrawer() {
  const drawer = document.getElementById('cart-drawer');
  const overlay = document.getElementById('cart-overlay');
  const panel = document.getElementById('cart-panel');
  if (!drawer) return;
  overlay.classList.add('opacity-0');
  panel.classList.add('translate-x-full');
  setTimeout(() => {
    drawer.classList.add('pointer-events-none');
  }, 300);
}

function toggleCartDrawer() {
  const panel = document.getElementById('cart-panel');
  if (panel && panel.classList.contains('translate-x-full')) {
    openCartDrawer();
  } else {
    closeCartDrawer();
  }
}

// --- Zoom Modal ---
function openZoomModal(imgSrc) {
  const img = document.getElementById('modal-img-zoom');
  if (img) img.src = imgSrc;
  zoomScale = 1;
  zoomTranslateX = 0;
  zoomTranslateY = 0;
  updateZoomTransform();
  document.getElementById('modal-zoom')?.classList.remove('hidden');
}

function closeZoomModal() {
  document.getElementById('modal-zoom')?.classList.add('hidden');
}

function updateZoomTransform() {
  const img = document.getElementById('modal-img-zoom');
  if (img) {
    img.style.transform = `translate(${zoomTranslateX}px, ${zoomTranslateY}px) scale(${zoomScale})`;
  }
}

function setupZoomEvents() {
  const container = document.getElementById('zoom-container');
  if (!container) return;
  container.addEventListener('wheel', (e) => {
    e.preventDefault();
    const zoomFactor = 0.15;
    if (e.deltaY < 0) {
      zoomScale = Math.min(zoomScale + zoomFactor, 4);
    } else {
      zoomScale = Math.max(zoomScale - zoomFactor, 1);
      if (zoomScale === 1) {
        zoomTranslateX = 0;
        zoomTranslateY = 0;
      }
    }
    updateZoomTransform();
  });
  container.addEventListener('mousedown', (e) => {
    if (zoomScale > 1) {
      isZoomDragging = true;
      zoomStartX = e.clientX - zoomTranslateX;
      zoomStartY = e.clientY - zoomTranslateY;
      container.style.cursor = 'grabbing';
    }
  });
  window.addEventListener('mousemove', (e) => {
    if (isZoomDragging) {
      zoomTranslateX = e.clientX - zoomStartX;
      zoomTranslateY = e.clientY - zoomStartY;
      updateZoomTransform();
    }
  });
  window.addEventListener('mouseup', () => {
    isZoomDragging = false;
    if (container) container.style.cursor = zoomScale > 1 ? 'grab' : 'default';
  });
  container.addEventListener('dblclick', () => {
    zoomScale = 1;
    zoomTranslateX = 0;
    zoomTranslateY = 0;
    updateZoomTransform();
  });
}

// --- 360° Modal ---
function open360Modal(id) {
  let item = window.productsData.nails.find(n => n.id === id) ||
             window.productsData.merch.find(m => m.id === id) ||
             window.productsData.furniture.find(f => f.id === id);
  const img = document.getElementById('modal-img-360');
  if (img && item) {
    img.src = item.spinImage || (item.images ? item.images[0] : '');
  }
  currentRotationY = 0;
  apply360Rotation();
  document.getElementById('modal-360')?.classList.remove('hidden');
}

function close360Modal() {
  document.getElementById('modal-360')?.classList.add('hidden');
}

function apply360Rotation() {
  const img = document.getElementById('modal-img-360');
  if (img) {
    img.style.transform = `perspective(1000px) rotateY(${currentRotationY}deg)`;
  }
}

// 穿戴甲手工制作视频：滚动到可视区域才真正开始下载/播放（节省流量），
// 滚出可视区域就暂停（不清空 src，浏览器通常有缓存，再滚回来不用重新下载）
function setupNailsVideoLazyPlay() {
  const wrap = document.getElementById('nails-video-wrap');
  const video = document.getElementById('nails-video');
  if (!wrap || !video || !nailsVideoUrl) return;

  if (!('IntersectionObserver' in window)) {
    // 极少数老浏览器没有这个 API 时，退化成直接加载播放，不做懒加载优化
    video.src = nailsVideoUrl;
    video.autoplay = true;
    video.play().catch(() => {});
    return;
  }

  const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        if (!video.src) {
          video.src = nailsVideoUrl;
          video.load();
        }
        video.play().catch(() => { /* 部分浏览器策略问题导致自动播放失败时，静默忽略，不影响页面其它功能 */ });
      } else {
        video.pause();
      }
    });
  }, { threshold: 0.25 });

  observer.observe(wrap);
}

// 点一下分区标题旁边的小圆形徽章，弹出居中大窗口完整播放手工制作视频
// （跟页面已有的 360°旋转图/放大图模态是同一套交互：点遮罩或右上角 X 关闭）
function openNailsVideoModal() {
  if (!nailsVideoUrl) return;
  const modal = document.getElementById('modal-nails-video');
  const video = document.getElementById('nails-video-modal');
  if (!modal || !video) return;
  if (!video.src) {
    video.src = nailsVideoUrl;
    video.load();
  }
  modal.classList.remove('hidden');
  video.play().catch(() => {});
}

function closeNailsVideoModal() {
  const modal = document.getElementById('modal-nails-video');
  const video = document.getElementById('nails-video-modal');
  if (modal) modal.classList.add('hidden');
  if (video) video.pause();
}

// 支持形如 你的网址/?product=nail-20-28 的深链接（Meta 商品目录里每个商品的 link 字段用的就是这种）：
// 打开页面后自动滚动到对应的商品卡片，并短暂高亮一下，方便从 IG/FB 广告点进来的顾客一眼找到那件商品

// ============================================================
// 商品详情页：网址 /product/<商品ID>
// - 从商品卡片点进去是"不刷新页面"的客户端视图（history.pushState）；
// - 直接打开/分享出去的 /product/<ID> 链接，由服务端 api/product-page.js 先把标题、描述、
//   主图、价格等 meta/OG/JSON-LD 写进页面再返回，这个脚本加载完后接着把详情视图显示出来。
// 价格、库存、甲型/尺寸、加购物车全部复用前面已有的函数，不另写一套规则。
// ============================================================
const DEFAULT_PAGE_TITLE = 'Huahua Art - Handcrafted Press-Ons & Chinese Furniture';
let pdOpenId = null;      // 当前打开的详情页商品 ID；null 表示没开
let pdImageIndex = 0;
let pdPushed = false;     // 这次打开是不是通过 pushState 进来的（决定"返回"用 history.back 还是直接回首页）

function pdIdFromPath() {
  const m = /^\/product\/([^/]+)\/?$/.exec(window.location.pathname);
  if (!m) return null;
  try { return decodeURIComponent(m[1]); } catch (e) { return null; }
}

function pdFindItem(id) {
  return (window.productsById && window.productsById[id]) || null;
}

function pdText(key, fallback) {
  return (i18n[currentLang] && i18n[currentLang][key]) || fallback;
}

// 卡片上的链接：普通点击走客户端视图；Ctrl/⌘/Shift/中键点击保持浏览器默认（新标签打开服务端渲染的页面）
function openProductLink(e, id) {
  if (e && (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button === 1)) return true;
  if (e) e.preventDefault();
  openProductDetail(id, { push: true });
  return false;
}

function openProductDetail(id, opts) {
  opts = opts || {};
  const view = document.getElementById('product-detail-view');
  if (!view) return;
  const wasOpen = !!pdOpenId;
  pdOpenId = id;
  pdImageIndex = 0;
  pdShareMenuOpen = false;
  if (opts.push && !wasOpen) {
    history.pushState({ pd: id }, '', '/product/' + encodeURIComponent(id));
    pdPushed = true;
  } else if (opts.push && wasOpen) {
    history.replaceState({ pd: id }, '', '/product/' + encodeURIComponent(id));
  }
  window.scrollTo(0, 0);
  pdPositionView();
  view.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  renderProductDetail();
  view.scrollTop = 0;
}

// 详情视图盖在页面内容上，但把顶部 Header 留在外面（购物车、语言切换还能用）
function pdPositionView() {
  const view = document.getElementById('product-detail-view');
  const header = document.querySelector('header.ae-header') || document.querySelector('header');
  if (!view) return;
  const top = header ? Math.max(0, Math.round(header.getBoundingClientRect().bottom)) : 0;
  view.style.top = top + 'px';
}

function hideProductDetailView() {
  pdOpenId = null;
  const view = document.getElementById('product-detail-view');
  if (view) { view.classList.add('hidden'); view.innerHTML = ''; }
  document.body.style.overflow = '';
  document.title = DEFAULT_PAGE_TITLE;
}

function closeProductDetail() {
  if (!pdOpenId) return;
  if (pdPushed && history.state && history.state.pd) {
    pdPushed = false;
    history.back(); // popstate 里会真正关闭
    return;
  }
  // 直接从分享链接进来的：没有"上一页"可回，换成首页网址
  history.replaceState(null, '', '/');
  hideProductDetailView();
}

function initProductRouting() {
  window.addEventListener('popstate', () => {
    const id = pdIdFromPath();
    if (id) { openProductDetail(id, { push: false }); }
    else if (pdOpenId) { pdPushed = false; hideProductDetailView(); }
  });
  window.addEventListener('resize', () => { if (pdOpenId) pdPositionView(); });
  const id = pdIdFromPath();
  if (id) openProductDetail(id, { push: false });
}


// ---- 分享（详情页）----
// 手机/平板：调用系统自带的分享面板（微信、WhatsApp、iMessage、Instagram 私信等都在里面）；
// 电脑：展开一个小菜单——复制链接、Pinterest、Facebook、X、邮件。
// 分享的是规范网址 /product/<ID>，带 ?utm_source=share 方便以后在统计里看出有多少访问来自分享。
let pdShareMenuOpen = false;

function pdShareUrl(id) {
  return `${window.location.origin}/product/${encodeURIComponent(id)}?utm_source=share`;
}

function pdShareInfo() {
  const item = pdFindItem(pdOpenId);
  if (!item) return null;
  const imgs = (item.images && item.images.length > 0) ? item.images : (item.spinImage ? [item.spinImage] : []);
  return { item, url: pdShareUrl(item.id), title: `${item.title} | Huahua Art`, image: imgs[0] || '' };
}

async function pdShare() {
  const info = pdShareInfo();
  if (!info) return;
  const isTouch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  if (isTouch && navigator.share) {
    try {
      await navigator.share({ title: info.title, text: info.item.title, url: info.url });
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return; // 顾客自己关掉了分享面板
      // 其它原因失败（浏览器不支持等）：退回到菜单
    }
  }
  pdShareMenuOpen = !pdShareMenuOpen;
  const menu = document.getElementById('pd-share-menu');
  if (menu) menu.classList.toggle('hidden', !pdShareMenuOpen);
}

async function pdShareCopy() {
  const info = pdShareInfo();
  if (!info) return;
  let ok = false;
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(info.url); ok = true; }
  } catch (e) { ok = false; }
  if (!ok) {
    try {
      const ta = document.createElement('textarea');
      ta.value = info.url; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, ta.value.length);
      ok = document.execCommand('copy'); document.body.removeChild(ta);
    } catch (e) { ok = false; }
  }
  const btn = document.getElementById('pd-share-copy');
  if (btn) {
    const orig = pdText('shareCopy', 'Copy link');
    btn.textContent = ok ? pdText('shareCopied', 'Link copied!') : info.url;
    setTimeout(() => { const b = document.getElementById('pd-share-copy'); if (b) b.textContent = orig; }, ok ? 2000 : 6000);
  }
}

function pdShareTo(target) {
  const info = pdShareInfo();
  if (!info) return;
  const u = encodeURIComponent(info.url), t = encodeURIComponent(info.title);
  let href = '';
  if (target === 'pinterest') href = `https://www.pinterest.com/pin/create/button/?url=${u}&description=${t}${info.image ? '&media=' + encodeURIComponent(info.image) : ''}`;
  else if (target === 'facebook') href = `https://www.facebook.com/sharer/sharer.php?u=${u}`;
  else if (target === 'x') href = `https://twitter.com/intent/tweet?url=${u}&text=${encodeURIComponent(info.item.title)}`;
  else if (target === 'email') { window.location.href = `mailto:?subject=${t}&body=${encodeURIComponent(pdText('shareEmailBody', 'Thought you might like this:') + '\n\n' + info.item.title + '\n' + info.url)}`; return; }
  if (href) window.open(href, '_blank', 'noopener,noreferrer');
}

function pdSetImage(i) {
  const item = pdFindItem(pdOpenId);
  if (!item) return;
  const imgs = (item.images && item.images.length > 0) ? item.images : (item.spinImage ? [item.spinImage] : []);
  if (!imgs[i]) return;
  pdImageIndex = i;
  const main = document.getElementById('pd-main-img');
  if (main) main.src = imgs[i];
  document.querySelectorAll('#product-detail-view .ae-pd-thumb').forEach((b, idx) => b.classList.toggle('active', idx === i));
}

function pdZoomCurrent() {
  const item = pdFindItem(pdOpenId);
  if (!item) return;
  const imgs = (item.images && item.images.length > 0) ? item.images : [item.spinImage];
  if (imgs[pdImageIndex]) openZoomModal(imgs[pdImageIndex]);
}

function pdSelectOption(id, type, value) {
  selectOption(id, type, value); // 会重画卡片；详情页也跟着重画
  renderProductDetail();
}

function pdAddToCart() {
  const item = pdFindItem(pdOpenId);
  if (!item) return;
  if (item.categoryId === 'nails') addNailToCart(item.id); else addSimpleToCart(item.categoryId, item.id);
  renderProductDetail();
}

// 描述是纯文本：先转义，再按空行分段、单个换行变 <br>
function pdDescriptionHtml(text) {
  const t = String(text || '').trim();
  if (!t) return '';
  return t.split(/\n\s*\n/).map(par => `<p>${escapeHtml(par.trim()).replace(/\n/g, '<br>')}</p>`).join('');
}

function renderProductDetail() {
  const view = document.getElementById('product-detail-view');
  if (!view || !pdOpenId) return;
  const item = pdFindItem(pdOpenId);
  if (!item) {
    // 数据还没加载完，或者商品不存在
    view.innerHTML = `<div class="ae-pd"><button type="button" class="ae-pd-back" onclick="closeProductDetail()">${pdText('backToShop', '← Back to shop')}</button><p style="padding:48px 0;text-align:center;color:#78716c">${pdText('productNotFound', "Sorry, we couldn't find that product.")}</p></div>`;
    return;
  }
  const cat = item.categoryId;
  const isNails = cat === 'nails';
  const imgs = (item.images && item.images.length > 0) ? item.images : (item.spinImage ? [item.spinImage] : []);
  if (pdImageIndex >= imgs.length) pdImageIndex = 0;
  const mainImg = imgs[pdImageIndex] || 'https://via.placeholder.com/600';

  document.title = `${item.title} | Huahua Art`;

  const desc = currentLang === 'zh' ? item.descriptionZh : item.descriptionEn;

  // 甲型 / 尺码选择：跟商品卡片一样的规则（缺货划线、切换甲型后自动换到有货的尺码）
  let optionsHtml = '';
  let canBuy = false;
  if (isNails) {
    const sel = activeSelections[item.id] || (activeSelections[item.id] = pickDefaultSelection(item));
    const shapes = Array.isArray(item.shapes) ? item.shapes : [];
    const sizes = Array.isArray(item.sizes) ? item.sizes : [];
    const chip = (type, v, inStock, isCurrent) => {
      const cls = isCurrent ? 'bg-stone-900 text-white shadow-sm' : (inStock ? 'bg-stone-100 text-stone-600 hover:bg-stone-200' : 'bg-stone-50 text-stone-300 line-through cursor-not-allowed');
      return `<button type="button" ${inStock ? `onclick="pdSelectOption('${item.id}', '${type}', '${escapeHtml(v)}')"` : 'disabled'} class="ae-chip rounded-lg text-xs font-medium transition-all ${cls}">${escapeHtml(v)}</button>`;
    };
    if (shapes.length > 0) {
      optionsHtml += `<div class="ae-pd-opt"><span class="ae-pd-opt-label">${pdText('pdShape', 'Shape:')}</span><div class="ae-chips">${shapes.map(sh => chip('shape', sh, isShapeInStock(item, sh), sel.shape === sh)).join('')}</div></div>`;
    }
    if (sizes.length > 0) {
      optionsHtml += `<div class="ae-pd-opt"><div style="display:flex;justify-content:space-between;align-items:center"><span class="ae-pd-opt-label">${pdText('pdSize', 'Size:')}</span><button type="button" onclick="openSizeModal('${item.id}')" class="text-xs text-amber-800 underline hover:text-amber-900 ae-tap">Size Guide</button></div><div class="ae-chips">${sizes.map(sz => chip('size', sz, isSizeInStock(item, sel.shape, sz), sel.size === sz)).join('')}</div></div>`;
    }
    canBuy = isShapeInStock(item, sel.shape) && isSizeInStock(item, sel.shape, sel.size);
  } else {
    canBuy = (item.stockQuantity || 0) > 0;
  }

  // 主按钮：加购物车 / 咨询报价 / 已售罄
  let actionHtml;
  if (!canBuy) {
    actionHtml = `<button type="button" disabled class="ae-pd-cta ae-pd-cta-off">${pdText('soldOutBtn', 'Sold Out')}</button>`;
  } else if (!isNails && !isOnlineCheckoutAllowed(cat)) {
    actionHtml = `<a href="${escapeHtml(buildInquiryHref(item))}" class="ae-pd-cta" style="text-decoration:none">${pdText('inquireBtn', 'Inquire for Quote')}</a>`;
  } else {
    actionHtml = `<button type="button" onclick="pdAddToCart()" class="ae-pd-cta">+ Add to cart</button>`;
  }

  // 尺寸（非穿戴甲）：长宽高 mm
  let dimsHtml = '';
  if (!isNails && (item.length > 0 || item.width > 0 || item.height > 0)) {
    dimsHtml = `<div class="ae-pd-section"><h2>${pdText('productDimensionsLabel', 'Dimensions')}</h2><p>${item.length} × ${item.width} × ${item.height} mm <button type="button" onclick="openDimensionsModal('${item.id}', '${cat}')" class="text-xs text-amber-800 underline ae-tap" style="margin-left:8px">Size Guide</button></p></div>`;
  }

  const policyNote = isNails ? `<p class="ae-pd-note">${pdText('nailsPolicyNote', '')} <a href="#" onclick="openPolicyModal(); return false;" class="underline font-semibold">${pdText('policyLinkShort', 'Return policy')}</a></p>`
    : `<p class="ae-pd-note"><a href="#" onclick="openPolicyModal(); return false;" class="underline font-semibold">${pdText('policyLinkLabel', 'Shipping & Returns Policy')}</a></p>`;

  const thumbsHtml = imgs.length > 1 ? `<div class="ae-pd-thumbs">${imgs.map((u, i) => `<button type="button" class="ae-pd-thumb ${i === pdImageIndex ? 'active' : ''}" onclick="pdSetImage(${i})"><img src="${escapeHtml(u)}" alt=""></button>`).join('')}</div>` : '';

  view.innerHTML = `
    <div class="ae-pd">
      <button type="button" class="ae-pd-back" onclick="closeProductDetail()">${pdText('backToShop', '← Back to shop')}</button>
      <div class="ae-pd-grid">
        <div class="ae-pd-media">
          <div class="ae-pd-main" onclick="pdZoomCurrent()">
            <img id="pd-main-img" src="${escapeHtml(mainImg)}" alt="${escapeHtml(item.title)}">
            <span class="ae-pd-tag ${item.tagClass || 'bg-stone-900 text-white'}">${escapeHtml(item.tagKey || 'New')}</span>
            <button type="button" class="ae-pd-360" onclick="event.stopPropagation(); open360Modal('${item.id}')"><i class="fa-solid fa-rotate"></i> 360°</button>
          </div>
          ${thumbsHtml}
        </div>
        <div class="ae-pd-info">
          <h1>${escapeHtml(item.title)}</h1>
          ${item.subtitle ? `<p class="ae-pd-sub">${escapeHtml(item.subtitle)}</p>` : ''}
          <div class="ae-pd-price">${buildPriceDisplayHtml(item)}</div>
          ${optionsHtml}
          <div class="ae-pd-actions">${actionHtml}</div>
          <div class="ae-pd-share">
            <button type="button" class="ae-pd-share-btn" onclick="pdShare()" aria-haspopup="true"><i class="fa-solid fa-arrow-up-from-bracket"></i> ${pdText('shareBtn', 'Share')}</button>
            <div id="pd-share-menu" class="${pdShareMenuOpen ? '' : 'hidden'}">
              <button type="button" id="pd-share-copy" onclick="pdShareCopy()">${pdText('shareCopy', 'Copy link')}</button>
              <button type="button" onclick="pdShareTo('pinterest')">Pinterest</button>
              <button type="button" onclick="pdShareTo('facebook')">Facebook</button>
              <button type="button" onclick="pdShareTo('x')">X</button>
              <button type="button" onclick="pdShareTo('email')">${pdText('shareEmail', 'Email')}</button>
            </div>
          </div>
          ${policyNote}
          ${desc ? `<div class="ae-pd-section"><h2>${pdText('productDescriptionTitle', 'About this piece')}</h2><div class="ae-pd-desc">${pdDescriptionHtml(desc)}</div></div>` : ''}
          ${dimsHtml}
        </div>
      </div>
    </div>`;
}

function scrollToDeepLinkedProduct() {
  const params = new URLSearchParams(window.location.search);
  const targetId = params.get('product');
  if (!targetId) return;
  // 商品是异步加载渲染的，这里等一小段时间再找，避免卡片还没渲染出来就扑空
  setTimeout(() => {
    const el = document.getElementById(`product-card-${targetId}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('ring-4', 'ring-amber-500');
    setTimeout(() => el.classList.remove('ring-4', 'ring-amber-500'), 2500);
  }, 400);
}

function setupSpin360Events() {
  const container = document.getElementById('spin-360-container');
  if (!container) return;
  container.addEventListener('mousedown', (e) => {
    isSpinning = true;
    spinStartX = e.clientX;
    container.style.cursor = 'grabbing';
  });
  window.addEventListener('mousemove', (e) => {
    if (!isSpinning) return;
    const deltaX = e.clientX - spinStartX;
    currentRotationY += deltaX * 0.8;
    spinStartX = e.clientX;
    apply360Rotation();
  });
  window.addEventListener('mouseup', () => {
    isSpinning = false;
    if (container) container.style.cursor = 'grab';
  });
  // 手机端之前只绑定了 mouse 系列事件，手指触屏没有鼠标，拖不动图——这里补上对应的
  // touch 事件，让手机上也能用手指左右滑动来转动 360° 预览图。
  // touchmove 里 preventDefault() 是为了在拖动旋转图片的同时，不要连带把整个页面往下滚动。
  container.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    isSpinning = true;
    spinStartX = e.touches[0].clientX;
  }, { passive: true });
  container.addEventListener('touchmove', (e) => {
    if (!isSpinning || e.touches.length !== 1) return;
    e.preventDefault();
    const deltaX = e.touches[0].clientX - spinStartX;
    currentRotationY += deltaX * 0.8;
    spinStartX = e.touches[0].clientX;
    apply360Rotation();
  }, { passive: false });
  container.addEventListener('touchend', () => {
    isSpinning = false;
  });
}

async function openCheckoutModal() {
  if (cart.length === 0) {
    alert(i18n[currentLang] ? i18n[currentLang].cartEmpty : 'Your cart is empty.');
    return;
  }

  // 保险：购物袋里万一还有不支持在线付款的商品（比如老版本留下的），先移除并提示
  const inquiryItems = cart.filter(item => !isOnlineCheckoutAllowed(item.category));
  if (inquiryItems.length > 0) {
    cart = cart.filter(item => isOnlineCheckoutAllowed(item.category));
    updateCartUI();
    showSiteNotice((i18n[currentLang] || i18n.en).cartInquiryRemoved, 'warn');
    if (cart.length === 0) return;
  }

  // 最后再核对一遍库存：购物车里打开的时候可能够货，但从打开购物车到点"前往结账"这段
  // 时间里，可能已经被别的顾客买走了——不够的话就把顾客留在购物车里处理，不放他们进结算页，
  // 省得走到最后一步填完地址、算完运费才被拦下来。
  const checkoutDrawerBtn = document.getElementById('proceed-checkout-btn');
  const checkingText = (i18n[currentLang] && i18n[currentLang].checkingStockBtn) ? i18n[currentLang].checkingStockBtn : 'Checking stock...';
  const originalBtnHtml = checkoutDrawerBtn ? checkoutDrawerBtn.innerHTML : '';
  if (checkoutDrawerBtn) {
    checkoutDrawerBtn.disabled = true;
    checkoutDrawerBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${checkingText}`;
  }
  await refreshCartStockStatus(); // 这一步内部也会调用 updateCartUI()，按钮状态会一起刷新
  if (checkoutDrawerBtn) checkoutDrawerBtn.innerHTML = originalBtnHtml;

  const anyInsufficient = cart.some(item => {
    const status = cartStockStatus[item.cartItemId];
    return status && status.sufficient === false;
  });
  if (anyInsufficient) {
    alert(i18n[currentLang] ? i18n[currentLang].cartStockWarningBanner : 'Some items in your bag exceed available stock. Please adjust the quantity before checkout.');
    openCartDrawer();
    return;
  }

  // 每次打开结算弹窗都清空上一次选的运费，避免购物车内容变了运费还是旧的
  selectedShippingRate = null;
  currentShippoShipmentId = null;
  currentShippingParcel = null;
  addressValidationFailed = false;
  const addrWarnEl0 = document.getElementById('address-validation-warning');
  if (addrWarnEl0) addrWarnEl0.classList.add('hidden');
  const overrideEl0 = document.getElementById('address-validation-override');
  if (overrideEl0) overrideEl0.checked = false;
  const houseNumWarnEl0 = document.getElementById('address-house-number-warning');
  if (houseNumWarnEl0) houseNumWarnEl0.classList.add('hidden');
  const ratesListEl = document.getElementById('shipping-rates-list');
  if (ratesListEl) ratesListEl.innerHTML = '';
  const manualNoteEl = document.getElementById('shipping-manual-note');
  if (manualNoteEl) manualNoteEl.classList.add('hidden');
  const calcBtn = document.getElementById('calc-shipping-btn');
  if (calcBtn) { calcBtn.disabled = false; calcBtn.classList.remove('hidden'); }

  updateCheckoutTotalsUI();
  renderShipPromiseNote('checkout-ship-promise-note');
  document.getElementById('checkout-form').classList.remove('hidden');
  document.getElementById('checkout-success').classList.add('hidden');
  document.getElementById('checkout-confirming')?.classList.add('hidden');
  closeCartDrawer();
  document.getElementById('modal-checkout').classList.remove('hidden');

  // 购物车变了（运费被清空了），但地址栏如果还留着上次填的内容（没清空过表单），
  // 不会有任何 input/change 事件触发自动询价——所以这里重置一下"上次算过的地址"记录，
  // 并主动排一次自动计算，地址如果已经填好会立刻重新报价，没填好就什么都不做。
  lastAutoShippingKey = '';
  scheduleAutoCalculateShipping();
}

// 统一刷新结算弹窗里的小计/税费/运费/总计，运费没算出来之前显示 "--"
function updateCheckoutTotalsUI() {
  const subtotal = computeCartSubtotal(cart);
  const tax = Math.round(subtotal * siteTaxRate * 100) / 100;
  const shippingCost = selectedShippingRate ? selectedShippingRate.amount : 0;
  const total = Math.round((subtotal + tax + shippingCost) * 100) / 100;
  const L = i18n[currentLang] || i18n.en;
  document.getElementById('checkout-subtotal').innerText = `$${subtotal.toFixed(2)}`;
  document.getElementById('checkout-tax').innerText = `$${tax.toFixed(2)}`;
  // 税率标签跟着后台设置的百分比动态显示（而不是写死的 "8%"）
  const taxLabelEl = document.querySelector('[data-i18n="taxLabel"]');
  if (taxLabelEl) {
    const pct = (siteTaxRate * 100).toFixed(2).replace(/\.?0+$/, '');
    const isZh = currentLang === 'zh';
    taxLabelEl.innerText = isZh ? `预估税费 (${pct}%):` : `Est. Tax (${pct}%):`;
  }
  // 运费还没算出来（地址没填完），或者是人工报价的家具订单：这时的"合计"不含运费，
  // 标签必须明说"不含运费"，不能写成像最终总价一样的 "Total"
  const shippingPending = !selectedShippingRate;
  const shippingManual = !!(selectedShippingRate && selectedShippingRate.manual);
  const shippingEl = document.getElementById('checkout-shipping');
  if (shippingEl) {
    if (shippingPending) shippingEl.innerText = L.shippingPendingShort || '--';
    else if (shippingManual) shippingEl.innerText = L.receiptShippingTbd || 'To be quoted';
    else if (selectedShippingRate.freeShippingApplied) shippingEl.innerText = L.receiptShippingFree || 'Free';
    else shippingEl.innerText = `$${shippingCost.toFixed(2)}`;
  }
  const totalLabelEl = document.querySelector('[data-i18n="totalLabel"]');
  if (totalLabelEl) {
    totalLabelEl.innerText = (shippingPending || shippingManual) ? (L.totalBeforeShipping || 'Total before shipping:') : (L.totalLabel || 'Total:');
  }
  document.getElementById('checkout-total').innerText = `$${total.toFixed(2)}`;
  renderCheckoutItemsSummary();
  return { subtotal, tax, shippingCost, total };
}

// 结账页顶部的商品摘要：名称、规格、数量、单价（跟订单里记录的成交单价同一个口径）
function renderCheckoutItemsSummary() {
  const box = document.getElementById('checkout-items-summary');
  if (!box) return;
  const L = i18n[currentLang] || i18n.en;
  if (!cart || cart.length === 0) { box.innerHTML = ''; return; }
  const qtyByGroup = buildQtyByGroupMap(cart);
  const qtyByProduct = buildQtyByProductMap(cart);
  const rows = cart.map(item => {
    const unit = getCartItemUnitPrice(item, qtyByGroup, qtyByProduct);
    const variant = item.shape ? `<span class="text-stone-500"> · ${escapeHtml(item.shape)} / ${escapeHtml(item.size)}</span>` : '';
    return `<div class="flex justify-between gap-3 py-1.5 border-b border-stone-100">`
      + `<div class="min-w-0"><span class="font-semibold text-stone-800">${escapeHtml(item.title)}</span>${variant}`
      + `<p class="text-[11px] text-stone-500">$${unit.toFixed(2)} \u00d7 ${item.qty}</p></div>`
      + `<div class="font-semibold text-stone-800" style="white-space:nowrap">$${(unit * item.qty).toFixed(2)}</div></div>`;
  }).join('');
  box.innerHTML = `<p class="text-xs font-bold text-stone-900 mb-1">${escapeHtml(L.checkoutItemsTitle || 'Your items')}</p><div class="text-xs ae-sum-list">${rows}</div>`;
}

// 粗略判断地址栏是不是漏填了门牌号——真实街道地址几乎总是"数字 + 空格 + 街道名"
// （123 Main St），例外是邮政信箱（PO Box / P.O. Box）。
//
// 这里有个真实踩过的坑：不能简单判断"是不是数字开头"——Tommy 真实测试时踩到的那笔订单
// 地址就是"47th St"，这本身就是数字开头（"47"），但它其实是"第47街"这个街道名的序数词，
// 后面根本没有再接真正的门牌号。所以要进一步排除"数字后面紧跟 st/nd/rd/th 这种序数后缀"
// 的情况（47th / 1st / 2nd / 3rd...），只有数字后面直接是空格、或数字+字母单元号
// （比如 123A）才当成"像是有门牌号"。
// 不是为了做到完全准确（没法比 Shippo/USPS 自己判断得更准），只是在顾客填完表单的第一时间
// 先拦一道最常见、最明显的那种缺漏，不用等到后台点"生成运单"才发现、黄花菜都凉了。
function looksLikeMissingHouseNumber(address) {
  const trimmed = (address || '').trim();
  if (!trimmed) return false;
  if (/^p\.?\s*o\.?\s*box\b/i.test(trimmed)) return false; // PO Box / P.O. Box，放行
  const m = trimmed.match(/^(\d+)([A-Za-z]*)(?=[\s,]|$)/);
  if (!m) return true; // 完全不是"数字开头"，肯定没有门牌号
  const suffix = m[2];
  if (suffix && /^(st|nd|rd|th)$/i.test(suffix)) return true; // "47th St" 这种，数字其实是街道序数名
  return false; // "123 Main St" / "123A Main St" 这种，像是带了正常门牌号
}

// 把当前地址 + 购物车换算出的包裹信息发给后端 /api/shipping-rates，由后端拿着 Shippo 密钥去
// 实时询价，前台只拿回一份可选的快递方式列表。现在地址四项填完整后会自动触发（见下面
// scheduleAutoCalculateShipping），这个函数本身不区分是自动触发的还是点按钮手动触发的；
// isManualClick 只用于：手动点按钮时，就算地址跟上次自动算过的一样，也强制重新查一次
// （比如怀疑运价有变化，想手动刷新一下）。
let shippingCalcSeq = 0; // 请求序号：地址改得快的时候，只采用"最后一次"发出去的请求结果，
                          // 避免网络慢的旧请求把新地址刚算出来的新结果覆盖掉
async function calculateShipping(isManualClick) {
  const address = document.getElementById('cust-address').value.trim();
  const address2 = document.getElementById('cust-address2')?.value.trim() || '';
  const city = document.getElementById('cust-city').value.trim();
  const state = document.getElementById('cust-state').value;
  const zip = document.getElementById('cust-zip').value.trim();
  const firstName = document.getElementById('cust-first-name').value.trim();
  const lastName = document.getElementById('cust-last-name').value.trim();

  const houseNumWarnEl = document.getElementById('address-house-number-warning');
  const addrWarnEl = document.getElementById('address-validation-warning');

  if (!address || !city || !state || !zip) {
    if (isManualClick) {
      alert(i18n[currentLang] ? i18n[currentLang].fillAddressFirst : 'Please fill in your address, city, state and zip first.');
    }
    return;
  }

  // 州和邮编对不上：让顾客先确认（手动点"计算运费"时也一样）
  if (renderStateZipWarning()) {
    selectedShippingRate = null;
    updateCheckoutTotalsUI();
    if (isManualClick) alert((i18n[currentLang] || i18n.en).stateZipBlockedAlert);
    return;
  }

  // 地址一眼看出来就缺门牌号：直接在这里拦住，不浪费一次询价请求，也不让顾客带着一个
  // 肯定会在"生成运单"那一步失败的地址往下走。清空已选运费，逼着顾客先把地址填完整。
  if (looksLikeMissingHouseNumber(address)) {
    if (houseNumWarnEl) houseNumWarnEl.classList.remove('hidden');
    if (addrWarnEl) addrWarnEl.classList.add('hidden');
    addressValidationFailed = false;
    selectedShippingRate = null;
    const ratesListElEarly = document.getElementById('shipping-rates-list');
    if (ratesListElEarly) ratesListElEarly.innerHTML = '';
    updateCheckoutTotalsUI();
    if (isManualClick) {
      alert(i18n[currentLang] ? i18n[currentLang].addressHouseNumberWarning : 'Please include a house/building number (e.g., "123 Main St"), not just the street name.');
    }
    return;
  }
  if (houseNumWarnEl) houseNumWarnEl.classList.add('hidden');

  const { parcel, needsManualQuote } = computeParcelForCart(cart);
  currentShippingParcel = parcel; // 跟着这次询价一起记下来，下单时随订单存进 orders.shipping_parcel

  const manualNoteEl = document.getElementById('shipping-manual-note');
  const ratesListEl = document.getElementById('shipping-rates-list');
  const calcBtn = document.getElementById('calc-shipping-btn');

  const mySeq = ++shippingCalcSeq;
  if (window.__dbgLog) window.__dbgLog('>> calculateShipping 开始 seq=' + mySeq);

  // 购物车里只有古董家具（没有可自动算的穿戴甲/亚克力制品）：不调用询价接口，直接提示人工核算
  if (!parcel) {
    if (manualNoteEl) manualNoteEl.classList.remove('hidden');
    if (calcBtn) calcBtn.classList.add('hidden');
    selectedShippingRate = { amount: 0, manual: true };
    updateCheckoutTotalsUI();
    return;
  }

  const calculatingText = (i18n[currentLang] && i18n[currentLang].calculatingShippingBtn) ? i18n[currentLang].calculatingShippingBtn : 'Calculating...';
  const originalBtnText = calcBtn ? calcBtn.innerHTML : '';
  if (calcBtn) { calcBtn.disabled = true; calcBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${calculatingText}`; }
  if (ratesListEl) ratesListEl.innerHTML = '';
  showZipSuggestion(null);

  try {
    const resp = await fetch('/api/shipping-rates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        addressTo: { name: `${firstName} ${lastName}`.trim(), street1: address, street2: address2, city, state, zip },
        parcel
      })
    });
    const data = await resp.json();
    if (mySeq !== shippingCalcSeq) return; // 地址在请求过程中又被改了，这次结果已经过时，丢弃
    if (!resp.ok || !data.rates || data.rates.length === 0) {
      throw new Error((data && data.error) || 'no rates');
    }
    currentShippoShipmentId = data.shipmentId;
    renderShippingRates(data.rates);
    showZipSuggestion(data.suggestedZip || null);
    // 若含古董家具，同时也提示这部分需要人工核算（穿戴甲/亚克力部分已经能自动询价了）
    if (needsManualQuote && manualNoteEl) manualNoteEl.classList.remove('hidden');

    // Shippo 的地址校验结果（USPS CASS）：地址格式上没问题（能问到运费），但系统认为跟真实
    // 地址对不上（找不到/找到多个匹配）——不是硬错误，所以询价本身仍然成功、仍然显示运费，
    // 只是额外弹出一条软提示，要求顾客勾选确认后才能点"完成支付"（见 processPayment）。
    addressValidationFailed = !!(data.addressValidation && data.addressValidation.is_valid === false);
    if (addrWarnEl) {
      if (addressValidationFailed) {
        const warnTextEl = document.getElementById('address-validation-warning-text');
        const msgs = data.addressValidation.messages;
        const customText = Array.isArray(msgs) && msgs.length > 0 ? msgs.map(m => m.text || m).join('；') : '';
        if (warnTextEl) {
          warnTextEl.innerText = customText || (i18n[currentLang] ? i18n[currentLang].addressValidationWarningDefault : "We couldn't confirm this exact address. Please double-check it before continuing.");
        }
        const overrideEl = document.getElementById('address-validation-override');
        if (overrideEl) overrideEl.checked = false;
        addrWarnEl.classList.remove('hidden');
      } else {
        addrWarnEl.classList.add('hidden');
      }
    }
  } catch (err) {
    if (mySeq !== shippingCalcSeq) return;
    console.error('运费询价失败:', err);
    // 自动触发失败时静默一点，不用弹窗打断正在填表的顾客——地址可能只是还没填完/打错了
    // 还在改，等填对了自动会再触发一次；手动点按钮触发的失败才弹窗提示。
    if (isManualClick) {
      alert(i18n[currentLang] ? i18n[currentLang].shippingCalcError : 'Could not get shipping rates. Please check your address and try again.');
    }
  } finally {
    if (window.__dbgLog) window.__dbgLog('>> calculateShipping 结束 seq=' + mySeq);
    if (mySeq === shippingCalcSeq && calcBtn) { calcBtn.disabled = false; calcBtn.innerHTML = originalBtnText; }
  }
}

// ---- 州 / 邮编是否对得上（软提示，顾客可以选择"保持不变"）----
// 邮编前三位对应的州见 js/zip-state.js。对不上时显示提示框，在顾客点按钮之前不询价、不让付款。
let stateZipAckKey = ''; // 顾客点了"保持不变"的 州|邮编 组合
function getStateZipIssue() {
  const state = document.getElementById('cust-state')?.value || '';
  const zip = (document.getElementById('cust-zip')?.value || '').trim();
  if (!state || !/^\d{5}$/.test(zip) || !window.ZipState) return null;
  const allowed = window.ZipState.statesForZip(zip);
  if (!allowed || allowed.includes(state)) return null;
  if (stateZipAckKey === state + '|' + zip) return null;
  return { state, zip, allowed };
}
function renderStateZipWarning() {
  const box = document.getElementById('state-zip-warning');
  if (!box) return null;
  const issue = getStateZipIssue();
  if (!issue) { box.classList.add('hidden'); return null; }
  const L = i18n[currentLang] || i18n.en;
  document.getElementById('state-zip-warning-text').textContent = (L.stateZipWarningText || '')
    .replace('{zip}', issue.zip).replace('{states}', issue.allowed.join(' / ')).replace('{state}', issue.state);
  const actions = document.getElementById('state-zip-warning-actions');
  actions.innerHTML = '';
  const mk = (label, primary, onClick) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = label; b.onclick = onClick;
    b.style.cssText = 'padding:8px 12px;min-height:36px;border-radius:8px;font-weight:700;font-size:12px;' +
      (primary ? 'background:#7f1d1d;color:#fff;' : 'background:#fff;color:#7f1d1d;border:1px solid #fecaca;');
    actions.appendChild(b);
  };
  issue.allowed.slice(0, 2).forEach(st => {
    const opt = document.querySelector('#cust-state option[value="' + st + '"]');
    if (!opt) return; // 下拉框里没有这个州（例如军邮/海外领地），不提供"改用"
    mk((L.stateZipUse || 'Use {st}').replace('{st}', st), true, () => {
      const el = document.getElementById('cust-state');
      el.value = st;
      el.dispatchEvent(new Event('change', { bubbles: true }));
      renderStateZipWarning();
    });
  });
  mk((L.stateZipKeep || 'Keep {st}').replace('{st}', issue.state), false, () => {
    stateZipAckKey = issue.state + '|' + issue.zip;
    box.classList.add('hidden');
    lastAutoShippingKey = '';
    calculateShipping(false);
  });
  box.classList.remove('hidden');
  return issue;
}
// 州/邮编一变就重新判断（不等询价的防抖）
function setupStateZipCheck() {
  const zipEl = document.getElementById('cust-zip');
  const stateEl = document.getElementById('cust-state');
  [[zipEl, 'input'], [stateEl, 'change']].forEach(([el, ev]) => {
    if (el && !el.dataset.stateZipBound) { el.addEventListener(ev, renderStateZipWarning); el.dataset.stateZipBound = '1'; }
  });
  renderStateZipWarning();
}

// USPS 建议的邮编：只在跟顾客填写的不一样时显示一条提示，顾客点"改用"才会替换（并自动重新询价）
function showZipSuggestion(zip) {
  const box = document.getElementById('zip-suggestion');
  if (!box) return;
  if (!zip) { box.classList.add('hidden'); return; }
  const L = i18n[currentLang] || i18n.en;
  document.getElementById('zip-suggestion-text').textContent = (L.zipSuggestionText || 'USPS suggests ZIP code {zip} for this address.').replace('{zip}', zip);
  const btn = document.getElementById('zip-suggestion-btn');
  btn.textContent = (L.zipSuggestionUse || 'Use {zip}').replace('{zip}', zip);
  btn.onclick = function () {
    const zipEl = document.getElementById('cust-zip');
    zipEl.value = zip;
    zipEl.dispatchEvent(new Event('input', { bubbles: true }));
    box.classList.add('hidden');
  };
  box.classList.remove('hidden');
}

// 自动询价：地址四项（街道/城市/州/邮编）都填写完整后，不用再等顾客去点"计算运费"按钮，
// 自动帮忙查一次运费；输入过程中用防抖（停止输入约0.8秒后才触发）避免打一个字就调一次
// 询价接口，同一个地址也只会自动触发一次（存一份"上次已经自动算过的地址"做对比）。
let shippingAutoCalcTimer = null;
let lastAutoShippingKey = '';
const TEXT_ADDRESS_FIELD_IDS = ['cust-address', 'cust-address2', 'cust-city'];
function isTouchPrimaryInput() {
  try { return window.matchMedia('(pointer: coarse)').matches; } catch (e) { return false; }
}

function scheduleAutoCalculateShipping() {
  if (/[?&]noautoquote=1\b/.test(location.search)) return; // 排查用：网址带 ?noautoquote=1 时完全关闭自动询价
  if (shippingAutoCalcTimer) clearTimeout(shippingAutoCalcTimer);
  shippingAutoCalcTimer = setTimeout(() => {
    const address = document.getElementById('cust-address')?.value.trim();
    const address2 = document.getElementById('cust-address2')?.value.trim() || '';
    const city = document.getElementById('cust-city')?.value.trim();
    const state = document.getElementById('cust-state')?.value;
    const zip = document.getElementById('cust-zip')?.value.trim();
    if (!address || !city || !state || !/^\d{5}$/.test(zip || '')) return; // 地址还没填完整，先不触发
    // 手机上光标还在街道/门牌/城市输入框里时先不询价：询价会清空并重画运费列表、页面高度突然变化，
    // 容易打断手机键盘正在输入的状态（表现为吞空格）。等顾客离开这个输入框（focusout）再算。
    // 电脑端（鼠标）保持原来的行为，不受影响。
    if (isTouchPrimaryInput() && TEXT_ADDRESS_FIELD_IDS.includes(document.activeElement && document.activeElement.id)) return;

    // 州和邮编对不上：先不询价，也清掉旧报价（避免顾客带着按错误地址算的运费往下走）
    if (renderStateZipWarning()) {
      selectedShippingRate = null;
      const listEl = document.getElementById('shipping-rates-list'); if (listEl) listEl.innerHTML = '';
      updateCheckoutTotalsUI();
      return;
    }

    const key = `${address}|${address2}|${city}|${state}|${zip}`;
    if (key === lastAutoShippingKey) return; // 跟上次自动算过的地址一样，不用重复调用付费接口
    lastAutoShippingKey = key;
    if (window.__dbgLog) window.__dbgLog('>> 自动询价触发 (activeElement=#' + (document.activeElement && document.activeElement.id) + ')');
    calculateShipping(false);
  }, 800);
}

// 绑定地址四个输入框的事件：文本框用 input（边打字边触发防抖），州下拉框用 change。
// 只需要绑定一次，重复调用会被 dataset 标记挡住。
function setupShippingAutoCalc() {
  const addressFieldIds = ['cust-address', 'cust-address2', 'cust-city', 'cust-zip'];
  addressFieldIds.forEach(id => {
    const el = document.getElementById(id);
    if (el && !el.dataset.autoShippingBound) {
      el.addEventListener('input', scheduleAutoCalculateShipping);
      // 离开输入框时补一次（配合上面"手机上输入中不询价"的规则）
      el.addEventListener('focusout', scheduleAutoCalculateShipping);
      el.dataset.autoShippingBound = '1';
    }
  });
  const stateEl = document.getElementById('cust-state');
  if (stateEl && !stateEl.dataset.autoShippingBound) {
    stateEl.addEventListener('change', scheduleAutoCalculateShipping);
    stateEl.dataset.autoShippingBound = '1';
  }
}

// 把 Shippo 返回的多个快递方式渲染成单选列表，顾客选中一个后重新计算总价。
//
// 满额包邮（见 sql/add_discount_tiered_pricing_shipping.sql 的 free_shipping_threshold）：
// 达到门槛时，按 Tommy 的要求直接自动选中最便宜的那个方案（后端已经按价格从低到高排好序），
// 但显示给顾客的运费是 $0，不再展示完整的多方案选择列表——顾客只需要知道"免运费"，
// 不需要在一堆已经被折成 $0 的选项里纠结选哪个。
// 保留 realAmount 字段记下 Shippo 真实报价（Tommy 自己实际要付的运费），方便以后做账时
// 核对"包邮"这笔订单实际的物流成本是多少，不会因为显示成 $0 就把真实成本弄丢了。
function renderShippingRates(rates) {
  const container = document.getElementById('shipping-rates-list');
  if (!container) return;

  const eligibleSubtotal = computeFreeShippingEligibleSubtotal(cart);
  const freeShippingQualifies = siteFreeShippingThreshold !== null && siteFreeShippingThreshold !== undefined
    && eligibleSubtotal >= siteFreeShippingThreshold;

  if (freeShippingQualifies && rates.length > 0) {
    const cheapest = rates[0];
    selectedShippingRate = { ...cheapest, amount: 0, realAmount: cheapest.amount, freeShippingApplied: true };
    const msg = (i18n[currentLang] && i18n[currentLang].freeShippingAppliedMsg) ? i18n[currentLang].freeShippingAppliedMsg : 'Your order qualifies for free US shipping!';
    container.innerHTML = `
      <div class="flex items-center justify-between gap-2 bg-green-50 border border-green-200 rounded-lg px-3 py-2 text-xs">
        <span class="font-semibold text-green-800">${msg}</span>
        <span class="font-bold text-green-700">$0.00</span>
      </div>
    `;
    container.dataset.rates = JSON.stringify(rates);
    updateCheckoutTotalsUI();
    return;
  }

  const promptText = (i18n[currentLang] && i18n[currentLang].chooseShippingPrompt) ? i18n[currentLang].chooseShippingPrompt : 'Select a shipping option:';
  container.innerHTML = `<p class="text-[11px] text-stone-500 mb-1">${promptText}</p>` + rates.map((rate, idx) => `
    <label class="flex items-center justify-between gap-2 bg-white border rounded-lg px-3 py-2 text-xs cursor-pointer hover:border-amber-700">
      <span class="flex items-center gap-2">
        <input type="radio" name="shipping-rate-choice" value="${idx}" onchange="selectShippingRate(${idx})" ${idx === 0 ? 'checked' : ''}>
        <span class="font-semibold text-stone-800">${rate.carrier} ${rate.service}</span>
        ${rate.days ? `<span class="text-stone-400">(~${rate.days}d)</span>` : ''}
      </span>
      <span class="font-bold text-amber-700">$${rate.amount.toFixed(2)}</span>
    </label>
  `).join('');
  container.dataset.rates = JSON.stringify(rates);
  // 默认选中第一个（最便宜的，因为后端已经按价格从低到高排序过）
  selectShippingRate(0);
}

function selectShippingRate(idx) {
  const container = document.getElementById('shipping-rates-list');
  if (!container || !container.dataset.rates) return;
  const rates = JSON.parse(container.dataset.rates);
  selectedShippingRate = rates[idx];
  updateCheckoutTotalsUI();
}


// ============================================================
// 配送与退货政策 + 下单成功后的完整订单清单
// ============================================================
// 政策里的天数、客服邮箱集中在这里，改这一处，政策弹窗和订单清单里的文字会一起变。
// ⚠ 上线前请确认：SUPPORT_EMAIL 必须是一个真的能收到邮件的地址（比如在 Cloudflare 里
//    开 Email Routing，把 support@huahua-art.com 转发到你自己的邮箱）。
const POLICY_CFG = {
  returnDays: 14,      // 标准（非定制）亚克力商品：签收后几天内可申请退货
  reportDays: 3,       // 商品有缺陷/发错/运输损坏：签收后几天内要联系我们
  refundDays: 7        // 收到退货（或取消订单）后几个工作日内退款
};
const SUPPORT_EMAIL = 'support@huahua-art.com';

// 州下拉的占位文字：电脑端是完整的 "Select State *"（原样）；手机端上方有可见标签 "State *"，
// 且下拉框只有一半宽，所以占位文字缩成 "Select"，避免在 360px 屏上被截断。
function syncStatePlaceholder() {
  const opt = document.querySelector('#cust-state option[value=""]');
  if (!opt) return;
  const L = i18n[currentLang] || i18n.en;
  const narrow = window.matchMedia && window.matchMedia('(max-width: 639px)').matches;
  opt.textContent = narrow ? (L.selectStateShort || 'Select') : L.selectState;
}
if (window.matchMedia) {
  const _mq = window.matchMedia('(max-width: 639px)');
  if (_mq.addEventListener) _mq.addEventListener('change', syncStatePlaceholder);
}

function escapeHtml(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function getPolicySections() {
  const c = POLICY_CFG, em = SUPPORT_EMAIL;
  if (currentLang === 'zh') {
    return [
      ['发货前取消', '订单发货前，您可以随时取消。请发邮件到 ' + em + ' 并注明订单号，我们会全额退款，包括已收取的销售税和运费。订单一旦发出，适用下面的退货规则。'],
      ['发货时间', '我们会按结算页显示的时间发货。如果无法按时发出，我们会通知您，您可以选择接受新的发货日期，或取消订单并获得全额退款。'],
      ['穿戴甲', '穿戴甲按您选择的款式和尺寸接单制作，且属于个人护理用品。发货后不接受退换，但商品有质量问题、运输损坏或我们发错货时除外（见下方"商品有问题"）。'],
      ['亚克力周边', '标准款商品：签收后 ' + c.returnDays + ' 天内可申请退货，商品须未使用、原包装完好，退货运费由买家承担。个性化/定制商品：发货后不接受退货，但商品有质量问题、运输损坏或我们发错货时除外。'],
      ['古董家具', '每件家具都是独一无二的单品，描述和照片会尽量如实呈现其年代迹象、磨损和修复情况。发货后不接受退货，但商品在运输中损坏、或与商品说明严重不符时除外。货运签收时请先检查，如有损坏请在承运方的签收单上注明，并保留全部包装。'],
      ['商品有问题', '如果商品有质量问题、运输损坏、发错货或与说明严重不符，请在签收后 ' + c.reportDays + ' 天内发邮件联系我们，附上订单号和照片。确认后，我们承担退回运费，并为您更换或全额退款（含销售税和原运费）。'],
      ['如何申请', '发邮件到 ' + em + '，写明订单号、商品和原因。未经我们确认，请不要直接寄回商品。'],
      ['退款方式与时间', '退款会退回到原支付方式，在我们收到退货（或确认取消订单）后 ' + c.refundDays + ' 个工作日内处理。退款商品对应的销售税会一并退还。原运费只在发货前取消、或属于我方责任（质量问题、发错货、与说明不符）时退还。']
    ];
  }
  return [
    ['Cancelling before shipment', 'You can cancel any time before your order ships. Email ' + em + ' with your Order ID and we will refund the full amount, including sales tax and shipping. Once an order has shipped, the return rules below apply.'],
    ['Shipping time', 'We ship within the time shown at checkout. If we cannot ship on time, we will notify you, and you may accept the new ship date or cancel for a full refund.'],
    ['Press-on nails', 'Press-on nails are made to order in the shape and size you select, and are a personal care item. Once shipped they cannot be returned or exchanged, except for defects, damage in transit, or an error on our part (see "Problems with your order" below).'],
    ['Acrylic merch', 'Standard items can be returned within ' + c.returnDays + ' days of delivery if unused and in original packaging; the buyer pays return shipping. Personalized or custom items cannot be returned once shipped, except for defects, damage in transit, or an error on our part.'],
    ['Antique furniture', 'Every piece is one of a kind. Our descriptions and photos aim to show signs of age, wear and any restoration as accurately as we can. Once shipped, furniture cannot be returned, except if it is damaged in transit or materially different from its description. Please inspect freight deliveries on arrival, note any damage on the carrier\u2019s delivery receipt, and keep all packaging.'],
    ['Problems with your order', 'If an item is defective, damaged in transit, the wrong item, or materially not as described, email us within ' + c.reportDays + ' days of delivery with your Order ID and photos. Once confirmed, we pay the return shipping and either replace the item or refund it in full, including sales tax and the original shipping.'],
    ['How to start a request', 'Email ' + em + ' with your Order ID, the item and the reason. Please do not send anything back until we confirm.'],
    ['Refunds', 'Refunds go back to the original payment method and are processed within ' + c.refundDays + ' business days after we receive the return (or confirm the cancellation). Sales tax on refunded items is refunded too. The original shipping charge is refunded only for cancellations before shipment, or when the problem is on our side (defect, wrong item, not as described).']
  ];
}

function openPolicyModal() {
  const modal = document.getElementById('modal-policy');
  if (!modal) return;
  const titleEl = document.getElementById('policy-title');
  const bodyEl = document.getElementById('policy-body');
  if (titleEl) titleEl.innerText = (i18n[currentLang] && i18n[currentLang].policyTitle) || 'Shipping & Returns Policy';
  if (bodyEl) {
    bodyEl.innerHTML = getPolicySections().map(function (sec) {
      return '<div><h4 class="font-bold text-stone-900" style="margin-bottom:2px">' + escapeHtml(sec[0]) + '</h4><p>' + escapeHtml(sec[1]) + '</p></div>';
    }).join('');
  }
  modal.classList.remove('hidden');
}
function closePolicyModal() {
  const modal = document.getElementById('modal-policy');
  if (modal) modal.classList.add('hidden');
}

// 最近一次成功下单的快照：直接用写进订单表的那份数据（orderPayload / itemsPayload），
// 所以清单上的每个数字都跟数据库里存的完全一致，不会出现"页面显示的和实际记录的不一样"。
let lastReceipt = null;

function renderOrderReceipt() {
  const box = document.getElementById('receipt-body');
  if (!box || !lastReceipt) return;
  const r = lastReceipt;
  const L = i18n[currentLang] || i18n.en;
  const money = function (n) { return '$' + Number(n || 0).toFixed(2); };

  const itemsHtml = r.items.map(function (it) {
    const variant = (it.variant_shape || it.variant_size)
      ? '<p class="text-[11px] text-stone-500">' + escapeHtml([it.variant_shape, it.variant_size].filter(Boolean).join(' / ')) + '</p>' : '';
    return '<div class="flex justify-between gap-3 py-1.5 border-b border-stone-100">'
      + '<div class="min-w-0"><p class="font-semibold text-stone-800">' + escapeHtml(it.title) + '</p>' + variant
      + '<p class="text-[11px] text-stone-500">' + money(it.unit_price) + ' \u00d7 ' + it.qty + '</p></div>'
      + '<div class="font-semibold text-stone-800" style="white-space:nowrap">' + money(it.unit_price * it.qty) + '</div></div>';
  }).join('');

  let shippingText;
  if (r.manualShipping) shippingText = L.receiptShippingTbd;
  else if (r.freeShippingApplied) shippingText = L.receiptShippingFree;
  else shippingText = money(r.shippingCost);

  const methodText = r.manualShipping
    ? L.receiptShipMethodFreight
    : [r.carrier, r.service].filter(Boolean).join(' ');

  const pct = (r.taxRate * 100).toFixed(2).replace(/\.?0+$/, '');
  const addrLines = [
    escapeHtml(r.name),
    escapeHtml(r.address) + (r.address2 ? ', ' + escapeHtml(r.address2) : ''),
    escapeHtml(r.city) + ', ' + escapeHtml(r.state) + ' ' + escapeHtml(r.zip)
  ].join('<br>');

  let promiseHtml = '';
  if (r.shipPromiseHours && !r.hasFurniture) {
    const tpl = (L.shipPromiseTemplate || '');
    promiseHtml = '<p class="text-stone-600">' + escapeHtml(tpl.replace('{h}', r.shipPromiseHours)) + '</p>';
  }
  const emailB = '<span class="font-semibold">' + escapeHtml(r.email) + '</span>';
  const trackingHtml = escapeHtml(L.receiptTrackingNote).replace('{email}', emailB);
  const questionsHtml = escapeHtml(L.receiptQuestions).replace('{email}', '<span class="font-semibold">' + escapeHtml(SUPPORT_EMAIL) + '</span>');

  box.innerHTML =
    '<div class="text-left space-y-3">'
    + '<div class="bg-stone-50 border rounded-xl p-3 text-center">'
    +   '<p class="text-[11px] text-stone-500">' + escapeHtml(L.receiptOrderId) + '</p>'
    +   '<p class="font-mono font-bold text-stone-900 text-sm">' + escapeHtml(r.orderId) + '</p>'
    +   '<p class="text-[11px] text-stone-500 mt-1">' + escapeHtml(L.receiptSaveHint) + '</p>'
    + '</div>'
    + '<div><p class="font-bold text-stone-900 mb-1">' + escapeHtml(L.receiptItems) + '</p>' + itemsHtml + '</div>'
    + '<div class="bg-stone-50 p-3.5 rounded-xl text-xs space-y-1.5 text-stone-600 border">'
    +   '<div class="flex justify-between"><span>' + escapeHtml(L.receiptSubtotal) + '</span><span>' + money(r.subtotal) + '</span></div>'
    +   '<div class="flex justify-between"><span>' + escapeHtml(L.receiptTax) + ' (' + pct + '%)</span><span>' + money(r.tax) + '</span></div>'
    +   '<div class="flex justify-between"><span>' + escapeHtml(L.receiptShipping) + '</span><span>' + escapeHtml(shippingText) + '</span></div>'
    +   '<div class="flex justify-between font-bold text-stone-900 pt-1.5 border-t"><span>' + escapeHtml(L.receiptTotal) + '</span><span>' + money(r.total) + '</span></div>'
    + '</div>'
    + (r.manualShipping ? '<p class="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2">' + escapeHtml(L.receiptFurnitureShipNote) + '</p>' : '')
    + '<div class="grid grid-cols-1 gap-2">'
    +   '<div><p class="font-bold text-stone-900">' + escapeHtml(L.receiptShipTo) + '</p><p class="text-stone-600">' + addrLines + '</p></div>'
    +   '<div><p class="font-bold text-stone-900">' + escapeHtml(L.receiptShipMethod) + '</p><p class="text-stone-600">' + escapeHtml(methodText) + '</p></div>'
    + '</div>'
    + promiseHtml
    + '<p class="text-stone-600">' + trackingHtml + '</p>'
    + '<p class="text-stone-600">' + questionsHtml + '</p>'
    + '<p class="text-center"><a href="#" onclick="openPolicyModal(); return false;" class="underline text-stone-600 font-semibold">' + escapeHtml(L.policyLinkLabel) + '</a></p>'
    + '</div>';
}

function closeCheckoutModal() {
  document.getElementById('modal-checkout')?.classList.add('hidden');
}

// 真实支付（Stripe Checkout）：
// 这里不再自己写订单、不再自己扣库存。流程是：
//   1. 把"买什么、买几件 + 收货信息 + 选的快递方式"发给服务器 /api/create-checkout-session
//   2. 服务器重新计价、向 Shippo 核实运费、建"待付款"订单并预留库存，然后返回 Stripe 付款页地址
//   3. 浏览器跳转到 Stripe 付款页（卡号只在 Stripe 页面输入，不经过我们的网站）
//   4. 付完款 Stripe 把顾客带回 /?checkout=success&session_id=...，同时服务器收到 Stripe 的
//      Webhook 确认收款；订单清单页由 handleCheckoutReturn() 向服务器查询后显示
// 金额以服务器为准：这里只传一个 expectedTotalCents，服务器算出来对不上就拒绝，让顾客确认新金额。
async function processPayment(e) {
  e.preventDefault();
  const L = i18n[currentLang] || i18n.en;

  // 结算前必须先算出运费
  if (!selectedShippingRate || selectedShippingRate.manual) {
    alert(L.shippingNotCalculatedYet || 'Please calculate shipping before completing payment.');
    return;
  }

  // 州和邮编对不上，且顾客还没确认：不让下单
  if (renderStateZipWarning()) {
    alert(L.stateZipBlockedAlert || "Your state and ZIP code don't seem to match. Please check them before continuing.");
    document.getElementById('state-zip-warning')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return;
  }

  // 地址明显缺门牌号：不让下单（跟 calculateShipping 里用的是同一个判断）
  if (looksLikeMissingHouseNumber(document.getElementById('cust-address').value.trim())) {
    document.getElementById('address-house-number-warning')?.classList.remove('hidden');
    alert(L.addressHouseNumberWarning || 'Please include a house/building number (e.g., "123 Main St"), not just the street name.');
    return;
  }

  // Shippo 对这个收货地址有疑问，且顾客还没勾选"我已确认地址无误"
  if (addressValidationFailed && !document.getElementById('address-validation-override')?.checked) {
    alert(L.addressValidationBlockedAlert || "We couldn't verify your shipping address. Please check the box confirming it's correct, or fix the address above, before placing your order.");
    return;
  }

  const customer = {
    firstName: document.getElementById('cust-first-name').value.trim(),
    lastName: document.getElementById('cust-last-name').value.trim(),
    email: document.getElementById('cust-email').value.trim(),
    phone: document.getElementById('cust-phone').value.trim(),
    address: document.getElementById('cust-address').value.trim(),
    address2: document.getElementById('cust-address2')?.value.trim() || '',
    city: document.getElementById('cust-city').value.trim(),
    state: document.getElementById('cust-state').value,
    zip: document.getElementById('cust-zip').value.trim()
  };

  const payBtn = document.getElementById('pay-submit-btn');
  const processingText = L.processingBtn || 'Processing...';
  const originalPayBtnText = L.payBtn || 'Continue to Secure Payment';
  payBtn.disabled = true;
  payBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${processingText}`;

  // 成功时按钮保持"处理中"直到页面跳走；失败/异常在 finally 里恢复，避免卡死在结算页
  let redirecting = false;
  try {
    const { total } = updateCheckoutTotalsUI();
    const resp = await fetch('/api/create-checkout-session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: cart.map(item => ({
          productId: item.productId || item.cartItemId,
          qty: item.qty,
          shape: item.shape || null,
          size: item.size || null
        })),
        customer,
        shipping: {
          shipmentId: currentShippoShipmentId,
          rateId: selectedShippingRate.rateId,
          parcel: currentShippingParcel
        },
        expectedTotalCents: Math.round(total * 100),
        lang: currentLang
      })
    });
    let data = {};
    try { data = await resp.json(); } catch (err) { data = {}; }

    if (resp.ok && data.url) {
      persistCart();            // 跳去 Stripe 之前再存一次，顾客取消/点返回时购物袋还在
      rememberPendingSession(data.sessionId); // 记下付款页会话号：顾客返回时据此立刻作废并放回库存
      redirecting = true;
      window.location.assign(data.url);
      return;
    }

    console.error('创建付款页失败:', resp.status, data);
    if (data.code === 'out_of_stock') {
      alert(data.error || L.orderFailedGeneric);
      // 库存刚好被买走：刷新商品数据和购物车库存核对结果，页面反映最新库存
      const cloudData = await fetchProductsIndependentJoin();
      if (cloudData) { window.productsData = cloudData; }
      renderPage();
      await refreshCartStockStatus();
    } else if (data.code === 'price_changed' || data.code === 'shipping_invalid') {
      alert(data.code === 'price_changed' ? (L.priceChangedMsg || data.error) : (data.error || L.shippingCalcError));
      const cloudData = await fetchProductsIndependentJoin();
      if (cloudData) { window.productsData = cloudData; }
      renderPage();
      // 运费报价过期：清掉当前选择，重新询价
      selectedShippingRate = null; currentShippoShipmentId = null; lastAutoShippingKey = '';
      document.getElementById('shipping-rates-list').innerHTML = '';
      updateCheckoutTotalsUI();
      scheduleAutoCalculateShipping();
    } else if (data.code === 'inquiry_only') {
      alert(data.error || L.cartInquiryRemoved);
    } else {
      alert(data.error || L.checkoutGenericError || L.orderFailedGeneric);
    }
  } catch (err) {
    console.error('发起付款出现意外异常:', err);
    alert(L.checkoutGenericError || L.orderFailedGeneric || 'Could not start payment, please try again.');
  } finally {
    if (!redirecting) {
      payBtn.disabled = false;
      payBtn.innerText = originalPayBtnText;
    }
  }
}

// 顾客从 Stripe 付款页点浏览器"返回"时，页面可能是从缓存里原样恢复的（按钮还停在"处理中"），
// 这里把按钮恢复成可点击状态。
window.addEventListener('pageshow', (ev) => {
  if (!ev.persisted) return;
  const btn = document.getElementById('pay-submit-btn');
  if (btn) {
    btn.disabled = false;
    btn.innerText = (i18n[currentLang] && i18n[currentLang].payBtn) || 'Continue to Secure Payment';
  }
});

// ---- 购物袋持久化：跳去 Stripe 付款页是整页跳转，页面里的 JS 变量会丢，必须存到浏览器本地，
// 顾客取消付款/点返回后购物袋才不会变空。付款确认成功后会清掉。 ----
const CART_STORAGE_KEY = 'ae_cart_v1';
// 恢复完成之前不写入：页面加载时 updateCartUI 会先用空购物车跑一遍，不能把已保存的购物车抹掉
let cartRestoreDone = false;
function persistCart() {
  if (!cartRestoreDone) return;
  try {
    if (!cart || cart.length === 0) { localStorage.removeItem(CART_STORAGE_KEY); return; }
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify({ savedAt: Date.now(), cart }));
  } catch (err) { /* 隐私模式等拿不到 localStorage：忽略，只是购物袋不跨页面保留 */ }
}
function clearPersistedCart() {
  try { localStorage.removeItem(CART_STORAGE_KEY); } catch (err) {}
}
// 商品数据加载完之后调用：只恢复"现在仍然存在、仍然允许在线付款"的商品，且最多保留 7 天
function restoreCart() {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) { cartRestoreDone = true; return; }
    const saved = JSON.parse(raw);
    if (!saved || !Array.isArray(saved.cart) || Date.now() - (saved.savedAt || 0) > 7 * 24 * 3600 * 1000) {
      clearPersistedCart();
      cartRestoreDone = true;
      return;
    }
    let removedInquiry = false;
    const restored = saved.cart.filter(item => {
      if (!item || !item.productId || !(item.qty > 0)) return false;
      if (!window.productsById || !window.productsById[item.productId]) return false;
      if (!isOnlineCheckoutAllowed(item.category)) { removedInquiry = true; return false; }
      return true;
    });
    cart = restored;
    cartRestoreDone = true;
    updateCartUI();
    if (cart.length > 0) refreshCartStockStatus();
    if (removedInquiry) showSiteNotice((i18n[currentLang] || i18n.en).cartInquiryRemoved, 'warn');
  } catch (err) { cartRestoreDone = true; clearPersistedCart(); }
}

// 分类是否允许在线付款：categories.allow_online_checkout 明确为 false（比如古董家具）才不允许；
// 字段不存在（数据库还没跑迁移）或为 true 都当作允许。
function isOnlineCheckoutAllowed(categoryId) {
  const cat = (window.categoriesData || []).find(c => c.id === categoryId);
  return !(cat && cat.allow_online_checkout === false);
}

// "咨询报价"邮件链接：预填商品名和编号，客服邮箱就是政策里写的那个
function buildInquiryHref(item) {
  const subject = `Inquiry: ${item.title} (${item.id})`;
  const bodyText = `Hi,\n\nI'm interested in "${item.title}" (${item.id}). Could you send me a quote including shipping to my ZIP code: ____\n\nThank you!`;
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(bodyText)}`;
}

// 页面顶部的轻提示（不打断操作，几秒后自动消失）
function showSiteNotice(message, kind) {
  try {
    const el = document.createElement('div');
    el.setAttribute('role', 'status');
    el.textContent = message;
    el.style.cssText = 'position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:80;max-width:min(92vw,520px);'
      + 'padding:10px 16px;border-radius:12px;font-size:13px;line-height:1.5;box-shadow:0 8px 24px rgba(0,0,0,.18);'
      + (kind === 'warn' ? 'background:#fffbeb;color:#92400e;border:1px solid #fcd34d;' : 'background:#1c1917;color:#fff;');
    document.body.appendChild(el);
    setTimeout(() => { el.style.transition = 'opacity .4s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 450); }, 6000);
  } catch (err) {}
}

// ---- 付款页会话号：顾客在 Stripe 页点返回/后退时，立刻让那张付款页作废、库存放回 ----
const PENDING_SESSION_KEY = 'ae_pending_session';
function rememberPendingSession(sessionId) {
  try { if (sessionId) localStorage.setItem(PENDING_SESSION_KEY, JSON.stringify({ sessionId, at: Date.now() })); } catch (err) {}
}
function forgetPendingSession() {
  try { localStorage.removeItem(PENDING_SESSION_KEY); } catch (err) {}
}
async function abandonPendingCheckout() {
  let rec = null;
  try { rec = JSON.parse(localStorage.getItem(PENDING_SESSION_KEY) || 'null'); } catch (err) {}
  if (!rec || !rec.sessionId || Date.now() - (rec.at || 0) > 3 * 3600 * 1000) { forgetPendingSession(); return; }
  forgetPendingSession();
  try {
    const resp = await fetch('/api/cancel-checkout', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id: rec.sessionId })
    });
    const data = await resp.json().catch(() => ({}));
    // 付款其实已经完成（顾客在返回前一刻付了款）：把确认流程接上，不要让顾客以为没付成
    if (resp.ok && data.status === 'paid') {
      window.location.replace(window.location.pathname + '?checkout=success&session_id=' + encodeURIComponent(rec.sessionId));
      return;
    }
    // 库存已放回：刷新商品数据和购物袋库存提示，页面立即显示最新库存
    const cloudData = await fetchProductsIndependentJoin();
    if (cloudData) { window.productsData = cloudData; renderPage(); }
    if (cart.length > 0) refreshCartStockStatus();
  } catch (err) { /* 失败不影响顾客：付款页最迟约 31 分钟后自动过期并放回库存 */ }
}
// 浏览器"后退键"从 Stripe 回来（没有经过取消网址）：同样处理。只在导航类型是后退/前进，
// 或页面是从缓存恢复时触发，所以另开一个标签页访问网站不会误作废别人正在进行的付款。
window.addEventListener('pageshow', (e) => {
  let isBack = !!e.persisted;
  try { const nav = performance.getEntriesByType('navigation')[0]; if (nav && nav.type === 'back_forward') isBack = true; } catch (err) {}
  if (isBack && !new URLSearchParams(window.location.search).get('checkout')) {
    // 等购物袋恢复完（DOMContentLoaded 里的 restoreCart）再处理
    setTimeout(abandonPendingCheckout, e.persisted ? 0 : 1500);
  }
});

// 从 Stripe 付款页跳回来：?checkout=success&session_id=cs_xxx 或 ?checkout=cancelled
async function handleCheckoutReturn() {
  const params = new URLSearchParams(window.location.search);
  const flag = params.get('checkout');
  if (!flag) return;
  const sessionId = params.get('session_id') || '';
  // 立刻把网址里的参数清掉，刷新页面不会重复触发
  try { history.replaceState(null, '', window.location.pathname + window.location.hash); } catch (err) {}
  const L = i18n[currentLang] || i18n.en;

  if (flag === 'cancelled') {
    showSiteNotice(L.paymentCancelled, 'info');
    openCartDrawer();
    abandonPendingCheckout();
    return;
  }
  if (flag !== 'success' || !/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId)) return;
  forgetPendingSession();

  // 打开结算弹窗，只显示"正在确认付款"，轮询服务器直到确认收款
  document.getElementById('checkout-form').classList.add('hidden');
  document.getElementById('checkout-success').classList.add('hidden');
  const confirmingEl = document.getElementById('checkout-confirming');
  confirmingEl.classList.remove('hidden');
  document.getElementById('confirming-slow').classList.add('hidden');
  document.getElementById('modal-checkout').classList.remove('hidden');

  const deadline = Date.now() + 45000;
  let result = null;
  while (Date.now() < deadline) {
    try {
      const resp = await fetch('/api/order-status?session_id=' + encodeURIComponent(sessionId), { cache: 'no-store' });
      if (resp.ok) {
        result = await resp.json();
        if (result.paid || result.status === 'expired' || result.status === 'payment_failed' || result.status === 'cancelled') break;
      } else if (resp.status === 404 || resp.status === 400) {
        break;
      }
    } catch (err) { /* 网络瞬断：继续重试 */ }
    await new Promise(r => setTimeout(r, 2000));
  }

  confirmingEl.classList.add('hidden');
  if (result && result.paid) {
    showPaidReceipt(result);
  } else if (result && (result.status === 'expired' || result.status === 'payment_failed' || result.status === 'cancelled')) {
    document.getElementById('modal-checkout').classList.add('hidden');
    showSiteNotice(L.orderExpiredMsg, 'warn');
  } else {
    // 45 秒还没确认：不要谎称失败也不要谎称成功，把订单号展示出来
    confirmingEl.classList.remove('hidden');
    document.getElementById('confirming-spinner').classList.add('hidden');
    document.getElementById('confirming-slow').classList.remove('hidden');
    document.getElementById('confirming-order-id').innerText = (result && result.order && result.order.id) ? result.order.id : '';
  }
}

function showPaidReceipt(result) {
  const o = result.order;
  lastReceipt = {
    orderId: o.id,
    name: `${o.first_name || ''} ${o.last_name || ''}`.trim(),
    email: o.email,
    address: o.address, address2: o.address2 || '', city: o.city, state: o.state, zip: o.zip,
    items: (result.items || []).map(it => ({ ...it, unit_price: Number(it.unit_price) })),
    subtotal: o.subtotal, tax: o.tax, shippingCost: o.shipping_cost, total: o.total,
    taxRate: (result.taxRate !== null && result.taxRate !== undefined) ? result.taxRate : siteTaxRate,
    manualShipping: !!o.needs_manual_shipping,
    freeShippingApplied: !!o.freeShippingApplied,
    carrier: o.shipping_carrier || null,
    service: o.shipping_service || null,
    hasFurniture: false,
    shipPromiseHours: result.shipPromiseHours
  };
  document.getElementById('checkout-form').classList.add('hidden');
  document.getElementById('checkout-success').classList.remove('hidden');
  document.getElementById('success-cust-name').innerText = lastReceipt.name;
  const orderIdEl = document.getElementById('success-order-id');
  if (orderIdEl) orderIdEl.innerText = o.id;
  renderOrderReceipt();
  // 付款已确认：现在才清空购物袋
  cart = [];
  cartStockStatus = {};
  selectedShippingRate = null;
  currentShippoShipmentId = null;
  currentShippingParcel = null;
  addressValidationFailed = false;
  clearPersistedCart();
  updateCartUI();
  // 库存已经变了，刷新一次商品数据让页面显示最新库存
  fetchProductsIndependentJoin().then(d => { if (d) { window.productsData = d; renderPage(); } });
}

// --- 穿戴甲尺码对照弹窗：行业标准参考值 + 商家自定义覆盖，mm/in 双向换算 ---
function openSizeModal(id) {
  const item = window.productsData.nails.find(n => n.id === id);
  if (!item) return;
  currentSizeGuideProductId = id;

  const titleEl = document.getElementById('size-modal-title');
  const noteEl = document.getElementById('size-modal-note');
  const sizeGuideLabel = (i18n[currentLang] && i18n[currentLang].sizeGuide) ? i18n[currentLang].sizeGuide : 'Size Guide';
  if (titleEl) titleEl.innerText = `${item.title} — ${sizeGuideLabel}`;

  const hasCustom = item.sizeChart && Object.keys(item.sizeChart).length > 0;
  if (noteEl) {
    noteEl.innerText = hasCustom
      ? (currentLang === 'zh' ? '含商家自定义尺寸，未特别标注的沿用行业标准参考值' : 'Includes seller-provided sizes; unmarked values use industry standard')
      : (currentLang === 'zh' ? '行业标准参考尺寸，具体以到手实物为准' : 'Industry standard reference sizes');
  }

  renderSizeModalContent('mm');
  const btnMm = document.getElementById('size-btn-mm');
  const btnIn = document.getElementById('size-btn-in');
  if (btnMm) btnMm.className = "px-3 py-1 rounded-md bg-stone-900 text-white text-xs font-semibold transition-all";
  if (btnIn) btnIn.className = "px-3 py-1 rounded-md text-stone-600 hover:text-stone-900 text-xs font-semibold transition-all";

  document.getElementById('modal-size')?.classList.remove('hidden');
}

function closeSizeModal() {
  document.getElementById('modal-size')?.classList.add('hidden');
  currentSizeGuideProductId = null;
}

function switchSizeUnit(unit) {
  const btnMm = document.getElementById('size-btn-mm');
  const btnIn = document.getElementById('size-btn-in');
  if (unit === 'in') {
    btnIn.className = "px-3 py-1 rounded-md bg-stone-900 text-white text-xs font-semibold transition-all";
    btnMm.className = "px-3 py-1 rounded-md text-stone-600 hover:text-stone-900 text-xs font-semibold transition-all";
  } else {
    btnMm.className = "px-3 py-1 rounded-md bg-stone-900 text-white text-xs font-semibold transition-all";
    btnIn.className = "px-3 py-1 rounded-md text-stone-600 hover:text-stone-900 text-xs font-semibold transition-all";
  }
  renderSizeModalContent(unit);
}

function renderSizeModalContent(unit) {
  const item = window.productsData.nails.find(n => n.id === currentSizeGuideProductId);
  const tbody = document.getElementById('size-modal-table-body');
  if (!item || !tbody) return;

  const sizes = (Array.isArray(item.sizes) && item.sizes.length > 0) ? item.sizes : Object.keys(NAIL_STANDARD_SIZE_CHART);
  const currentSize = activeSelections[item.id]?.size || '';
  const customChart = item.sizeChart || {};

  tbody.innerHTML = sizes.map(sizeKey => {
    const standardRow = NAIL_STANDARD_SIZE_CHART[sizeKey] || {};
    const customRow = customChart[sizeKey] || {};
    const isActive = sizeKey === currentSize;

    const cells = NAIL_SIZE_FINGERS.map(finger => {
      const hasCustomVal = customRow[finger] !== undefined && customRow[finger] !== null && customRow[finger] !== '';
      const mmVal = hasCustomVal ? parseFloat(customRow[finger]) : (standardRow[finger] !== undefined ? standardRow[finger] : null);

      if (mmVal === null || isNaN(mmVal)) {
        return `<td class="text-center py-1.5 px-1 text-stone-300">—</td>`;
      }
      const display = unit === 'in' ? (mmVal / 25.4).toFixed(2) : mmVal.toFixed(1);
      return `<td class="text-center py-1.5 px-1 ${hasCustomVal ? 'font-bold text-amber-800' : 'text-stone-700'}">${display}</td>`;
    }).join('');

    return `
      <tr class="border-t border-stone-100 ${isActive ? 'bg-amber-50' : ''}">
        <td class="py-1.5 pr-2 font-bold ${isActive ? 'text-amber-800' : 'text-stone-800'}">${sizeKey}${isActive ? ' ✓' : ''}</td>
        ${cells}
      </tr>
    `;
  }).join('');
}

// 弹窗关闭方式统一：右上角固定的 X、点空白处、手机/电脑键盘 Esc 都能关（最上层的先关）
document.addEventListener('keydown', function (e) {
  if (e.key !== 'Escape') return;
  const order = [
    ['modal-policy', closePolicyModal],
    ['modal-size', function () { if (typeof closeSizeModal === 'function') closeSizeModal(); }],
    ['modal-dimensions', function () { if (typeof closeDimensionsModal === 'function') closeDimensionsModal(); }],
    ['modal-checkout', closeCheckoutModal]
  ];
  for (let i = 0; i < order.length; i++) {
    const el = document.getElementById(order[i][0]);
    if (el && !el.classList.contains('hidden')) { order[i][1](); break; }
  }
});


// ===== 输入诊断（仅排查手机输入问题用）=====
// 只有网址带 ?debuginput=1 时才启用，平时完全不运行。启用后在屏幕底部显示街道输入框收到的每个
// 输入事件（按键、输入法事件、输入框内容的每次变化；空格用 · 表示），以及是否有脚本改写了输入框内容。
(function () {
  try {
    if (!/[?&]debuginput=1\b/.test(location.search)) return;
    const box = document.createElement('pre');
    box.style.cssText = 'position:fixed;left:0;right:0;bottom:0;max-height:34vh;overflow:auto;margin:0;padding:6px 8px;background:rgba(0,0,0,.86);color:#9f9;font:10px/1.3 monospace;z-index:99999;white-space:pre-wrap;pointer-events:none';
    document.body.appendChild(box);
    const lines = [];
    const pinned = []; // 监听器注册 / preventDefault 拦截记录：固定显示在面板顶部，不会被后面的日志挤掉
    const render = () => { box.textContent = (pinned.length ? '== 脚本记录（固定）==\n' + pinned.join('\n') + '\n== 事件时间线 ==\n' : '') + lines.join('\n'); box.scrollTop = box.scrollHeight; };
    const show = (s) => { lines.push(s); if (lines.length > 40) lines.shift(); render(); };
    const pin = (s) => { if (pinned.length < 14) { pinned.push(s.length > 260 ? s.slice(0, 260) + '…' : s); render(); } };
    const vis = (v) => String(v).replace(/ /g, '·');
    const t0 = Date.now();
    const stamp = () => String(Date.now() - t0).padStart(6, ' ');
    const watched = ['cust-address', 'cust-address2', 'cust-city'];
    ['keydown', 'beforeinput', 'input', 'compositionstart', 'compositionend', 'focusout'].forEach(type => {
      document.addEventListener(type, (e) => {
        const el = e.target;
        if (!el || !watched.includes(el.id)) return;
        let extra = '';
        if (type === 'keydown') extra = `key=${JSON.stringify(e.key)} code=${e.keyCode}`;
        if (type === 'beforeinput' || type === 'input') extra = `inputType=${e.inputType} data=${JSON.stringify(e.data)} composing=${e.isComposing}`;
        show(`${stamp()} ${type.padEnd(16)} ${extra} prevented=${e.defaultPrevented} value="${vis(el.value)}"`);
      }, true);
    });
    // 记录脚本对输入框 value 的改写（正常打字不会触发，只有 JS 主动赋值才会）
    const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    Object.defineProperty(HTMLInputElement.prototype, 'value', {
      configurable: true,
      get() { return desc.get.call(this); },
      set(v) {
        if (watched.includes(this.id)) show(`${stamp()} !! SCRIPT SET value="${vis(v)}" ${(new Error().stack || '').split('\n').slice(2, 4).join(' | ').replace(/\s+/g, ' ')}`);
        desc.set.call(this, v);
      }
    });
    window.__dbgLog = (s) => show(`${stamp()} ${s}`);
    // 焦点变化、光标变化、结算弹窗里的页面改动（合并成每 150ms 一条，避免刷屏）
    ['focusin', 'focusout'].forEach(type => document.addEventListener(type, (e) => {
      show(`${stamp()} ${type.padEnd(16)} #${e.target && (e.target.id || e.target.nodeName)}`);
    }, true));
    let lastSel = '';
    document.addEventListener('selectionchange', () => {
      const a = document.activeElement;
      if (!a || !watched.includes(a.id)) return;
      const s = `sel=${a.selectionStart}-${a.selectionEnd}`;
      if (s !== lastSel) { lastSel = s; show(`${stamp()} selectionchange   #${a.id} ${s}`); }
    });
    try {
      let muts = 0, mutTargets = {}, mutTimer = null;
      const mo = new MutationObserver((list) => {
        list.forEach(m => { muts++; const t = m.target.id || m.target.nodeName; mutTargets[t] = (mutTargets[t] || 0) + 1; });
        if (!mutTimer) mutTimer = setTimeout(() => {
          show(`${stamp()} DOM 改动 x${muts}: ${Object.entries(mutTargets).slice(0, 5).map(([k, v]) => k + '×' + v).join(', ')}`);
          muts = 0; mutTargets = {}; mutTimer = null;
        }, 150);
      });
      const root = document.getElementById('modal-checkout');
      if (root) mo.observe(root, { childList: true, subtree: true, attributes: true, characterData: true });
    } catch (e) {}
    // keydown 之后再读一次 defaultPrevented：捕获阶段当场读到的值，后运行的脚本还没来得及拦截
    document.addEventListener('keydown', (e) => {
      if (!e.target || !watched.includes(e.target.id)) return;
      setTimeout(() => { if (e.key === ' ') show(`${stamp()}   └ 空格 keydown 处理完后 prevented=${e.defaultPrevented}`); }, 0);
    }, true);
    // 把页面最早期记录的"谁注册了键盘监听 / 谁拦截了按键"实时打印出来
    let shownDbg = 0;
    const flushDbg = () => { const b = window.__dbg || []; while (shownDbg < b.length) pin(`${stamp()} ${b[shownDbg++]}`); };
    flushDbg(); setInterval(flushDbg, 200);
    show('诊断已开启：请在街道输入框里输入 "400 S Monroe St"（单词之间可以停顿一下），然后截图');
  } catch (e) { /* 诊断失败不影响页面 */ }
})();
