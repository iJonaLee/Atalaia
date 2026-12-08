#!/usr/bin/env node
// Atalaia agent: roda no PC, conversa com o client do LoL (LCU) e serve o site pro celular na rede local.
// Node 18+. Uso: node src/agent.js | node src/agent.js --demo
'use strict';
const fs = require('fs');
const http = require('http');
const { PID_FILE, DEMO, PORT } = require('./config');
const { createServer } = require('./http');
const { openPair, startRouteDetection } = require('./pairing');
const { poll, pingClients } = require('./session');
const { demoTick } = require('./demo');
const { ensureDD } = require('./ddragon');

startRouteDetection();

createServer().on('error', e => {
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
setInterval(pingClients, 15000);
setInterval(DEMO ? demoTick : poll, 1000);
