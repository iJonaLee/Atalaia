'use strict';
// Dados ao vivo da partida (Live Client Data API, porta 2999).
const https = require('https');

let liveCache = { at: 0, data: null };

async function liveStats() {
  if (Date.now() - liveCache.at < 2000) return liveCache.data;
  const data = await liveStatsRaw();
  liveCache = { at: Date.now(), data };
  return data;
}

function liveStatsRaw() {
  return new Promise(resolve => {
    const r = https.get({ host: '127.0.0.1', port: 2999, path: '/liveclientdata/allgamedata', rejectUnauthorized: false, timeout: 1800 }, m => {
      let b = ''; m.on('data', d => (b += d));
      m.on('end', () => { try { resolve(JSON.parse(b)); } catch { resolve(null); } });
    });
    r.on('error', () => resolve(null)); r.on('timeout', () => { r.destroy(); resolve(null); });
  });
}

module.exports = { liveStats };
