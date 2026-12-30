// Share only the built game on the local network while this window is open.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const QRCode = require('./vendor/QRCode');
const root = path.resolve(__dirname, '../../dist');
if (!fs.existsSync(path.join(root, 'index.html'))) {
  console.error('The built game is missing. Run npm install and npm run build first.');
  process.exit(1);
}
const rootReal = fs.realpathSync(root);
const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.glb':'model/gltf-binary','.gltf':'model/gltf+json','.bin':'application/octet-stream','.mp3':'audio/mpeg','.ogg':'audio/ogg','.wav':'audio/wav','.woff2':'font/woff2'};
function addresses() {
  return Object.entries(os.networkInterfaces()).flatMap(([name, entries]) =>
    (entries || []).filter(v => v.family === 'IPv4' && !v.internal && !v.address.startsWith('169.254.')).map(v => ({name, address:v.address})));
}
function qrSvg(text) {
  const qr = new QRCode(-1, 0);
  qr.addData(text); qr.make();
  const n = qr.getModuleCount(), quiet = 4, size = n + quiet * 2;
  let shapes = '';
  for (let y=0; y<n; y++) for (let x=0; x<n; x++) if (qr.isDark(y,x)) shapes += `<rect x="${x+quiet}" y="${y+quiet}" width="1" height="1"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}"><rect width="100%" height="100%" fill="white"/><g fill="black">${shapes}</g></svg>`;
}
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
const server=http.createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');
  if (!['GET','HEAD'].includes(req.method)) { res.writeHead(405).end(); return; }
  try {
    const u = new URL(req.url,'http://localhost');
    if (u.pathname === '/__connect') {
      if (!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) {res.writeHead(404).end();return;}
      const list=addresses().map(({name,address})=>{const url=`http://${address}:${server.address().port}/`;return `<section><h2>${escapeHtml(name)}</h2><p><a href="${url}">${url}</a></p>${qrSvg(url)}</section>`}).join('');
      res.setHeader('Content-Type','text/html; charset=utf-8');
      res.end(`<!doctype html><meta name="viewport" content="width=device-width"><title>Evolution on Wi-Fi</title><style>body{font:18px system-ui;background:#101c2d;color:white;margin:2rem}section{display:inline-block;background:#25364d;padding:1rem;margin:1rem;border-radius:1rem}svg{width:240px;max-width:100%;background:white}a{color:#9cecff}</style><h1>Play Evolution on Wi-Fi</h1><p>Connect the phone or tablet and this computer to the same local network. Scan a code or enter its address in the browser. Keep this window and the server open.</p><p>Internet is not needed. A network that blocks devices from seeing each other will not work.</p>${list || '<p>No local IPv4 network found. Connect this computer to Wi-Fi and reload.</p>'}`); return;
    }
    let pathname = decodeURIComponent(u.pathname);
    if (pathname.includes('\0') || pathname.includes('\\') || pathname.split('/').some(part=>part==='..')) throw Error('invalid path');
    if (pathname.endsWith('/')) pathname += 'index.html';
    const candidate=path.resolve(rootReal,'.'+pathname);
    const file=await fs.promises.realpath(candidate);
    if (file!==rootReal && !file.startsWith(rootReal+path.sep)) throw Error('outside game');
    const info=await fs.promises.stat(file);
    if (!info.isFile()) throw Error('not a file');
    res.setHeader('Content-Type',types[path.extname(file).toLowerCase()] || 'application/octet-stream');
    res.setHeader('Content-Length',info.size);
    if (req.method === 'HEAD') {res.end();return;}
    const stream=fs.createReadStream(file);stream.on('error',()=>res.destroy());stream.pipe(res);
  } catch { if(!res.headersSent)res.writeHead(404);res.end('Not found'); }
});
server.on('error', e=>{ console.error('Cannot start local server:',e.message);process.exitCode=1; });
const port=process.env.EVOLUTION_WIFI_PORT ? Number(process.env.EVOLUTION_WIFI_PORT) : 18743;
server.listen(port,'0.0.0.0',()=>{
  console.log('Evolution is running on your local network. Keep this window open.');
  for(const entry of addresses()) console.log(`  ${entry.name}: http://${entry.address}:${server.address().port}/`);
  console.log(`
On this computer open http://127.0.0.1:${server.address().port}/__connect for the QR code.`);
  if(process.env.EVOLUTION_WIFI_TEST !== '1' && process.platform==='win32') require('node:child_process').execFile('cmd.exe',['/d','/c','start','','http://127.0.0.1:'+server.address().port+'/__connect'],{windowsHide:true});
});
