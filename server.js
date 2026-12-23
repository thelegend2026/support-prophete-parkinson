const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const file = path.join(__dirname, 'index.html');
const COOKIE = 'onemarkinson_access';
const SESSION_SECONDS = 12 * 60 * 60;
const attempts = new Map();

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...headers
  });
  res.end(body);
}

function loginPage(message = '') {
  return `<!doctype html>
<html lang="ht"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Aksè prive — Support Prophete Markinson</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:22px;background:radial-gradient(ellipse at 50% 0,#163b69,#071326 65%);font-family:Arial,sans-serif;color:#f4f8ff}
.panel{width:min(100%,410px);padding:34px 26px;border:1px solid #ffffff25;border-radius:25px;background:#ffffff12;backdrop-filter:blur(22px);box-shadow:0 24px 80px #0008;text-align:center}
.lock{font-size:38px;margin-bottom:12px}.eyebrow{color:#9fcaff;font-size:12px;letter-spacing:2px;text-transform:uppercase}
h1{font-size:25px;margin:12px 0}.desc{color:#c2d0e2;line-height:1.6;font-size:14px}
input{width:100%;margin:18px 0 12px;padding:16px;border-radius:13px;border:1px solid #ffffff35;background:#071426;color:white;font-size:16px;outline:none}
button{width:100%;padding:15px;border:0;border-radius:13px;background:linear-gradient(100deg,#168cff,#55b5ff);color:#04152a;font-size:15px;font-weight:800;cursor:pointer}
.error{color:#ffb2b2;font-size:13px;min-height:18px;margin:0 0 10px}
</style></head><body><main class="panel"><div class="lock">🔐</div><div class="eyebrow">Aksè prive</div><h1>Support Prophete Markinson</h1><p class="desc">Sit sa a poko ouvri pou piblik la. Antre modpas otorizasyon an pou kontinye.</p><form method="POST" action="/login"><input type="password" name="password" placeholder="Antre modpas la" autocomplete="current-password" required autofocus><div class="error">${message}</div><button type="submit">ANTRE SOU SIT LA</button></form></main></body></html>`;
}

function validSession(req) {
  const raw = req.headers.cookie || '';
  const match = raw.match(new RegExp('(?:^|;\\s*)' + COOKIE + '=([^;]+)'));
  if (!match) return false;
  const parts = decodeURIComponent(match[1]).split('.');
  if (parts.length !== 2) return false;
  const [payload, signature] = parts;
  const expected = crypto.createHmac('sha256', process.env.SITE_AUTH_SECRET || '').update(payload).digest('hex');
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const session = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return Number.isFinite(session.exp) && session.exp > Math.floor(Date.now() / 1000);
  } catch { return false; }
}

function secureCookie(req) {
  return String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https' ? '; Secure' : '';
}

async function readBody(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 4096) throw new Error('Request too large');
  }
  return new URLSearchParams(body);
}

const server = http.createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;

  if (pathname === '/health') {
    res.writeHead(200, {'content-type':'text/plain'});
    return res.end('ok');
  }

  const locked = process.env.SITE_LOCK_ENABLED === 'true';
  if (!locked) {
    if (pathname === '/login' || pathname === '/logout') {
      res.writeHead(303, { Location: '/' });
      return res.end();
    }
    return fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(500); return res.end('Unable to load site'); }
      res.writeHead(200, {'content-type':'text/html; charset=utf-8','cache-control':'no-cache'});
      res.end(data);
    });
  }

  if (!process.env.SITE_PASSWORD_HASH || !process.env.SITE_AUTH_SECRET) {
    return send(res, 503, 'Site access protection is not configured.');
  }

  if (pathname === '/logout' && req.method === 'POST') {
    res.writeHead(303, {Location:'/login', 'Set-Cookie': COOKIE + '=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' + secureCookie(req)});
    return res.end();
  }

  if (pathname === '/login' && req.method === 'POST') {
    let form;
    try { form = await readBody(req); } catch { return send(res, 413, loginPage('Demann nan twò gwo.')); }
    const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const record = attempts.get(ip) || {count:0, until:0};
    if (record.until > now) return send(res, 429, loginPage('Twòp tantativ. Tann kèk minit epi eseye ankò.'));
    const stored = process.env.SITE_PASSWORD_HASH.split(':');
    const supplied = crypto.scryptSync(String(form.get('password') || ''), Buffer.from(stored[0] || '', 'hex'), 64);
    const expected = Buffer.from(stored[1] || '', 'hex');
    const good = expected.length === supplied.length && crypto.timingSafeEqual(expected, supplied);
    if (!good) {
      record.count += 1;
      if (record.count >= 5) { record.count = 0; record.until = now + 5 * 60 * 1000; }
      attempts.set(ip, record);
      return send(res, 401, loginPage('Modpas la pa kòrèk. Eseye ankò.'));
    }
    attempts.delete(ip);
    const payload = Buffer.from(JSON.stringify({exp: Math.floor(now / 1000) + SESSION_SECONDS})).toString('base64url');
    const signature = crypto.createHmac('sha256', process.env.SITE_AUTH_SECRET).update(payload).digest('hex');
    res.writeHead(303, {Location:'/', 'Set-Cookie': COOKIE + '=' + payload + '.' + signature + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' + SESSION_SECONDS + secureCookie(req)});
    return res.end();
  }

  if (pathname === '/login' && req.method === 'GET') {
    return send(res, 200, loginPage());
  }

  if (!validSession(req)) {
    res.writeHead(303, {Location:'/login'});
    return res.end();
  }

  if (pathname === '/' || pathname === '/index.html') {
    return fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(500); return res.end('Unable to load site'); }
      res.writeHead(200, {'content-type':'text/html; charset=utf-8','cache-control':'no-store'});
      res.end(data);
    });
  }

  res.writeHead(404, {'content-type':'text/plain'});
  res.end('Not found');
});

server.listen(Number(process.env.PORT) || 3000, '0.0.0.0');
