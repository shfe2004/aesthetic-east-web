// /api/notify-order.js
// Vercel Serverless Function —— 顾客完成下单流程（js/app.js 的 processPayment() 里，
// create_order_with_stock_check 这个 RPC 成功、订单正式写进数据库之后）调用一次，
// 把订单详情分别推送到 Telegram 和 Bark（iOS 推送 App），方便 Tommy 第一时间在手机上看到。
//
// 【重要】当前网站还没接入真实支付网关（Stripe/PayPal），"完成支付"目前是模拟的——
// 这个通知会在顾客走完下单表单、库存扣减成功的那一刻触发，不是真的"收到一笔付款"。
// 等以后接入真实支付，应该把触发点挪到真实支付成功的回调里（到时候需要再调整一次）。
//
// 为什么这里要用"服务角色密钥"（SUPABASE_SERVICE_ROLE_KEY），而不是像其它接口那样用
// anon key：下单的顾客没有登录，不是管理员，没有能读 orders 表的权限（orders 表的读取
// 权限只开放给登录管理员，见 sql/enable_real_admin_auth.sql）。为了避免"直接相信前端传
// 过来的订单内容"（万一有人伪造订单号和金额来刷 Tommy 的手机通知），这个接口只接收一个
// 订单号，真正的订单详情由服务器自己拿着服务角色密钥去数据库里查，不采信前端传来的其它字段。
//
// 服务角色密钥权限很大（能绕过所有 RLS 读写任何表），只能放在这个服务器函数里、只在 Vercel
// 项目的环境变量里配置，绝对不能出现在前端代码或浏览器能看到的任何地方。
//
// 防重复通知：用一条"仅当 notified_at 还是空的时候才把它设成现在"的原子更新语句来"认领"
// 这次通知资格——同一个订单号不管被调用几次（顾客网络重试、有人刻意重复调用……），
// 数据库能保证这条更新最多只对其中一次调用生效，Tommy 不会收到重复的推送。
//
// 部署前需要在 Vercel 项目的 Settings -> Environment Variables 里添加：
//   SUPABASE_URL                = 你 Supabase 项目的 URL（已经配置过，复用同一个值）
//   SUPABASE_SERVICE_ROLE_KEY   = Supabase 项目设置 -> API -> service_role key
//                                  （不是 anon key！这个密钥权限很大，只填在这里，
//                                  不要跟 anon key 搞混，也不要用在任何前端代码里）
//   TELEGRAM_BOT_TOKEN          = 跟 @BotFather 申请机器人拿到的 token（选填，不填就跳过 Telegram）
//   TELEGRAM_CHAT_ID            = 你自己跟机器人对话的 chat id（选填，同上）
//   BARK_DEVICE_KEY             = Bark App 首页显示的推送地址里那一串设备 key（选填，不填就跳过 Bark）
//   BARK_SERVER_URL             = Bark 服务器地址（选填，不填默认用官方 https://api.day.app，
//                                  如果你自己搭了 Bark 服务器才需要填这个）
// 加完记得去 Vercel 项目里点一次 "Redeploy"。

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    // 安静失败：通知功能没配置好，不应该影响顾客已经成功走完的下单流程
    res.status(200).json({ skipped: '服务器还没配置 SUPABASE_SERVICE_ROLE_KEY，无法发送订单通知。' });
    return;
  }

  const orderId = typeof (req.body && req.body.orderId) === 'string' ? req.body.orderId.trim() : '';
  if (!orderId) {
    res.status(400).json({ error: 'missing orderId' });
    return;
  }

  const sbHeaders = {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    'Content-Type': 'application/json'
  };

  try {
    // 原子"认领"这次通知资格：只有 notified_at 还是 null 的那一次调用会真的更新成功并
    // 拿到返回的订单行；已经通知过的订单（或根本不存在的订单号）这里会返回空数组，
    // 直接安静结束，不发送任何通知。
    const claimRes = await fetch(
      `${supabaseUrl}/rest/v1/orders?id=eq.${encodeURIComponent(orderId)}&notified_at=is.null`,
      {
        method: 'PATCH',
        headers: { ...sbHeaders, Prefer: 'return=representation' },
        body: JSON.stringify({ notified_at: new Date().toISOString() })
      }
    );
    if (!claimRes.ok) {
      throw new Error(`claim order failed: HTTP ${claimRes.status} ${await claimRes.text()}`);
    }
    const claimedOrders = await claimRes.json();
    if (!claimedOrders || claimedOrders.length === 0) {
      // 订单不存在，或者已经被通知过了——两种情况都不是错误，安静结束
      res.status(204).end();
      return;
    }
    const order = claimedOrders[0];

    const itemsRes = await fetch(
      `${supabaseUrl}/rest/v1/order_items?order_id=eq.${encodeURIComponent(orderId)}&select=*`,
      { headers: sbHeaders }
    );
    const items = itemsRes.ok ? await itemsRes.json() : [];

    const message = buildOrderMessage(order, items);

    // Telegram 和 Bark 两边独立发送，一边失败不影响另一边；都是"尽力而为"，
    // 哪怕两边都没配置好/都发送失败，也不应该让这个接口返回错误——订单本身已经下单成功了，
    // 通知只是锦上添花，不是下单流程的必要环节。
    const results = await Promise.allSettled([
      sendTelegramMessage(message.telegramText),
      sendBarkPush(message.title, message.barkBody)
    ]);
    results.forEach((r, i) => {
      if (r.status === 'rejected') {
        console.error(`订单通知发送失败 (${i === 0 ? 'Telegram' : 'Bark'}):`, r.reason);
      }
    });

    res.status(204).end();
  } catch (err) {
    console.error('订单通知流程出现异常:', err);
    // 同样安静失败——这个接口的失败不应该让顾客看到任何错误（它是下单成功之后才调用的）
    res.status(200).json({ error: 'failed to send order notification' });
  }
}

