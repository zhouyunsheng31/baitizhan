import { parseBlocks, groupQuestions } from './ocr.js';

const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra },
  });

const enc = new TextEncoder();

async function sha256(str) {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(str));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** 轻量口令散列：盐 + 服务端胡椒，两轮 SHA-256（Workers 免费额度下保持低 CPU） */
async function hashPassword(password, salt, pepper) {
  return sha256(await sha256(`${pepper}:${salt}:${password}`));
}

const b64url = (buf) => {
  const bytes = typeof buf === 'string' ? enc.encode(buf) : new Uint8Array(buf);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const fromB64url = (s) => {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

async function signToken(payload, secret) {
  const head = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify(payload));
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(`${head}.${body}`));
  return `${head}.${body}.${b64url(sig)}`;
}

async function verifyToken(token, secret) {
  if (!token || token.split('.').length !== 3) return null;
  const [head, body, sig] = token.split('.');
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const ok = await crypto.subtle.verify('HMAC', key, fromB64url(sig), enc.encode(`${head}.${body}`));
  if (!ok) return null;
  try {
    const payload = JSON.parse(new TextDecoder().decode(fromB64url(body)));
    if (!payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

function bearer(req) {
  const h = req.headers.get('authorization') || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
}

function normalizeName(name) {
  return String(name || '').trim().toLowerCase().replace(/\s+/g, '').slice(0, 24);
}

function validPassword(pw) {
  return typeof pw === 'string' && pw.length >= 6 && pw.length <= 72;
}

const DAY_MS = 86400000;

function ymd(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env, url);
      } catch (err) {
        console.error(err);
        return json({ ok: false, error: '服务器开小差了，请稍后再试', detail: String(err?.message || err) }, 500);
      }
    }

    // 开发环境本地预览时的简单健康检查
    if (url.pathname === '/healthz') return json({ ok: true, app: env.APP_NAME || 'baitizhan' });

    return env.ASSETS.fetch(request);
  },
};

