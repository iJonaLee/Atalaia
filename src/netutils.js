'use strict';
// Utilitários de rede e HTTP sem estado, fáceis de testar.
const net = require('net');

// Remove o escopo IPv6 (%eth0) e normaliza para minúsculas antes de comparar.
const stripZone = a => String(a || '').split('%')[0].toLowerCase();

// LAN: privadas IPv4 (como antes), loopback, IPv6 ULA (fc00::/7) e link-local (fe80::/10).
// Endereços públicos continuam recusados.
const isLan = a => /^(::ffff:)?(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|^::1$|^f[cd][0-9a-f]{2}:|^fe[89ab][0-9a-f]:/.test(stripZone(a));
const isLocal = a => /^(::ffff:)?127\.|^::1$/.test(stripZone(a));
const isPairingAddress = address => net.isIPv4(address) && isLan(address) && !address.startsWith('127.');

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

// Limite de corpo das rotas JSON.
const MAX_JSON_BODY = 2000;
// Devolvido quando o corpo não pôde ser lido (aborto do cliente ou corpo grande demais).
// A rota deve sair imediatamente: o 413 já foi respondido (ou a conexão caiu).
const BODY_NOT_READ = Symbol('body-not-read');
const bodyRejected = value => value === BODY_NOT_READ;

// Lê o corpo JSON de uma requisição. Se passar de MAX_JSON_BODY, responde 413 com
// Connection: close ANTES de derrubar a conexão (sem isso o cliente só vê ECONNRESET,
// o aborto do cliente resolve `{}` e a rota executaria com body vazio).
function readJson(req, res) {
  return new Promise(resolve => {
    let body = '';
    let settled = false;
    const finish = value => { if (settled) return; settled = true; resolve(value); };
    req.on('data', chunk => {
      if (settled) return;
      body += chunk;
      if (body.length <= MAX_JSON_BODY) return;
      try {
        if (res && !res.headersSent && !res.writableEnded) {
          res.writeHead(413, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
            Connection: 'close',
          });
          res.end(JSON.stringify({ error: 'Corpo da requisicao grande demais (maximo 2000 bytes).' }));
        } else if (res) res.destroy();
      } catch { /* conexão já não aceita resposta */ }
      finish(BODY_NOT_READ);
      req.resume(); // drena o resto do corpo enquanto a resposta é enviada
    });
    req.on('end', () => {
      if (settled) return;
      try { finish(JSON.parse(body)); } catch { finish({}); }
    });
    // Só resolve como vazio se o corpo chegou completo; um aborto no meio NÃO deve
    // disparar a rota (isso era o req.on('close') cego de antes).
    req.on('close', () => {
      if (settled) return;
      if (req.complete) { try { finish(JSON.parse(body)); } catch { finish({}); } }
      else finish(BODY_NOT_READ);
    });
    req.on('error', () => finish(BODY_NOT_READ));
  });
}

// Lê o cabeçalho Cookie e devolve um objeto nome -> valor.
function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const name = part.slice(0, i).trim();
    if (name && !(name in out)) out[name] = part.slice(i + 1).trim();
  }
  return out;
}

// Pedidos feitos por outro site (Origin diferente do Host) não devem passar.
function sameOrigin(headers) {
  const origin = headers.origin;
  if (!origin) return true;
  try { return new URL(origin).host === headers.host; } catch { return false; }
}

// Defesa CSRF extra: quando o navegador informa Sec-Fetch-Site, ele precisa ser
// same-origin. Clientes sem o cabeçalho (curl, testes, apps nativos) passam.
function sameSiteOk(headers) {
  const site = headers['sec-fetch-site'];
  if (site === undefined || site === null || site === '') return true;
  return String(site).toLowerCase() === 'same-origin';
}

module.exports = { isLan, isLocal, isPairingAddress, escapeHtml, readJson, bodyRejected, parseCookies, sameOrigin, sameSiteOk };
