'use strict';
// Servidor HTTP local: rotas do celular, autenticação por token e proteção de mesma origem.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const http = require('http');
const zlib = require('zlib');
const { PROJECT_ROOT, DATA_DIR, PORT, COOKIE_NAME, TOKEN, tokenOk, DEMO } = require('./config');
const { isLan, isLocal, isPairingAddress, readJson, bodyRejected, parseCookies, sameOrigin, sameSiteOk } = require('./netutils');
const { lcu, readLock, isLcuError } = require('./lcu');
const { ensureDD, ddReady } = require('./ddragon');
const { lanIps, pairPage } = require('./pairing');
const { getDDragonGuide, setCoachTarget } = require('./guide');
const { ensureChampNames, getChampNames } = require('./champions');
const { getRuneRecommendations, applyRuneRecommendation } = require('./runes');
const { clientOverview } = require('./overview');
const { selectChamp, respond, queueAction, availableQueues, setLobbyRoles } = require('./actions');
const { getState, addClient, removeClient, poll } = require('./session');
const { handleAsset } = require('./assets');
const { DEMO_C } = require('./demo');

// CSP da página principal. script-src mantém 'unsafe-inline' POR ENQUANTO: o index.html
// ainda tem handlers inline (onerror="this.remove()" nas imagens, estilos no atributo
// style etc.). A remoção de 'unsafe-inline' será feita depois, quando o HTML não tiver
// mais JS/CSS inline — aí script-src fica só 'self'.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "img-src 'self' data: https://ddragon.leagueoflegends.com https://raw.communitydragon.org",
  "connect-src 'self'",
].join('; ');

// ---------- helpers de resposta ----------
// Toda resposta JSON passa por aqui: sempre traz Content-Type, nosniff e no-store.
function json(res, status, obj, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(JSON.stringify(obj));
}

function methodNotAllowed(res, allow) {
  json(res, 405, { error: `Metodo nao permitido aqui. Use ${allow}.` }, { Allow: allow });
}

const COMPRESS_MIN = 1024; // só compensa comprimir corpo grande
const contentEtag = data => `"${crypto.createHash('sha1').update(data).digest('hex').slice(0, 24)}"`;

function etagMatches(headerValue, candidate) {
  if (!headerValue) return false;
  return String(headerValue).split(',').some(value => {
    const tag = value.trim();
    return tag === '*' || tag === candidate || tag === `W/${candidate}` || `W/${tag}` === candidate;
  });
}

// Escreve texto (html/css/js) com gzip/deflate quando o cliente aceita e o corpo vale a
// pena, com Vary: Accept-Encoding e revalidação por ETag (304).
function sendText(req, res, data, contentType, headers = {}) {
  const base = { 'Content-Type': contentType, 'X-Content-Type-Options': 'nosniff', Vary: 'Accept-Encoding', ...headers };
  const accept = String(req.headers['accept-encoding'] || '').toLowerCase();
  const encoding = accept.includes('gzip') ? 'gzip' : accept.includes('deflate') ? 'deflate' : '';
  const compress = encoding === 'gzip' ? zlib.gzip : encoding === 'deflate' ? zlib.deflate : null;
  const write = (payload, usedEncoding) => {
    const etag = contentEtag(data) + (usedEncoding ? `-${usedEncoding}` : '');
    const out = { ...base, ETag: etag };
    if (usedEncoding) out['Content-Encoding'] = usedEncoding;
    if (etagMatches(req.headers['if-none-match'], etag)) {
      delete out['Content-Length']; // 304 não tem corpo
      res.writeHead(304, out);
      res.end();
      return;
    }
    out['Content-Length'] = payload.length;
    res.writeHead(200, out);
    res.end(payload);
  };
  if (compress && data.length > COMPRESS_MIN) {
    compress(data, (error, buf) => {
      if (error || buf.length >= data.length) write(data, '');
      else write(buf, encoding);
    });
    return;
  }
  write(data, '');
}

// Serve um arquivo do projeto com ETag + revalidação (304) e Cache-Control: no-cache.
function sendFile(req, res, filePath, contentType, headers = {}) {
  fs.readFile(filePath, (error, data) => {
    if (error) { json(res, 404, { error: 'Arquivo nao encontrado.' }); return; }
    sendText(req, res, data, contentType, { 'Cache-Control': 'no-cache', ...headers });
  });
}

// ---------- rate limit de autenticação ----------
// 10 falhas de token por IP em 60s -> 429 (o contador zera ao autenticar com sucesso).
const AUTH_WINDOW_MS = 60 * 1000;
const AUTH_MAX_FAILURES = 10;
const authFailures = new Map(); // ip -> { at, count }