// 把订单 + 明细拼成通知文案。Telegram 用 Markdown 格式（允许多行、加粗），
// Bark 的推送正文是纯文本（App 通知横幅本来也显示不了太多格式），两边内容基本一致，
// 只是排版略有不同。
function buildOrderMessage(order, items) {
  const customerName = `${order.first_name || ''} ${order.last_name || ''}`.trim() || '(未填写姓名)';
  const addressLine = [order.address, order.address2, order.city, order.state, order.zip]
    .filter(Boolean)
    .join(', ');
  const itemLines = (items || []).map(it => {
    const variant = [it.variant_shape, it.variant_size].filter(Boolean).join(' / ');
    return `• ${it.title || it.product_id} x${it.qty}${variant ? `（${variant}）` : ''} - $${Number(it.unit_price || 0).toFixed(2)}`;
  }).join('\n') || '(没有读到商品明细)';

  const shippingLine = order.needs_manual_shipping
    ? '含古董家具，运费需人工核算'
    : `${order.shipping_carrier || ''} ${order.shipping_service || ''}`.trim() || '(未选择快递方式)';

  const title = `🛒 新订单 ${order.id}`;
  const bodyLines = [
    `👤 ${customerName}  📞 ${order.phone || '(无)'}`,
    `📧 ${order.email || '(无)'}`,
    `📍 ${addressLine || '(无地址)'}`,
    '',
    '商品:',
    itemLines,
    '',
    `小计 $${Number(order.subtotal || 0).toFixed(2)}  税费 $${Number(order.tax || 0).toFixed(2)}  运费 $${Number(order.shipping_cost || 0).toFixed(2)}`,
    `总计: $${Number(order.total || 0).toFixed(2)}`,
    `快递: ${shippingLine}`,
    '',
    '⚠️ 当前为模拟支付（测试模式），不是真实收款确认。'
  ];
  const body = bodyLines.join('\n');

  return {
    title,
    telegramText: `*${escapeMarkdown(title)}*\n${escapeMarkdown(body)}`,
    barkBody: body
  };
}

// Telegram 的 Markdown 格式对 _ * [ ] ( ) ~ ` > # + - = | { } . ! 这些字符有特殊含义，
// 订单里的姓名/地址/商品名完全可能包含这些字符（比如地址里的句点、商品名里的括号），
// 不转义的话会导致 Telegram 直接拒绝发送（格式解析失败）或者显示错乱。
function escapeMarkdown(text) {
  return String(text).replace(/([_*[\]()~`>#+\-=|{}.!])/g, '\\$1');
}

async function sendTelegramMessage(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return; // 没配置就跳过，不是错误

  const resp = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'MarkdownV2' })
  });
  if (!resp.ok) {
    throw new Error(`Telegram API HTTP ${resp.status}: ${await resp.text()}`);
  }
}

async function sendBarkPush(title, body) {
  const deviceKey = process.env.BARK_DEVICE_KEY;
  if (!deviceKey) return; // 没配置就跳过，不是错误
  const server = (process.env.BARK_SERVER_URL || 'https://api.day.app').replace(/\/+$/, '');

  // 用 POST + JSON body（Bark 官方支持这种调用方式），而不是把标题/正文拼进 URL 里——
  // 订单商品一多，正文会带不少换行和文字，拼进 URL 容易接近甚至超出 URL 长度上限，
  // POST 方式没有这个顾虑。
  const resp = await fetch(`${server}/push`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ device_key: deviceKey, title, body, group: 'orders', sound: 'bell' })
  });
  if (!resp.ok) {
    throw new Error(`Bark API HTTP ${resp.status}: ${await resp.text()}`);
  }
}
