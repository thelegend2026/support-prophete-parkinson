const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const file = path.join(__dirname, 'index.html');
const server = http.createServer((req, res) => {
  if (req.url === '/health') { res.writeHead(200, {'content-type':'text/plain'}); return res.end('ok'); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(500); return res.end('Unable to load site'); }
    res.writeHead(200, {'content-type':'text/html; charset=utf-8','cache-control':'no-cache'});
    res.end(data);
  });
});
server.listen(Number(process.env.PORT) || 3000, '0.0.0.0');
