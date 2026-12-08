'use strict';
// Utilitários de rede e HTTP sem estado, fáceis de testar.
const net = require('net');

const isLan = a => /^(::ffff:)?(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|^::1$/.test(a || '');
const isLocal = a => /^(::ffff:)?127\.|^::1$/.test(a || '');
const isPairingAddress = address => net.isIPv4(address) && isLan(address) && !address.startsWith('127.');

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

const readJson = req => new Promise(done => {
  let b = ''; req.on('data', d => { b += d; if (b.length > 2000) req.destroy(); });
  req.on('end', () => { try { done(JSON.parse(b)); } catch { done({}); } });
  req.on('error', () => done({}));
  req.on('close', () => done({}));
});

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

module.exports = { isLan, isLocal, isPairingAddress, escapeHtml, readJson, parseCookies, sameOrigin };