async function handleApi(req, env, url) {
  const path = url.pathname;

  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS',
        'access-control-allow-headers': 'content-type,authorization',
      },
    });
  }

  const cors = { 'access-control-allow-origin': '*' };

  // ---------- 健康检查 ----------
  if (path === '/api/health') {
    return json({
      ok: true,
      ocr: Boolean(env.QIANFAN_API_KEY),
      model: env.OCR_MODEL || 'unlimited-ocr-2',
      storage: Boolean(env.KV),
    });
  }

  // ---------- OCR ----------
  if (path === '/api/ocr' && req.method === 'POST') {
    if (!env.QIANFAN_API_KEY) {
      return json({ ok: false, error: '服务端尚未配置 OCR 密钥（QIANFAN_API_KEY）' }, 500, cors);
    }

    let body;
    try {
      body = await req.json();
    } catch {
      return json({ ok: false, error: '请求格式不正确' }, 400, cors);
    }

    const dataUrl = String(body?.image || '');
    if (!/^data:image\/(png|jpe?g|webp|bmp);base64,/i.test(dataUrl)) {
      return json({ ok: false, error: '请上传图片文件（png / jpg / webp）' }, 400, cors);
    }
    if (dataUrl.length > 9_000_000) {
      return json({ ok: false, error: '图片过大，请压缩到 6MB 以内再上传' }, 413, cors);
    }

    // 简单的按 IP 日限额
    const ip = req.headers.get('cf-connecting-ip') || 'unknown';
    const day = ymd();
    const rkey = `r:${ip}:${day}`;
    try {
      const cur = Number((await env.KV.get(rkey)) || 0);
      if (cur >= 120) return json({ ok: false, error: '今日识别次数已达上限，明天再来吧' }, 429, cors);
      await env.KV.put(rkey, String(cur + 1), { expirationTtl: 90000 });
    } catch {
      /* KV 不可用时不阻断主流程 */
    }

    const started = Date.now();
    const prompt =
      '请识别图片中的全部文字，按阅读顺序输出版面块，格式：<BLOCK>类型[x1,y1,x2,y2]<FORK>文本，类型取值 title/text/formula/table/figure。只输出结果，不要解释。';

    const upstream = await fetch(env.OCR_ENDPOINT || 'https://qianfan.baidubce.com/v2/chat/completions', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.QIANFAN_API_KEY}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: env.OCR_MODEL || 'unlimited-ocr-2',
        temperature: 0.1,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image_url', image_url: { url: dataUrl } },
              { type: 'text', text: prompt },
            ],
          },
        ],
      }),
    });

    const rawText = await upstream.text();
    if (!upstream.ok) {
      console.error('ocr upstream', upstream.status, rawText.slice(0, 500));
      return json({ ok: false, error: '识别服务暂时不可用，请稍后再试' }, 502, cors);
    }

    let content = '';
    try {
      const data = JSON.parse(rawText);
      content = data?.choices?.[0]?.message?.content || '';
    } catch {
      return json({ ok: false, error: '识别结果解析失败' }, 502, cors);
    }

    const blocks = parseBlocks(content);
    const questions = groupQuestions(blocks);

    return json(
      {
        ok: true,
        model: env.OCR_MODEL || 'unlimited-ocr-2',
        ms: Date.now() - started,
        blocks,
        questions,
        usage: null,
      },
      200,
      cors
    );
  }

  // ---------- 注册 ----------
  if (path === '/api/auth/register' && req.method === 'POST') {
    if (!env.KV) return json({ ok: false, error: '云存储尚未配置，暂时无法注册' }, 500, cors);
    const body = await req.json().catch(() => ({}));
    const name = normalizeName(body?.name);
    const pw = body?.password;
    if (!name) return json({ ok: false, error: '请输入用户名' }, 400, cors);
    if (!validPassword(pw)) return json({ ok: false, error: '密码长度需在 6-72 位之间' }, 400, cors);

    const key = `u:${name}`;
    const existing = await env.KV.get(key);
    if (existing) return json({ ok: false, error: '该用户名已被注册' }, 409, cors);

    const salt = b64url(crypto.getRandomValues(new Uint8Array(16)));
    const pepper = env.AUTH_SECRET || 'baitizhan-dev-pepper';
    const hash = await hashPassword(pw, salt, pepper);
    const uid = b64url(crypto.getRandomValues(new Uint8Array(9)));

    await env.KV.put(key, JSON.stringify({ uid, name, salt, hash, createdAt: Date.now() }));
    await env.KV.put(`uid:${uid}`, JSON.stringify({ name }));

    const token = await signToken({ uid, name, exp: Date.now() + 30 * DAY_MS }, pepper);
    return json({ ok: true, token, user: { name, uid } }, 200, cors);
  }

  // ---------- 登录 ----------
  if (path === '/api/auth/login' && req.method === 'POST') {
    if (!env.KV) return json({ ok: false, error: '云存储尚未配置，暂时无法登录' }, 500, cors);
    const body = await req.json().catch(() => ({}));
    const name = normalizeName(body?.name);
    const pw = body?.password;
    if (!name || !pw) return json({ ok: false, error: '请输入用户名和密码' }, 400, cors);

    const record = await env.KV.get(`u:${name}`);
    if (!record) return json({ ok: false, error: '用户名或密码不正确' }, 401, cors);

    const user = JSON.parse(record);
    const pepper = env.AUTH_SECRET || 'baitizhan-dev-pepper';
    const hash = await hashPassword(pw, user.salt, pepper);
    if (hash !== user.hash) return json({ ok: false, error: '用户名或密码不正确' }, 401, cors);

    const token = await signToken({ uid: user.uid, name: user.name, exp: Date.now() + 30 * DAY_MS }, pepper);
    return json({ ok: true, token, user: { name: user.name, uid: user.uid } }, 200, cors);
  }

  // ---------- 当前用户 ----------
  if (path === '/api/auth/me' && req.method === 'GET') {
    const pepper = env.AUTH_SECRET || 'baitizhan-dev-pepper';
    const payload = await verifyToken(bearer(req), pepper);
    if (!payload) return json({ ok: false, error: '未登录' }, 401, cors);
    return json({ ok: true, user: { name: payload.name, uid: payload.uid } }, 200, cors);
  }

  // ---------- 数据同步 ----------
  if (path === '/api/sync') {
    const pepper = env.AUTH_SECRET || 'baitizhan-dev-pepper';
    const payload = await verifyToken(bearer(req), pepper);
    if (!payload) return json({ ok: false, error: '请先登录' }, 401, cors);
    if (!env.KV) return json({ ok: false, error: '云存储尚未配置' }, 500, cors);

    const key = `d:${payload.uid}`;

    if (req.method === 'GET') {
      const saved = await env.KV.get(key);
      return json({ ok: true, data: saved ? JSON.parse(saved) : null }, 200, cors);
    }

    if (req.method === 'PUT') {
      const text = await req.text();
      if (text.length > 2_000_000) return json({ ok: false, error: '数据体积过大' }, 413, cors);
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        return json({ ok: false, error: '数据格式不正确' }, 400, cors);
      }
      await env.KV.put(key, JSON.stringify(parsed));
      return json({ ok: true, savedAt: Date.now() }, 200, cors);
    }
  }

  return json({ ok: false, error: '接口不存在' }, 404, cors);
}
