'use strict';
// Servidor HTTP local: rotas do celular, autenticação por token e proteção de mesma origem.
const fs = require('fs');
const path = require('path');
const http = require('http');
const { PROJECT_ROOT, DATA_DIR, PORT, COOKIE_NAME, TOKEN, tokenOk, DEMO } = require('./config');
const { isLan, isLocal, isPairingAddress, readJson, parseCookies, sameOrigin } = require('./netutils');
const { lcu, readLock } = require('./lcu');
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

async function handleRequest(req, res) {
  if (!isLan(req.socket.remoteAddress)) { res.writeHead(403).end(); return; }
  const url = new URL(req.url, 'http://x');

  if (url.pathname === '/pareamento' && isLocal(req.socket.remoteAddress)) {
    const ips = lanIps();
    const requestedIp = url.searchParams.get('ip') || '';
    if (isPairingAddress(requestedIp)) {
      ips.unshift({ name: 'IP informado', address: requestedIp, bad: false });
    }
    let savedLanguage = 'pt-BR';
    try {
      const config = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'atalaia-config.json'), 'utf8'));
      if (config?.language === 'en' || config?.language === 'pt-BR') savedLanguage = config.language;
    } catch {}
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
    const page = [path.join(PROJECT_ROOT, 'public', 'index.html'), path.join(PROJECT_ROOT, 'index.html')].find(p => fs.existsSync(p));
    fs.readFile(page || '', (err, data) => {
      if (err) { res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Atalaia: não achei public/index.html na pasta do projeto.'); }
      const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' };
      if (tokenOk(url.searchParams.get('t'))) headers['Set-Cookie'] = `${COOKIE_NAME}=${TOKEN}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000`;
      res.writeHead(200, headers);
      res.end(data);
    });
    return;
  }
  if (url.pathname === '/atalaia-mark.svg') {
    fs.readFile(path.join(PROJECT_ROOT, 'public', 'atalaia-mark.svg'), (err, data) => {
      if (err) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(data);
    });
    return;
  }
  if (url.pathname === '/teste') {
    const t = url.searchParams.get('t');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(`<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body style="font-family:system-ui;background:#060A12;color:#E7EEF5;padding:32px;line-height:1.7"><h2>Atalaia: o celular alcançou o PC ✓</h2><p>Rede e porta ${PORT} funcionando.</p><p>Token: <b>${t == null ? 'não enviado' : tokenOk(t) ? 'válido ✓' : 'inválido ✗ (escaneie o QR de novo)'}</b></p>`);
  }
  if (!tokenOk(url.searchParams.get('t') ?? parseCookies(req.headers.cookie)[COOKIE_NAME])) { res.writeHead(401).end(); return; }
  if (req.method !== 'GET' && req.method !== 'HEAD' && !sameOrigin(req.headers)) { res.writeHead(403).end(); return; }

  if (url.pathname === '/i18n.js' && req.method === 'GET') {
    fs.readFile(path.join(PROJECT_ROOT, 'public', 'i18n.js'), (err, data) => {
      if (err) { res.writeHead(404).end(); return; }
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(data);
    });
    return;
  }

  if (url.pathname === '/language' && req.method === 'GET') {
    let language = 'pt-BR';
    try {
      const config = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'atalaia-config.json'), 'utf8'));
      if (config?.language === 'en' || config?.language === 'pt-BR') language = config.language;
    } catch {}
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ language }));
  }

  if (url.pathname === '/session') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end('{"ok":true}');
  }

  if (url.pathname === '/client-overview') {
    try {
      const overview = await clientOverview();
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify(overview));
    } catch {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ connected: false }));
    }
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
          mapId = Number(flow?.gameData?.queue?.mapId) === 12 ? 12 : 11;
        }
      }
      const guide = await getDDragonGuide(Number(guideRoute[1]), url.searchParams.get('role') || '', enemyIds, mapId);
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify(guide));
    } catch {
      res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify({ error: 'Não consegui atualizar os dados do patch. Confira sua conexão.' }));
    }
  }
  if (url.pathname === '/champions') {
    const dd = ensureDD() || await ddReady().catch(() => null);
    if (!DEMO) await ensureChampNames(readLock());
    const base = DEMO ? DEMO_C.map(([id, name]) => ({ id, name }))
      : Object.entries(getChampNames() || {}).map(([id, name]) => ({ id: +id, name })).filter(c => c.id > 0);
    const list = base.map(c => ({ ...c, tags: dd?.byKey?.get(c.id)?.tags || [] }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt'));
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify(list));
  }
  if (req.method === 'POST' && url.pathname === '/lobby/roles') {
    const b = await readJson(req);
    const result = await setLobbyRoles(b.first, b.second).catch(() => ({ ok: false, error: 'Não consegui definir as rotas.' }));
    res.writeHead(result.ok ? 200 : 409, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(result));
  }
  const runeRoute = /^\/rune-recommendations\/(\d+)$/.exec(url.pathname);
  if (runeRoute) {
    const recommendations = await getRuneRecommendations(Number(runeRoute[1]));
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify(recommendations));
  }
  if (req.method === 'POST' && url.pathname === '/runes/apply') {
    const result = await applyRuneRecommendation(await readJson(req));
    res.writeHead(result.ok ? 200 : 409, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(result));
  }
  if (req.method === 'POST' && url.pathname === '/coach/target') {
    const b = await readJson(req);
    setCoachTarget(b.championId);
    if (!DEMO) poll();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true }));
  }
  if (url.pathname === '/queues') {
    const queues = await availableQueues();
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify(queues));
  }
  if (req.method === 'POST' && url.pathname === '/queue') {
    const b = await readJson(req);
    let result;
    try { result = await queueAction(b.action, b.queueId); }
    catch { result = { ok: false, error: 'Não consegui falar com o client do LoL.' }; }
    res.writeHead(result.ok ? 200 : 409, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(result));
  }
  const skinRoute = /^\/champion-skins\/(\d+)$/.exec(url.pathname);
  if (skinRoute) {
    const lock = readLock();
    if (!lock) { res.writeHead(503).end(); return; }
    try {
      const data = await lcu('GET', `/lol-game-data/assets/v1/champions/${skinRoute[1]}.json`, lock);
      const available = await lcu('GET', '/lol-champ-select/v1/pickable-skin-ids', lock);
      const allowed = Array.isArray(available) ? new Set(available.map(Number)) : null;
      const skins = (data?.skins || []).map(s => ({ ...s,
        ownership: { ...(s.ownership || {}), owned: allowed ? allowed.has(Number(s.id)) : false } }));
      res.writeHead(data ? 200 : 404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(skins));
    } catch { res.writeHead(502).end(); return; }
  }
  if (req.method === 'POST' && url.pathname === '/select') {
    const b = await readJson(req);
    let r; try { r = await selectChamp(+b.championId, !!b.lock, b.mode === 'ban' ? 'ban' : 'pick', b.skinId); } catch { r = { ok: false, error: 'Não consegui falar com o client' }; }
    res.writeHead(r.ok ? 200 : 409, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(r));
  }

  if (await handleAsset(req, res, url)) return;

  if (url.pathname === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(`data: ${JSON.stringify(getState())}\n\n`);
    addClient(res);
    req.on('close', () => removeClient(res));
    return;
  }
  if (req.method === 'POST' && (url.pathname === '/accept' || url.pathname === '/decline')) {
    const ok = await respond(url.pathname.slice(1));
    res.writeHead(ok ? 200 : 502).end();
    return;
  }
  res.writeHead(404).end();
}

function createServer() {
  return http.createServer((req, res) => {
    handleRequest(req, res).catch(error => {
      console.error('[HTTP] Falha ao processar requisicao:', error);
      if (res.destroyed) return;
      if (res.headersSent) return res.destroy(error);
      res.writeHead(500, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(JSON.stringify({ error: 'Erro interno ao processar a requisicao.' }));
    });
  });
}

module.exports = { handleRequest, createServer };
