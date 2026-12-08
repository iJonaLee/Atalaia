'use strict';
// Conversa com o client do League of Legends (LCU): descobre porta/senha e faz as chamadas locais.
const fs = require('fs');
const https = require('https');

const LOCKS = [
  process.env.LOL_LOCKFILE,
  'C:/Riot Games/League of Legends/lockfile',
  '/Applications/League of Legends.app/Contents/LoL/lockfile',
].filter(Boolean);

let procLock = null, procBusy = false, procAt = 0;
function findProc() {
  if (process.platform !== 'win32' || procBusy || procLock || Date.now() - procAt < 10000) return;
  procBusy = true; procAt = Date.now();
  require('child_process').execFile('powershell', ['-NoProfile', '-Command',
    "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'LeagueClientUx.exe' } | ForEach-Object { $_.CommandLine }"],
    { windowsHide: true, timeout: 8000 }, (err, out) => {
      procBusy = false;
      const p = /--app-port=(\d+)/.exec(out || ''), t = /--remoting-auth-token=([\w-]+)/.exec(out || '');
      const found = p && t ? { port: p[1], pw: t[1] } : null;
      if (found && !procLock) console.log(`Client do LoL encontrado (porta ${found.port}).`);
      procLock = found;
    });
}

function dropLock() { procLock = null; procAt = 0; }
function readLock() {
  for (const p of LOCKS) {
    try { const [, , port, pw] = fs.readFileSync(p, 'utf8').split(':'); return { port, pw }; } catch {}
  }
  findProc();
  return procLock;
}

function lcu(method, url, lock, payload) {
  return new Promise((resolve, reject) => {
    const data = payload ? JSON.stringify(payload) : null;
    const req = https.request({
      host: '127.0.0.1', port: lock.port, path: url, method,
      rejectUnauthorized: false, auth: 'riot:' + lock.pw, timeout: 3000,
      headers: { Accept: 'application/json', ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}) },
    }, res => {
      let body = '';
      res.on('data', d => (body += d));
      res.on('end', () => {
        let value = null;
        try { value = body ? JSON.parse(body) : null; } catch { value = null; }
        if (res.statusCode >= 400) {
          const details = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
          const message = details.message || details.error || details.errorCode || (typeof value === 'string' ? value : `Erro do client (${res.statusCode})`);
          if (!/LOBBY_NOT_FOUND|RESOURCE_NOT_FOUND/i.test(String(message))) console.warn(`[LCU] ${method} ${url} falhou (HTTP ${res.statusCode}): ${String(message).slice(0, 240)}`);
          resolve({ ...details, httpStatus: res.statusCode, message: String(message) });
          return;
        }
        resolve(value);
      });
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.end(data);
  });
}

function lcuRaw(url, lock) {
  return new Promise((resolve, reject) => {
    const r = https.request({ host: '127.0.0.1', port: lock.port, path: url, method: 'GET', rejectUnauthorized: false, auth: 'riot:' + lock.pw, timeout: 4000 }, res => {
      const ch = []; res.on('data', d => ch.push(d));
      res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body: Buffer.concat(ch) }));
    });
    r.on('error', reject); r.on('timeout', () => r.destroy(new Error('timeout'))); r.end();
  });
}

module.exports = { readLock, dropLock, lcu, lcuRaw };
