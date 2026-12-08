'use strict';
// Pareamento: descoberta de rede, QR code e página local de pareamento.
const os = require('os');
const fs = require('fs');
const path = require('path');
const dgram = require('dgram');
const { exec } = require('child_process');
const QRCode = require('qrcode-terminal/vendor/QRCode');
const QRErrorCorrectLevel = require('qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel');
const { PORT, TOKEN, DATA_DIR } = require('./config');
const { isLan, isPairingAddress, escapeHtml } = require('./netutils');

let routeIp = null;
function detectRoute() {
  try {
    const sock = dgram.createSocket('udp4');
    sock.on('error', () => { try { sock.close(); } catch {} });
    sock.connect(80, '1.1.1.1', () => { try { routeIp = sock.address().address; } catch {} try { sock.close(); } catch {} });
  } catch {}
}

function startRouteDetection() {
  detectRoute();
  setInterval(detectRoute, 10000);
}

const BAD = /mesh|vethernet|virtual|vmware|vbox|hyper-v|wsl|docker|tailscale|zerotier|bluetooth|loopback|vpn/i;
const rank = a => (/^192\.168\./.test(a) ? 0 : /^10\./.test(a) ? 1 : 2);
function lanIps() {
  const all = [];
  for (const [name, list] of Object.entries(os.networkInterfaces()))
    for (const i of list || [])
      if ((i.family === 'IPv4' || i.family === 4) && !i.internal && isLan(i.address)) all.push({ name, address: i.address, bad: BAD.test(name), route: i.address === routeIp });
  all.sort((x, y) => x.bad - y.bad || (y.route | 0) - (x.route | 0) || rank(x.address) - rank(y.address));
  // ip.txt (opcional): força um IP fixo, se a detecção errar
  try {
    const address = fs.readFileSync(path.join(DATA_DIR, 'ip.txt'), 'utf8').trim();
    if (isPairingAddress(address)) all.unshift({ name: 'IP personalizado', address, bad: false });
    else if (address) console.warn('[Rede] IP personalizado ignorado: informe um IPv4 válido.');
  } catch {}
  return all;
}
const linkFor = ip => `http://${ip}:${PORT}/?t=${TOKEN}`;

function qrSvg(value) {
  const qr = new QRCode(-1, QRErrorCorrectLevel.M);
  qr.addData(value);
  qr.make();
  const quietZone = 4;
  const size = qr.getModuleCount() + quietZone * 2;
  const cells = [];
  for (let row = 0; row < qr.getModuleCount(); row++) {
    for (let column = 0; column < qr.getModuleCount(); column++) {
      if (qr.isDark(row, column)) cells.push(`M${column + quietZone},${row + quietZone}h1v1h-1z`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="QR code para parear o celular" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${cells.join('')}" fill="#000"/></svg>`;
}

function pairPage(ips) {
  const main = linkFor(ips[0]?.address || 'localhost');
  const mainAddress = ips[0]?.address || '';
  const qr = qrSvg(main);
  const others = ips.slice(1).map(i => `<li style="margin:8px 0"><code style="color:#68dcca;word-break:break-all">${linkFor(i.address)}</code><br><small style="color:#9c9fc4">${escapeHtml(i.name)}</small></li>`).join('');
  return `<!doctype html><meta charset=utf-8><meta http-equiv="X-UA-Compatible" content="IE=edge"><meta name=viewport content="width=device-width,initial-scale=1"><title>Atalaia · Pareamento</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:linear-gradient(160deg,#1a1640,#0a0818 60%);color:#f3f4ff;font-family:'Segoe UI',system-ui,sans-serif;text-align:center">
<main style="max-width:440px;padding:20px"><h1 style="display:flex;align-items:center;justify-content:center;gap:12px;font-weight:800;letter-spacing:.06em;font-size:20px;color:#f3f4ff;margin:0 0 8px"><img src="/atalaia-mark.svg" width="46" height="46" alt="">ATALAIA ATIVO</h1>
<p style="color:#9c9fc4;line-height:1.5;font-size:13px">Aponte a câmera do celular (no mesmo Wi-Fi) ou abra o link abaixo.</p>
<div style="width:220px;height:220px;background:#fff;padding:12px;border-radius:14px;border:2px solid #5b6cff;display:inline-block;margin:14px 0">${qr}</div>
<p><code id=lk style="color:#68dcca;word-break:break-all;font-size:13px">${main}</code></p>
<p style="color:#9c9fc4;margin-top:18px;font-size:12px">IP incorreto? Informe o IPv4 do PC:</p>
<form action="/pareamento" method="get"><input id=ip name=ip value="${escapeHtml(mainAddress)}" inputmode=decimal autocomplete="off" aria-label="IPv4 do computador" style="font:inherit;font-size:16px;text-align:center;width:200px;padding:8px;border-radius:10px;border:1px solid #5b6cff;background:#151434;color:#f3f4ff"><button type=submit style="font:inherit;padding:8px 12px;border-radius:10px;border:1px solid #5b6cff;background:#151434;color:#f3f4ff">Atualizar QR</button></form>
${others ? `<p style="color:#9c9fc4;margin-top:20px;font-size:12px">Outros endereços:</p><ul style="list-style:none;padding:0;font-size:12px">${others}</ul>` : ''}
<p style="color:#9c9fc4;font-size:12px;margin-top:18px">Teste de rede:<br><code id=tt style="color:#68dcca;word-break:break-all">${linkFor(ips[0]?.address || 'localhost').replace('/?t=', '/teste?t=')}</code></p>
<p style="color:#9c9fc4;font-size:12px">Se não abrir no celular, abra a central do Atalaia no PC e clique em <b>Liberar firewall</b>.</p></main>
`;
}

function openPair() {
  if (!process.argv.includes('--abrir')) return;
  const u = `http://localhost:${PORT}/pareamento`;
  exec(process.platform === 'win32' ? `start "" "${u}"` : process.platform === 'darwin' ? `open "${u}"` : `xdg-open "${u}"`);
}

module.exports = { lanIps, pairPage, openPair, startRouteDetection };
