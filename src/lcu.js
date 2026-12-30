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

function dropLock() {
  lockEpoch += 1; // invalida leituras em voo: uma leitura antiga não ressuscita o lock
  procLock = null; procAt = 0;
  lockCache = null; // deixa dropLock valer na chamada seguinte
}

// Lockfile lido no máximo a cada LOCK_CACHE_MS (o poll roda 1x/s e várias rotas
// chamam readLock() na mesma janela; ler o disco a cada chamada é desperdício).
// A leitura é assíncrona para não bloquear o event loop do servidor no caminho
// de cada request; chamadas concorrentes compartilham a mesma promessa.
const LOCK_CACHE_MS = 500;

// Retry automático para erros de rede (não erros HTTP do client LCU).
const LCU_RETRY_MAX = 3;
const LCU_RETRY_BASE_MS = 400;
const LCU_RETRY_ERRORS = /ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ETIMEDOUT|timeout|socket hang up/i;
let lockCache = null; // { at, value }
let lockLoading = null; // leitura em voo (dedupe entre chamadas concorrentes)
let lockEpoch = 0; // muda em dropLock()

async function readLock() {
  const now = Date.now();
  if (lockCache && now - lockCache.at < LOCK_CACHE_MS) return lockCache.value;
  if (lockLoading) return lockLoading;
  const epoch = lockEpoch;
  lockLoading = (async () => {
    let found = null;
    for (const p of LOCKS) {
      // ENOENT é normal: LOCKS lista caminhos candidatos e o primeiro existente vence.
      try { const [, , port, pw] = (await fs.promises.readFile(p, 'utf8')).split(':'); found = { port, pw }; break; }
      catch (error) { if (error.code !== 'ENOENT') console.warn('[LCU] lockfile ilegivel:', p, error.message); }
    }
    if (!found) { findProc(); found = procLock; }
    if (epoch === lockEpoch) lockCache = { at: Date.now(), value: found };
    return found;
  })();
  try { return await lockLoading; }
  finally { lockLoading = null; }
}

// CONTRATO do lcu(): erros HTTP do client (>=400) são RESOLVIDOS como objeto
// { ...detalhes, httpStatus, message } (não rejeitam) — trocar por rejeição mudaria
// o comportamento de todos os call sites de uma vez e é a alternativa de maior risco.
// Para checar, use isLcuError()/lcuOk() nos call sites.
const isLcuError = value => Boolean(value) && typeof value === 'object' && Number(value.httpStatus) >= 400;
const lcuOk = value => !isLcuError(value);

function lcu(method, url, lock, payload, attempt = 0) {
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
          const errorObj = { ...details, httpStatus: res.statusCode, message: String(message) };
          // Retry em erros 5xx do client (transitivos), nao em 4xx.
          if (res.statusCode >= 500 && attempt < LCU_RETRY_MAX) {
            const backoff = LCU_RETRY_BASE_MS * Math.pow(2, attempt);
            setTimeout(() => {
              resolve(lcu(method, url, lock, payload, attempt + 1));
            }, backoff);
            return;
          }
          resolve(errorObj);
          return;
        }
        resolve(value);
      });
    });
    req.on('error', error => {
      if (attempt < LCU_RETRY_MAX && LCU_RETRY_ERRORS.test(String(error))) {
        const backoff = LCU_RETRY_BASE_MS * Math.pow(2, attempt);
        setTimeout(() => {
          resolve(lcu(method, url, lock, payload, attempt + 1));
        }, backoff);
        return;
      }
      reject(error);
    });
    req.on('timeout', () => {
      req.destroy(new Error('timeout'));
    });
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

module.exports = { readLock, dropLock, lcu, lcuRaw, lcuOk, isLcuError };
