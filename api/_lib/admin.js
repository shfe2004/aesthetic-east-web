// /api/_lib/admin.js
// 校验"这个请求来自已登录、且有指定权限的后台管理员"。
// 做法：拿浏览器带来的 Supabase access token 去问 Supabase 它是谁，再用同一个 token 调用数据库里
// 的 admin_has_permission(权限名)（超级管理员自动拥有全部权限）。不信任浏览器自己说的任何身份信息。
// 需要环境变量 SUPABASE_URL、SUPABASE_ANON_KEY（create-shipping-label 已经在用）。

export async function requireAdmin(req, res, permission) {
  const url = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const anon = process.env.SUPABASE_ANON_KEY;
  if (!url || !anon) {
    res.status(500).json({ error: '服务器还没配置 SUPABASE_URL / SUPABASE_ANON_KEY。' });
    return null;
  }
  const auth = String((req.headers && (req.headers.authorization || req.headers.Authorization)) || '');
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) { res.status(401).json({ error: '请先登录后台。' }); return null; }

  let user;
  try {
    const r = await fetch(`${url}/auth/v1/user`, { headers: { apikey: anon, Authorization: `Bearer ${token}` } });
    if (!r.ok) { res.status(401).json({ error: '登录已失效，请重新登录后台。' }); return null; }
    user = await r.json();
  } catch (err) {
    res.status(502).json({ error: '无法验证登录状态，请稍后再试。' });
    return null;
  }
  if (!user || !user.id) { res.status(401).json({ error: '登录已失效，请重新登录后台。' }); return null; }

  if (permission) {
    try {
      const r = await fetch(`${url}/rest/v1/rpc/admin_has_permission`, {
        method: 'POST',
        headers: { apikey: anon, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ perm_key: permission })
      });
      const allowed = r.ok ? await r.json() : false;
      if (allowed !== true) { res.status(403).json({ error: '你的账号没有这项操作的权限。' }); return null; }
    } catch (err) {
      res.status(502).json({ error: '无法验证权限，请稍后再试。' });
      return null;
    }
  }
  return { user, token };
}
