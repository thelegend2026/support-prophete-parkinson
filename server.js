const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const file = path.join(__dirname, 'index.html');
// Seuls ces fichiers sont servis, en plus de la page elle-même.
const ASSETS = {
  'site.css': 'text/css; charset=utf-8', 'site.js': 'text/javascript; charset=utf-8', 'archivo.woff2': 'font/woff2',
  'markinson.webp': 'image/webp', 'markinson-620.webp': 'image/webp', 'moncash.webp': 'image/webp', 'partage.jpg': 'image/jpeg', 'favicon.svg': 'image/svg+xml'
};
const PAGE_HEADERS = {
  'content-type': 'text/html; charset=utf-8', 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin',
  'content-security-policy': "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
};

function sendAsset(name, res) {
  if (!Object.hasOwn(ASSETS, name)) { res.writeHead(404, {'content-type':'text/plain'}); return res.end('Not found'); }
  fs.readFile(path.join(__dirname, 'assets', name), (err, data) => {
    if (err) { res.writeHead(404, {'content-type':'text/plain'}); return res.end('Not found'); }
    res.writeHead(200, {'content-type': ASSETS[name], 'x-content-type-options': 'nosniff', 'cache-control': /^site\./.test(name) ? 'no-cache' : 'public, max-age=604800'});
    res.end(data);
  });
}

function sendPage(req, res, cache) {
  fs.readFile(file, 'utf8', (err, html) => {
    if (err) { res.writeHead(500); return res.end('Unable to load site'); }
    // WhatsApp et Facebook exigent une adresse complète pour l'image de partage.
    const host = String(req.headers.host || '').replace(/[^a-zA-Z0-9.:-]/g, '');
    const origin = (secureCookie(req) ? 'https://' : 'http://') + host;
    res.writeHead(200, {...PAGE_HEADERS, 'cache-control': cache});
    res.end(html.replace('content="/assets/partage.jpg"', 'content="' + origin + '/assets/partage.jpg"'));
  });
}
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
<title>Aksè prive | Sipò Pwofèt Markinson</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:22px;background:#E8D2EC;font-family:system-ui,Arial,sans-serif;color:#15101A}
.panel{width:min(100%,420px);padding:32px 28px;border-radius:14px;background:#15101A;color:#fff}
h1{font-size:27px;line-height:1.15;margin:0 0 12px}.desc{color:#CFC3D5;line-height:1.55;margin:0}
input{width:100%;margin:20px 0 10px;padding:14px;border-radius:8px;border:1.5px solid #8B7D93;background:none;color:#fff;font-size:16px}
button{width:100%;padding:15px;border:0;border-radius:8px;background:#C68FCE;color:#15101A;font-size:17px;font-weight:700;cursor:pointer}:focus-visible{outline:3px solid #fff;outline-offset:2px}
.error{color:#FFB9B3;min-height:22px;margin:0 0 8px}
</style></head><body><main class="panel"><h1>Sipò Pwofèt Markinson</h1><p class="desc">Sit sa a poko ouvri pou piblik la. Antre modpas otorizasyon an pou kontinye.</p><form method="POST" action="/login"><input type="password" name="password" placeholder="Modpas" aria-label="Modpas" autocomplete="current-password" required autofocus><div class="error">${message}</div><button type="submit">Antre sou sit la</button></form></main></body></html>`;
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
    if (pathname.startsWith('/assets/')) return sendAsset(pathname.slice(8), res);
    if (pathname === '/' || pathname === '/index.html') return sendPage(req, res, 'no-cache');
    res.writeHead(303, { Location: '/' });
    return res.end();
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

  if (pathname.startsWith('/assets/')) return sendAsset(pathname.slice(8), res);
  if (pathname === '/' || pathname === '/index.html') return sendPage(req, res, 'no-store');

  res.writeHead(404, {'content-type':'text/plain'});
  res.end('Not found');
});

server.listen(Number(process.env.PORT) || 3000, '0.0.0.0');