function authRateLimited(ip) {
  const entry = authFailures.get(ip);
  if (!entry) return false;
  if (Date.now() - entry.at > AUTH_WINDOW_MS) { authFailures.delete(ip); return false; }
  return entry.count >= AUTH_MAX_FAILURES;
}

function recordAuthFailure(ip) {
  const now = Date.now();
  const entry = authFailures.get(ip);
  if (!entry || now - entry.at > AUTH_WINDOW_MS) authFailures.set(ip, { at: now, count: 1 });
  else entry.count += 1;
}

const clearAuthFailures = ip => authFailures.delete(ip);

// Rotas por método (405 + Allow em vez de 404 silencioso).
const POST_ONLY = new Set(['/lobby/roles', '/runes/apply', '/coach/target', '/queue', '/select', '/accept', '/decline']);
const GET_ONLY = new Set(['/i18n.js', '/language', '/session', '/client-overview', '/champions', '/queues', '/events', '/styles.css', '/app.js']);
const GET_ONLY_RE = /^\/(game-guide|rune-recommendations|champion-skins)\/\d+$/;

async function handleRequest(req, res) {
  const remote = req.socket.remoteAddress || '';
  if (!isLan(remote)) { json(res, 403, { error: 'Acesso permitido apenas na rede local.' }); return; }
  const url = new URL(req.url, 'http://x');
  const isGet = req.method === 'GET' || req.method === 'HEAD';

  if (url.pathname === '/pareamento') {
    if (!isLocal(remote)) { json(res, 403, { error: 'A pagina de pareamento so abre neste computador.' }); return; }
    if (!isGet) { methodNotAllowed(res, 'GET'); return; }
    const ips = lanIps();
    const requestedIp = url.searchParams.get('ip') || '';
    if (isPairingAddress(requestedIp)) {
      ips.unshift({ name: 'IP informado', address: requestedIp, bad: false });
    }
    let savedLanguage = 'pt-BR';
    try {
      const config = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'atalaia-config.json'), 'utf8'));
      if (config?.language === 'en' || config?.language === 'pt-BR') savedLanguage = config.language;
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('[HTTP] atalaia-config.json ilegivel:', error.message);
    }
    const requestedLanguage = url.searchParams.get('lang');
    const language = requestedLanguage === 'en' || requestedLanguage === 'pt-BR'
      ? requestedLanguage : savedLanguage;
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; base-uri 'none'",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    });
    return res.end(pairPage(ips, language));
  }

  if (url.pathname === '/') {
    if (!isGet) { methodNotAllowed(res, 'GET'); return; }
    const page = [path.join(PROJECT_ROOT, 'public', 'index.html'), path.join(PROJECT_ROOT, 'index.html')].find(p => fs.existsSync(p));
    fs.readFile(page || '', (error, data) => {
      if (error) { json(res, 500, { error: 'Atalaia: nao achei public/index.html na pasta do projeto.' }); return; }
      const headers = { 'Cache-Control': 'no-cache', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': CSP };
      if (tokenOk(url.searchParams.get('t'))) headers['Set-Cookie'] = `${COOKIE_NAME}=${TOKEN}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000`;
      sendText(req, res, data, 'text/html; charset=utf-8', headers);
    });
    return;
  }
  if (url.pathname === '/atalaia-mark.svg') {
    fs.readFile(path.join(PROJECT_ROOT, 'public', 'atalaia-mark.svg'), (error, data) => {
      if (error) { json(res, 404, { error: 'Marca nao encontrada.' }); return; }
      sendText(req, res, data, 'image/svg+xml; charset=utf-8', { 'Cache-Control': 'no-store' });
    });
    return;
  }

  // /teste é um oráculo de token ANTES da autenticação: por isso só do próprio PC
  // (mesma regra do /pareamento), só GET e sem cache.
  if (url.pathname === '/teste') {
    if (!isLocal(remote)) { json(res, 403, { error: 'Acesso restrito a este computador.' }); return; }
    if (!isGet) { methodNotAllowed(res, 'GET'); return; }
    const t = url.searchParams.get('t');
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    return res.end(`<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body style="font-family:'Inter','Segoe UI',system-ui,sans-serif;background:#060A12;color:#E7EEF5;padding:32px;line-height:1.7"><h2>Atalaia: o celular alcançou o PC ✓</h2><p>Rede e porta ${PORT} funcionando.</p><p>Token: <b>${t == null ? 'não enviado' : tokenOk(t) ? 'válido ✓' : 'inválido ✗ (escaneie o QR de novo)'}</b></p>`);
  }

  // ---------- autenticação ----------
  const ip = remote;
  if (authRateLimited(ip)) {
    json(res, 429, { error: 'Muitas tentativas de token. Tente de novo em um minuto.' }, { 'Retry-After': '60' });
    return;
  }
  // `||` (e não `??`): `?t=` com string vazia cai no cookie.
  const queryToken = url.searchParams.get('t');
  const cookieToken = parseCookies(req.headers.cookie)[COOKIE_NAME];
  if (!tokenOk(queryToken || cookieToken)) {
    recordAuthFailure(ip);
    json(res, 401, { error: 'Token invalido. Escaneie o QR code de novo.' });
    return;
  }
  clearAuthFailures(ip);

  if (!isGet) {
    // Proteção de mesma origem nos POST: Origin vs Host e, quando o navegador manda,
    // Sec-Fetch-Site precisa ser same-origin.
    if (!sameOrigin(req.headers)) { json(res, 403, { error: 'Origem invalida.' }); return; }
    if (!sameSiteOk(req.headers)) { json(res, 403, { error: 'Origem invalida (Sec-Fetch-Site).' }); return; }
  }

  if (POST_ONLY.has(url.pathname) && req.method !== 'POST') { methodNotAllowed(res, 'POST'); return; }
  if ((GET_ONLY.has(url.pathname) || GET_ONLY_RE.test(url.pathname)) && !isGet) { methodNotAllowed(res, 'GET'); return; }

  if (url.pathname === '/i18n.js') {
    sendFile(req, res, path.join(PROJECT_ROOT, 'public', 'i18n.js'), 'application/javascript; charset=utf-8');
    return;
  }
  // O frontend carrega esses dois do public/; servidos com token + no-cache + ETag.
  if (url.pathname === '/styles.css') {
    sendFile(req, res, path.join(PROJECT_ROOT, 'public', 'styles.css'), 'text/css; charset=utf-8');
    return;
  }
  if (url.pathname === '/app.js') {
    sendFile(req, res, path.join(PROJECT_ROOT, 'public', 'app.js'), 'application/javascript; charset=utf-8');
    return;
  }

  if (url.pathname === '/language') {
    let language = 'pt-BR';
    try {
      const config = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'atalaia-config.json'), 'utf8'));
      if (config?.language === 'en' || config?.language === 'pt-BR') language = config.language;
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('[HTTP] atalaia-config.json ilegivel:', error.message);
    }
    json(res, 200, { language });
    return;
  }

  if (url.pathname === '/session') { json(res, 200, { ok: true }); return; }

  if (url.pathname === '/client-overview') {
    try {
      json(res, 200, await clientOverview());
    } catch (error) {
      console.warn('[HTTP] client-overview:', error.message);
      json(res, 502, { connected: false });
    }
    return;
  }

  const guideRoute = /^\/game-guide\/(\d+)$/.exec(url.pathname);
  if (guideRoute) {
    const enemyIds = (url.searchParams.get('enemies') || '').split(',').map(Number).filter(id => id > 0).slice(0, 5);
    try {
      let mapId = Number(url.searchParams.get('map')) === 12 ? 12 : 11;
      if (!url.searchParams.has('map')) {
        const lock = readLock();
        if (lock) {
          const flow = await lcu('GET', '/lol-gameflow/v1/session', lock);
          if (!isLcuError(flow)) mapId = Number(flow?.gameData?.queue?.mapId) === 12 ? 12 : 11;
        }
      }
      const guide = await getDDragonGuide(Number(guideRoute[1]), url.searchParams.get('role') || '', enemyIds, mapId);
      json(res, 200, guide);
    } catch (error) {
      console.warn('[HTTP] game-guide:', error.message);
      if (/Campeão indisponível/i.test(String(error.message))) json(res, 404, { error: 'Campeão não encontrado.' });
      else json(res, 503, { error: 'Não consegui atualizar os dados do patch. Confira sua conexão.' }, { 'Retry-After': '30' });
    }
    return;
  }
  if (url.pathname === '/champions') {
    const dd = ensureDD() || await ddReady(); // ddReady tem teto de 3s (antes pendurava ~18s)
    if (!DEMO) await ensureChampNames(readLock());
    const base = DEMO ? DEMO_C.map(([id, name]) => ({ id, name }))
      : Object.entries(getChampNames() || {}).map(([id, name]) => ({ id: +id, name })).filter(c => c.id > 0);
    const list = base.map(c => ({ ...c, tags: dd?.byKey?.get(c.id)?.tags || [] }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt'));
    json(res, 200, list);
    return;
  }
  if (req.method === 'POST' && url.pathname === '/lobby/roles') {
    const b = await readJson(req, res);
    if (bodyRejected(b)) return;
    const result = await setLobbyRoles(b.first, b.second).catch(error => { console.warn('[HTTP] lobby/roles:', error.message); return { ok: false, error: 'Não consegui definir as rotas.' }; });
    json(res, result.ok ? 200 : 409, result);
    return;
  }
  const runeRoute = /^\/rune-recommendations\/(\d+)$/.exec(url.pathname);
  if (runeRoute) {
    json(res, 200, await getRuneRecommendations(Number(runeRoute[1])));
    return;
  }
  if (req.method === 'POST' && url.pathname === '/runes/apply') {
    const b = await readJson(req, res);
    if (bodyRejected(b)) return;
    const result = await applyRuneRecommendation(b).catch(error => { console.warn('[HTTP] runes/apply:', error.message); return { ok: false, error: 'Não consegui aplicar as runas.' }; });
    json(res, result.ok ? 200 : 409, result);
    return;
  }
  if (req.method === 'POST' && url.pathname === '/coach/target') {
    const b = await readJson(req, res);
    if (bodyRejected(b)) return;
    setCoachTarget(b.championId);
    if (!DEMO) poll();
    json(res, 200, { ok: true });
    return;
  }
  if (url.pathname === '/queues') { json(res, 200, await availableQueues()); return; }
  if (req.method === 'POST' && url.pathname === '/queue') {
    const b = await readJson(req, res);
    if (bodyRejected(b)) return;
    let result;
    try { result = await queueAction(b.action, b.queueId); }
    catch (error) { console.warn('[HTTP] queue:', error.message); result = { ok: false, error: 'Não consegui falar com o client do LoL.' }; }
    json(res, result.ok ? 200 : 409, result);
    return;
  }
  const skinRoute = /^\/champion-skins\/(\d+)$/.exec(url.pathname);
  if (skinRoute) {
    const lock = readLock();
    if (!lock) { json(res, 503, { error: 'Client do LoL fechado.' }, { 'Retry-After': '5' }); return; }
    try {
      const data = await lcu('GET', `/lol-game-data/assets/v1/champions/${skinRoute[1]}.json`, lock);
      const available = await lcu('GET', '/lol-champ-select/v1/pickable-skin-ids', lock);
      const allowed = Array.isArray(available) ? new Set(available.map(Number)) : null;
      if (isLcuError(data) || !data) { json(res, 404, { error: 'Campeão não encontrado.' }); return; }
      const skins = (data.skins || []).map(s => ({ ...s,
        ownership: { ...(s.ownership || {}), owned: allowed ? allowed.has(Number(s.id)) : false } }));
      json(res, 200, skins);
    } catch (error) { console.warn('[HTTP] champion-skins:', error.message); json(res, 502, { error: 'Não consegui falar com o client do LoL.' }); }
    return;
  }
  if (req.method === 'POST' && url.pathname === '/select') {
    const b = await readJson(req, res);
    if (bodyRejected(b)) return;
    let r;
    try { r = await selectChamp(+b.championId, !!b.lock, b.mode === 'ban' ? 'ban' : 'pick', b.skinId); }
    catch (error) { console.warn('[HTTP] select:', error.message); r = { ok: false, error: 'Não consegui falar com o client' }; }
    json(res, r.ok ? 200 : 409, r);
    return;
  }

  if (await handleAsset(req, res, url)) return;

  if (url.pathname === '/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
    });
    res.write('retry: 3000\n\n'); // o celular reconecta sozinho em 3s se cair
    res.write(`data: ${JSON.stringify(getState())}\n\n`);
    addClient(res);
    req.on('close', () => removeClient(res));
    res.on('error', () => removeClient(res));
    return;
  }
  if (req.method === 'POST' && (url.pathname === '/accept' || url.pathname === '/decline')) {
    const ok = await respond(url.pathname.slice(1)).catch(error => { console.warn('[HTTP] respond:', error.message); return false; });
    if (ok) res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }).end(JSON.stringify({ ok: true }));
    else json(res, 502, { ok: false, error: 'Não consegui responder à confirmação da partida.' });
    return;
  }
  json(res, 404, { error: 'Rota nao encontrada.' });
}

function createServer() {
  return http.createServer((req, res) => {
    handleRequest(req, res).catch(error => {
      console.error('[HTTP] Falha ao processar requisicao:', error);
      if (res.destroyed) return;
      if (res.headersSent) return res.destroy(error);
      json(res, 500, { error: 'Erro interno ao processar a requisicao.' });
    });
  });
}

module.exports = { handleRequest, createServer, json, sendText };
