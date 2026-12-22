#!/usr/bin/env node
// Atalaia agent: roda no PC, conversa com o client do LoL (LCU) e serve o site pro celular na rede local.
// Node 18+. Uso: node src/agent.js | node src/agent.js --demo
'use strict';
const fs = require('fs');
const http = require('http');
const { PID_FILE, DEMO, PORT } = require('./config');
const { createServer } = require('./http');
const { openPair, startRouteDetection } = require('./pairing');
const { poll, pingClients, closeClients } = require('./session');
const { demoTick } = require('./demo');
const { ensureDD } = require('./ddragon');

startRouteDetection();

// Um erro não tratado precisa aparecer no log (nunca derrubar o agente em silêncio);
// exceção não tratada encerra pelo caminho gracioso, limpando PID e conexões.
process.on('unhandledRejection', reason => {
  console.error('[Process] Promise rejeitada sem tratamento:', reason instanceof Error ? (reason.stack || reason.message) : reason);
});
process.on('uncaughtException', error => {
  console.error('[Process] Exceção não tratada:', (error && (error.stack || error.message)) || error);
  shutdown('uncaughtException', 1);
});

let server = null;
let shuttingDown = false;
const timers = [];

function shutdown(reason, code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[Servidor] Encerrando (${reason}).`);
  for (const timer of timers) { try { clearInterval(timer); } catch {} }
  try { closeClients(); } catch (error) { console.warn('[Servidor]', error.message); }
  try {
    if (server && server.listening) {
      server.close();
      // SSE/keep-alive seguram o socket: derruba as conexões pendentes.
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    }
  } catch (error) { console.warn('[Servidor]', error.message); }
  try { fs.unlinkSync(PID_FILE); } catch {}
  // Prazo para o stdout (redirecionado em arquivo) esvaziar antes de sair.
  setTimeout(() => process.exit(code), 300);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

server = createServer().on('error', e => {
  if (e.code !== 'EADDRINUSE') { console.error(`[Servidor] Não consegui abrir a porta ${PORT}: ${e.code || e.message}`); process.exit(1); }
  const busy = () => { console.log(`A porta ${PORT} está ocupada por outro programa. Crie data/porta.txt com outro número (ex: 3100).`); process.exit(1); };
  http.get({ host: '127.0.0.1', port: PORT, path: '/teste', timeout: 1500 }, r => {
    let b = ''; r.on('data', d => (b += d));
    r.on('end', () => { if (!b.includes('Atalaia')) return busy(); console.log('Atalaia já está rodando.'); openPair(); setTimeout(() => process.exit(0), 1500); });
  }).on('error', busy);
}).listen(PORT, '0.0.0.0', () => {
  fs.writeFileSync(PID_FILE, `${process.pid}\n${__filename}`);
  openPair();
  process.on('exit', () => { try { fs.unlinkSync(PID_FILE); } catch {} });
  setTimeout(() => {
    console.log(`\nAtalaia ${DEMO ? '(modo demo) ' : ''}rodando.\nAbra o pareamento pela central desktop ou acesse http://localhost:${PORT}/pareamento neste computador.\n`);
  }, 400);
});

ensureDD();
timers.push(setInterval(pingClients, 15000));
// O tick pode rejeitar (poll é async) ou lançar síncrono (demoTick): captura os dois.
timers.push(setInterval(() => {
  try {
    const result = DEMO ? demoTick() : poll();
    if (result && typeof result.catch === 'function') result.catch(error => console.error('[Poll]', error));
  } catch (error) { console.error('[Poll]', error); }
}, 1000));
