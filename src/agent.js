#!/usr/bin/env node
// Atalaia agent: roda no PC, conversa com o client do LoL (LCU) e serve o site pro celular na rede local.
// Node 18+. Uso: node src/agent.js | node src/agent.js --demo
const http = require('http'), https = require('https'), fs = require('fs');
const net = require('net');
const os = require('os'), path = require('path'), crypto = require('crypto');
const Coach = require('./coach');
const RiotMatch = require('./riot-match');
const QRCode = require('qrcode-terminal/vendor/QRCode');
const QRErrorCorrectLevel = require('qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(PROJECT_ROOT, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
for (const name of ['.token', '.pid', '.atalaia-rune-page.json', 'porta.txt', 'atalaia-config.json', 'atalaia.log', 'ip.txt']) {
  const legacyPath = path.join(PROJECT_ROOT, name);
  const dataPath = path.join(DATA_DIR, name);
  if (fs.existsSync(legacyPath) && !fs.existsSync(dataPath)) {
    try { fs.renameSync(legacyPath, dataPath); }
    catch (error) { throw new Error(`Não consegui mover ${name} para a pasta data: ${error.message}`); }
  }
}

try {
  const localEnv = fs.readFileSync(path.join(PROJECT_ROOT, '.env'), 'utf8');
  for (const line of localEnv.split(/\r?\n/)) {
    const entry = line.match(/^\s*(?:export\s+)?(RIOT_API_KEY|RIOT_ROUTING_REGION)\s*=\s*(.*?)\s*$/);
    if (!entry || process.env[entry[1]]) continue;
    const value = entry[2].replace(/^(["'])(.*)\1$/, '$2').trim();
    if (value) process.env[entry[1]] = value;
  }
} catch (error) {
  if (error.code !== 'ENOENT') console.warn('[Config] Não consegui ler o arquivo .env local.');
}

const PORT = Number(process.env.PORT) || Number((() => { try { return fs.readFileSync(path.join(DATA_DIR, 'porta.txt'), 'utf8'); } catch { return 0; } })()) || 3000;
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) throw new Error('A porta precisa ser um número entre 1 e 65535.');
const DEMO = process.argv.includes('--demo');
const RIOT_API_KEY = String(process.env.RIOT_API_KEY || '').trim();
const requestedRiotRegion = String(process.env.RIOT_ROUTING_REGION || 'americas').trim().toLowerCase();
const RIOT_ROUTING_REGION = RiotMatch.ROUTING_REGIONS.has(requestedRiotRegion) ? requestedRiotRegion : 'americas';
if (requestedRiotRegion !== RIOT_ROUTING_REGION) console.warn('[Config] RIOT_ROUTING_REGION inválida; usando americas.');
const TOKEN_FILE = path.join(DATA_DIR, '.token');
const RUNE_PAGE_FILE = path.join(DATA_DIR, '.atalaia-rune-page.json');
const QUEUE_LABELS = new Map([
  [420, 'Ranqueada Solo/Duo'], [440, 'Ranqueada Flex'], [400, 'Normal — Escolha Alternada'],
  [480, 'Swiftplay'], [450, 'ARAM'],
]);
const QUEUE_IDS = new Set(QUEUE_LABELS.keys());

let TOKEN;
try {
  TOKEN = fs.readFileSync(TOKEN_FILE, 'utf8').trim();
  if (!/^[a-f\d]{32}$/i.test(TOKEN)) throw new Error('Token local precisa ser renovado.');
} catch {
  TOKEN = crypto.randomBytes(16).toString('hex');
  fs.writeFileSync(TOKEN_FILE, TOKEN, { mode: 0o600 });
}

// ---------- LCU ----------
const LOCKS = [
  process.env.LOL_LOCKFILE,
  'C:/Riot Games/League of Legends/lockfile',
  '/Applications/League of Legends.app/Contents/LoL/lockfile',
].filter(Boolean);

let procLock = null, procBusy = false, procAt = 0;
function findProc() {
  if (process.platform !== 'win32' || procBusy || procLock || Date.now() - procAt < 5000) return;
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
function championDisplay(raw) {
  if (!raw) return null;
  const clean = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
  const key = clean(raw);
  let found = Object.entries(champNames || {}).find(([id, name]) => clean(name) === key || clean(id) === key);
  if (!found && DD) { const c = Object.values(DD.champions).find(x => clean(x.name) === key || clean(x.id) === key); if (c) found = [c.key, c.name]; }
  const name = found ? found[1] : String(raw);
  let slug = clean(raw);
  if (slug === 'nunuwillump') slug = 'nunu';
  return { id: found ? +found[0] : 0, name, slug };
}
const readJson = req => new Promise(done => {
  let b = ''; req.on('data', d => { b += d; if (b.length > 2000) req.destroy(); });
  req.on('end', () => { try { done(JSON.parse(b)); } catch { done({}); } });
  req.on('error', () => done({}));
});

// Só executa o que a pessoa tocou: escolher (hover) e, se pedido, travar. Nada é automático.
async function selectChamp(id, lockIn, actionType = 'pick', skinId = null) {
  if (DEMO) return { ok: true };
  const lock = readLock();
  if (!lock || !(id > 0)) return { ok: false, error: 'Client fechado' };
  const ses = await lcu('GET', '/lol-champ-select/v1/session', lock);
  if (!ses || !ses.actions) return { ok: false, error: 'Você não está na seleção' };
  const mine = ses.actions.flat().filter(a => String(a.actorCellId) === String(ses.localPlayerCellId) && String(a.type).toLowerCase() === actionType && !a.completed);
  const a = mine.find(x => x.isInProgress);
  if (!a) return { ok: false, error: 'Não é a sua vez' };
  const bad = r => r && r.httpStatus >= 400 ? { ok: false, error: r.message || 'Campeão indisponível' } : null;
  let r = await lcu('PATCH', `/lol-champ-select/v1/session/actions/${a.id}`, lock, { championId: id });
  if (bad(r)) return bad(r);
  if (skinId != null && skinId !== '' && actionType === 'pick') {
    const selection = await lcu('GET', '/lol-champ-select/v1/session/my-selection', lock);
    if (!selection?.httpStatus) {
      r = await lcu('PATCH', '/lol-champ-select/v1/session/my-selection', lock, { ...selection, selectedSkinId: +skinId });
      if (bad(r)) return bad(r);
    }
  }
  if (lockIn) {
    // Primeiro tenta travar via PATCH com completed: true (padrão atual do LCU).
    r = await lcu('PATCH', `/lol-champ-select/v1/session/actions/${a.id}`, lock, { championId: id, completed: true });
    if (bad(r)) {
      const comp = await lcu('POST', `/lol-champ-select/v1/session/actions/${a.id}/complete`, lock);
      if (bad(comp)) return bad(comp);
    } else {
      const after = await lcu('GET', '/lol-champ-select/v1/session', lock);
      const stillOpen = after?.actions?.flat?.().find(x => x.id === a.id && !x.completed);
      if (stillOpen) {
        const comp = await lcu('POST', `/lol-champ-select/v1/session/actions/${a.id}/complete`, lock);
        if (bad(comp)) return bad(comp);
      }
    }
    poll();
  }
  return { ok: true };
}
let champNames = null;

// ---------- Data Dragon (patch atual) ----------
// Carrega champion.json + item.json (pt_BR para exibir, en_US para casar os nomes do guia). Tenta de novo sozinho se falhar.
const DD_TTL = 6 * 60 * 60 * 1000;
let DD = null, ddLoading = null, ddFailAt = 0;
async function fetchDD() {
  const vr = await fetch('https://ddragon.leagueoflegends.com/api/versions.json', { signal: AbortSignal.timeout(6000) });
  if (!vr.ok) throw new Error(`versions HTTP ${vr.status}`);
  const version = (await vr.json())?.[0];
  if (!version) throw new Error('patch indisponível');
  const base = `https://ddragon.leagueoflegends.com/cdn/${version}/data`;
  const get = async u => { const r = await fetch(u, { signal: AbortSignal.timeout(12000) }); if (!r.ok) throw new Error(`${u.split('/').slice(-2).join('/')} HTTP ${r.status}`); return r.json(); };
  const [champs, itemsPt, itemsEn] = await Promise.all([get(`${base}/pt_BR/champion.json`), get(`${base}/pt_BR/item.json`), get(`${base}/en_US/item.json`)]);
  const byKey = new Map(Object.values(champs.data || {}).map(c => [Number(c.key), c]));
  const byEnName = new Map();
  for (const [id, it] of Object.entries(itemsEn.data || {})) {
    const k = Coach.clean(it.name);
    if (!byEnName.has(k)) byEnName.set(k, []);
    byEnName.get(k).push(id);
  }
  return { at: Date.now(), version, champions: champs.data || {}, byKey, items: itemsPt.data || {}, byEnName, details: new Map() };
}
function ensureDD() {
  const fresh = DD && Date.now() - DD.at < DD_TTL;
  if (!fresh && !ddLoading && Date.now() - ddFailAt > 20000) {
    ddLoading = fetchDD()
      .then(d => { DD = d; ddFailAt = 0; console.log(`Data Dragon carregado (patch ${d.version}).`); })
      .catch(e => { ddFailAt = Date.now(); console.warn(`[DataDragon] ${e.message}. Nova tentativa em 20s.`); })
      .finally(() => { ddLoading = null; });
  }
  return DD; // pode ser o cache antigo enquanto atualiza, ou null na primeira carga
}
async function ddReady() { ensureDD(); if (ddLoading) await ddLoading; return DD; }

let coachTarget = 0; // oponente de rota escolhido manualmente pelo toque no celular
function makeCoach(input) {
  const dd = ensureDD();
  if (!dd) return ddFailAt ? { offline: true } : { loading: true };
  if (!input.self?.champId) return { loading: true };
  try {
    const { riotHistory, puuid, ...coachInput } = input;
    const result = Coach.buildCoach({ dd, ...coachInput, targetId: coachTarget });
    if (!riotHistory || riotHistory.status === 'not-configured') return result;
    if (riotHistory.status === 'ready' || riotHistory.status === 'stale') {
      const enemies = input.enemies || [];
      const opponent = (coachTarget
        ? enemies.find(enemy => Number(enemy.champId) === coachTarget)
        : null) || enemies.find(enemy => String(enemy.position || '').toUpperCase() === String(input.self.position || '').toUpperCase());
      const summary = RiotMatch.summarizePersonalMatches(riotHistory.matches, {
        puuid, championId: input.self.champId, role: input.self.position, opponentChampionId: opponent?.champId, patch: dd.version,
      });
      result.personal = {
        status: riotHistory.status,
        ...summary,
        winItems: summary.winItems.map(item => ({
          ...item, name: dd.items[String(item.id)]?.name || `Item ${item.id}`,
        })),
        warning: riotHistory.error || '',
      };
    } else {
      result.personal = {
        status: riotHistory.status,
        message: riotHistory.message || 'Histórico pessoal indisponível; usando as heurísticas do Atalaia.',
      };
    }
    return result;
  }
  catch (e) { console.warn('[Coach]', e.message); return { error: 'Não consegui montar o guia desta partida.' }; }
}

const SUMMONER_IDENTITY_TTL = 60 * 1000;
const RIOT_HISTORY_TTL = 6 * 60 * 60 * 1000;
let summonerIdentity = { puuid: '', expiresAt: 0, pending: null, error: false };
let riotHistoryCache = { puuid: '', matches: null, updatedAt: 0, retryAt: 0, loading: false, error: '' };

async function currentSummonerIdentity(lock) {
  if (summonerIdentity.expiresAt > Date.now()) return { puuid: summonerIdentity.puuid, error: summonerIdentity.error };
  if (summonerIdentity.pending) return summonerIdentity.pending;
  summonerIdentity.pending = lcu('GET', '/lol-summoner/v1/current-summoner', lock)
    .then(summoner => {
      const puuid = typeof summoner?.puuid === 'string' ? summoner.puuid : '';
      summonerIdentity = { puuid, error: !puuid, expiresAt: Date.now() + (puuid ? SUMMONER_IDENTITY_TTL : 30000), pending: null };
      return { puuid, error: !puuid };
    })
    .catch(() => {
      summonerIdentity = { puuid: '', error: true, expiresAt: Date.now() + 30000, pending: null };
      return { puuid: '', error: true };
    });
  return summonerIdentity.pending;
}

function ensureRiotHistory(puuid, identityError = false) {
  if (!RIOT_API_KEY) return { status: 'not-configured' };
  if (!puuid) return {
    status: 'identity-error',
    message: identityError ? 'Não consegui obter sua conta do client.' : 'Conta do client indisponível.',
  };
  if (riotHistoryCache.puuid !== puuid) {
    riotHistoryCache = { puuid, matches: null, updatedAt: 0, retryAt: 0, loading: false, error: '' };
  }
  const now = Date.now();
  if (riotHistoryCache.matches && now - riotHistoryCache.updatedAt < RIOT_HISTORY_TTL)
    return { status: 'ready', matches: riotHistoryCache.matches };
  if (riotHistoryCache.loading)
    return { status: riotHistoryCache.matches ? 'stale' : 'loading', matches: riotHistoryCache.matches };
  if (now < riotHistoryCache.retryAt)
    return {
      status: riotHistoryCache.matches ? 'stale' : 'error',
      matches: riotHistoryCache.matches,
      error: riotHistoryCache.error,
      message: `${riotHistoryCache.error ? `Match-V5 (${riotHistoryCache.error}) indisponível` : 'Match-V5 indisponível'}; usando as heurísticas do Atalaia.`,
    };

  const cache = riotHistoryCache;
  riotHistoryCache.loading = true;
  riotHistoryCache.error = '';
  RiotMatch.fetchRecentRankedMatches({
    apiKey: RIOT_API_KEY, region: RIOT_ROUTING_REGION, puuid, count: 10,
  }).then(matches => {
    if (riotHistoryCache !== cache) return;
    cache.matches = RiotMatch.compactPersonalMatches(matches, puuid);
    cache.updatedAt = Date.now();
    cache.retryAt = 0;
    cache.error = '';
  }).catch(error => {
    if (riotHistoryCache !== cache) return;
    const status = Number(error.status) || 0;
    cache.error = status ? `HTTP ${status}` : 'falha de conexão';
    cache.retryAt = Date.now() + (status === 429 ? 2 * 60 * 1000 : 15 * 60 * 1000);
    console.warn(`[Riot Match-V5] Histórico indisponível (${cache.error}).`);
  }).finally(() => {
    if (riotHistoryCache === cache) cache.loading = false;
  });
  return {
    status: riotHistoryCache.matches ? 'stale' : 'loading',
    matches: riotHistoryCache.matches,
    error: riotHistoryCache.error,
  };
}

async function getDDragonGuide(championId, role, enemyIds = [], mapId = 11) {
  const dd = await ddReady();
  if (!dd) throw new Error('Patch indisponível');
  const champion = dd.byKey.get(Number(championId));
  if (!champion) throw new Error('Campeão indisponível');
  const mapKey = String(mapId === 12 ? 12 : 11);
  const describe = id => String(dd.items[String(id)]?.description || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

  // 1) Builds oficiais do Data Dragon (hoje a Riot costuma deixar vazio). 2) Plano por arquétipo do Atalaia.
  let detail = champion;
  if (dd.details.has(champion.id)) detail = dd.details.get(champion.id);
  else {
    try {
      const r = await fetch(`https://ddragon.leagueoflegends.com/cdn/${dd.version}/data/pt_BR/champion/${encodeURIComponent(champion.id)}.json`, { signal: AbortSignal.timeout(6000) });
      if (r.ok) { detail = (await r.json())?.data?.[champion.id] || champion; dd.details.set(champion.id, detail); }
    } catch {}
  }
  const itemInfo = id => { const i = dd.items[String(id)]; return i && i.maps?.[mapKey] !== false && i.gold?.purchasable && !i.hideFromAll && !i.requiredAlly ? { id: Number(id), name: i.name, description: describe(id) } : null; };
  const official = (detail?.recommended || []).filter(set => !set.map || (mapId === 12 ? /ARAM|HA/i.test(String(set.map)) : /SR|CLASSIC/i.test(String(set.map))))
    .flatMap(set => (set.blocks || []).flatMap(block => (block.items || []).map(entry => itemInfo(entry.id)).filter(Boolean)));
  const enemies = enemyIds.map(id => dd.byKey.get(Number(id))).filter(Boolean);
  const plan = Coach.itemPlan({ dd, champ: champion, mapId, enemies });
  const core = official.length ? [...new Map(official.map(i => [i.id, i])).values()].slice(0, 6)
    : plan.path.map(i => ({ id: i.id, name: i.name, description: describe(i.id) }));
  return { patch: dd.version, source: official.length ? 'Riot Data Dragon' : `Atalaia · ${plan.archetypeLabel}`, position: role || '', mapId: Number(mapId),
    archetype: plan.archetypeLabel, core, situational: plan.situational.map(i => ({ ...i, description: describe(i.id) })) };
}

async function ensureChampNames(lock) {
  if (champNames && Object.keys(champNames).length) return champNames;
  if (lock) {
    try {
      const l = await lcu('GET', '/lol-game-data/assets/v1/champion-summary.json', lock);
      if (Array.isArray(l) && l.length) {
        champNames = {};
        l.forEach(c => { if (Number(c.id) > 0) champNames[c.id] = c.name; });
        return champNames;
      }
    } catch {}
  }
  const dd = ensureDD() || await ddReady().catch(() => null);
  if (dd?.champions) {
    champNames = {};
    for (const c of Object.values(dd.champions)) champNames[Number(c.key)] = c.name;
  }
  return champNames;
}

async function getSelect(lock) {
  const ses = await lcu('GET', '/lol-champ-select/v1/session', lock);
  if (!ses || !ses.myTeam) return null;
  await ensureChampNames(lock);
  const c = id => (id > 0 ? { id, name: champNames?.[id] || DD?.byKey?.get(Number(id))?.name || '' } : null);
  const acts = (ses.actions || []).flat();
  const actType = x => String(x?.type || '').toLowerCase();
  const slot = p => {
    const a = acts.find(x => actType(x) === 'pick' && String(x.actorCellId) === String(p.cellId));
    return { champ: c(p.championId || p.championPickIntent), skinId: p.selectedSkinId || 0, locked: !!(a && a.completed) || (!a && p.championId > 0),
      active: !!(a && a.isInProgress), pos: p.assignedPosition || '', me: String(p.cellId) === String(ses.localPlayerCellId) };
  };
  const banActions = acts.filter(a => actType(a) === 'ban' && Number(a.championId) > 0);
  const teamBans = (players, list, isMyTeam) => {
    const ids = [];
    const seen = new Set();
    const add = value => {
      const id = Number(value && typeof value === 'object' ? value.championId ?? value.id : value);
      if (id > 0 && !seen.has(id)) { seen.add(id); ids.push(id); }
    };
    if (Array.isArray(list)) list.forEach(add);
    const cells = new Set(players.map(p => String(p.cellId)));
    const actionIds = banActions.filter(a => typeof a.isAllyAction === 'boolean'
      ? a.isAllyAction === isMyTeam
      : cells.has(String(a.actorCellId))).map(a => Number(a.championId));
    actionIds.forEach(add);
    const declared = Number(ses.bans?.numBans) || 0;
    // Most queues report the match total; some report a per-side value.
    const expectedPerSide = declared > 5 ? Math.ceil(declared / 2) : declared;
    const count = Math.min(5, Math.max(expectedPerSide, ids.length));
    return Array.from({ length: count }, (_, i) => c(Number(ids[i]) || 0));
  };
  const live = acts.find(x => x.isInProgress), ph = ses.timer?.phase;
  const phase = ph === 'FINALIZATION' ? 'Finalizando' : actType(live) === 'ban' ? 'Fase de bans' : actType(live) === 'pick' ? 'Fase de picks'
    : ph === 'PLANNING' ? 'Planejamento' : 'Seleção de campeões';
  const mineLive = acts.find(x => String(x.actorCellId) === String(ses.localPlayerCellId) && x.isInProgress && !x.completed && (actType(x) === 'ban' || actType(x) === 'pick'));
  const turn = mineLive ? actType(mineLive) : null;
  let choices = null;
  if (turn) {
    const l = await lcu('GET', turn === 'ban' ? '/lol-champ-select/v1/bannable-champion-ids' : '/lol-champ-select/v1/pickable-champion-ids', lock);
    if (Array.isArray(l)) choices = l;
  }
  return { turn, choices, phase, timeLeft: Math.max(0, Math.round((ses.timer?.adjustedTimeLeftInPhase || 0) / 1000)),
    mine: ses.myTeam.map(slot), theirs: (ses.theirTeam || []).map(slot),
    bansMine: teamBans(ses.myTeam, ses.bans?.myTeamBans, true), bansTheirs: teamBans(ses.theirTeam || [], ses.bans?.theirTeamBans, false) };
}

async function getRuneRecommendations(championId) {
  if (DEMO) return [];
  const lock = readLock();
  if (!lock || !(championId > 0)) return [];
  try {
    const ses = await lcu('GET', '/lol-champ-select/v1/session', lock);
    if (!ses || !ses.myTeam) return [];
    const player = ses.myTeam.find(p => String(p.cellId) === String(ses.localPlayerCellId));
    const positionData = await lcu('GET', '/lol-perks/v1/recommended-champion-positions', lock);
    const champPositions = positionData?.[String(championId)]?.recommendedPositions || [];
    const assigned = String(player?.assignedPosition || '').toUpperCase();
    const positions = [...new Set([assigned, ...champPositions].filter(p => ['TOP','JUNGLE','MIDDLE','BOTTOM','UTILITY'].includes(p)))];
    if (!positions.length) positions.push('MIDDLE');

    const flow = await lcu('GET', '/lol-gameflow/v1/session', lock);
    const mapId = Number(flow?.gameData?.queue?.mapId) || 11;
    let pages = [], position = positions[0];
    for (const candidate of positions) {
      const result = await lcu('GET', `/lol-perks/v1/recommended-pages/champion/${championId}/position/${candidate}/map/${mapId}`, lock);
      const found = Array.isArray(result) ? result : Array.isArray(result?.recommendedPages) ? result.recommendedPages : [];
      if (found.length) { pages = found; position = candidate; break; }
    }
    if (!pages.length) return [];

    const [stylesData, perksData] = await Promise.all([
      lcu('GET', '/lol-game-data/assets/v1/perkstyles.json', lock),
      lcu('GET', '/lol-game-data/assets/v1/perks.json', lock),
    ]);
    const styles = stylesData?.styles || [];
    const styleNames = new Map(styles.map(s => [Number(s.id), s.name]));
    const perkNames = new Map();
    const addPerks = value => {
      if (Array.isArray(value)) value.forEach(p => { if (p?.id != null && p?.name) perkNames.set(Number(p.id), p.name); });
    };
    addPerks(perksData);
    for (const style of styles) for (const slot of style.slots || []) addPerks(slot.runes);
    return pages.map((page, index) => {
      const pagePerks = Array.isArray(page.perks) ? page.perks : [];
      const perkIds = pagePerks.length ? pagePerks.map(p => Number(typeof p === 'object' ? p.id : p))
        : (page.selectedPerkIds || page.perkIds || []).map(Number);
      const primaryId = Number(page.primaryPerkStyleId || page.primaryStyleId || 0);
      const secondaryId = Number(page.secondaryPerkStyleId || page.subStyleId || page.secondaryStyleId || 0);
      const keystone = page.keystone || {};
      const keystoneId = Number(keystone.id || page.keystoneId || perkIds[0] || 0);
      return {
        index, position, name: page.name || page.title || `${styleNames.get(primaryId) || 'Runas'} + ${styleNames.get(secondaryId) || 'secundaria'}`,
        primaryStyleId: primaryId, primaryStyleName: page.primaryPerkStyleName || styleNames.get(primaryId) || 'Principal',
        subStyleId: secondaryId, subStyleName: page.secondaryPerkStyleName || styleNames.get(secondaryId) || 'Secundaria',
        keystoneId, keystoneName: keystone.name || perkNames.get(keystoneId) || page.keystoneName || '',
        perkIds, perkNames: pagePerks.map(p => typeof p === 'object' ? p.name || perkNames.get(Number(p.id)) || '' : perkNames.get(Number(p)) || '').filter(Boolean),
      };
    }).filter(page => page.primaryStyleId && page.subStyleId && page.perkIds.length >= 9);
  } catch { return []; }
}

async function applyRuneRecommendation(body) {
  if (DEMO) return { ok: false, error: 'As runas nao podem ser aplicadas no modo demonstracao.' };
  const lock = readLock();
  const primaryStyleId = Number(body.primaryStyleId), subStyleId = Number(body.subStyleId);
  const selectedPerkIds = Array.isArray(body.perkIds) ? body.perkIds.map(Number) : [];
  if (!lock) return { ok: false, error: 'Client do LoL fechado.' };
  if (!(primaryStyleId > 0) || !(subStyleId > 0) || selectedPerkIds.length !== 9 || selectedPerkIds.some(id => !(id > 0)))
    return { ok: false, error: 'A pagina de runas recebida pelo client esta incompleta.' };

  const name = 'Atalaia - Runas';
  const pageBody = { name, isTemporary: true, primaryStyleId, subStyleId, selectedPerkIds };
  const bad = r => r && r.httpStatus >= 400 ? r.message || `Erro do client (${r.httpStatus}).` : null;
  try {
    const pages = await lcu('GET', '/lol-perks/v1/pages', lock);
    if (!Array.isArray(pages)) return { ok: false, error: 'Nao consegui ler suas paginas de runas.' };
    const pageIdsBefore = new Set(pages.map(p => Number(p.id)));
    let managedId = 0;
    try { managedId = Number(JSON.parse(fs.readFileSync(RUNE_PAGE_FILE, 'utf8')).id) || 0; } catch {}
    const owned = pages.find(p => Number(p.id) === managedId && p.name === name && p.isEditable !== false);
    let result;
    if (owned) result = await lcu('PUT', `/lol-perks/v1/pages/${owned.id}`, lock, { ...owned, ...pageBody, current: true });
    else result = await lcu('POST', '/lol-perks/v1/pages', lock, { ...pageBody, current: true });
    const error = bad(result);
    if (error) return { ok: false, error: /limit|maximum|full|limite/i.test(error) ? 'O client atingiu o limite de paginas de runas. Remova uma pagina e tente novamente.' : error };

    let pageId = Number(result?.id || result?.pageId || owned?.id || 0);
    if (!pageId) {
      const latest = await lcu('GET', '/lol-perks/v1/pages', lock);
      pageId = Number(latest?.find(p => p.name === name && p.isTemporary && !pageIdsBefore.has(Number(p.id)))?.id || 0);
    }
    if (!pageId) return { ok: false, error: 'O client recebeu a pagina, mas nao consegui confirmar qual ficou selecionada.' };
    fs.writeFileSync(RUNE_PAGE_FILE, JSON.stringify({ id: pageId }), { mode: 0o600 });
    const selected = await lcu('PUT', '/lol-perks/v1/currentpage', lock, pageId);
    const selectError = bad(selected);
    if (selectError) return { ok: false, error: selectError };
    return { ok: true };
  } catch { return { ok: false, error: 'Nao consegui aplicar as runas no client do LoL.' }; }
}

const icons = new Map();
const splashes = new Map();
const itemIcons = new Map();
let lastTeams = null;

// ---------- estado + SSE ----------
let state = { client: false, phase: 'None', queue: null, ready: null };
const clients = new Set();
let pollInFlight = false;

function set(next) {
  if (JSON.stringify(next) === JSON.stringify(state)) return;
  state = next;
  for (const res of clients) res.write(`data: ${JSON.stringify(state)}\n\n`);
}

async function poll() {
  if (pollInFlight) return;
  pollInFlight = true;
  const lock = readLock();
  if (!lock) { set({ client: false, phase: 'None', queue: null, ready: null }); pollInFlight = false; return; }
  try {
    const phase = await lcu('GET', '/lol-gameflow/v1/gameflow-phase', lock);
    if (typeof phase !== 'string') throw new Error('O client retornou uma fase inválida.');
    let queue = null, ready = null, select = null;
    if (phase === 'Matchmaking') {
      const s = await lcu('GET', '/lol-matchmaking/v1/search', lock);
      if (s?.httpStatus >= 400) throw new Error('Não foi possível ler o estado da fila.');
      if (s) queue = { elapsed: Math.round(s.timeInQueue || 0), estimated: Math.round(s.estimatedQueueTime || 0) };
    }
    if (phase === 'ReadyCheck') {
      const r = await lcu('GET', '/lol-matchmaking/v1/ready-check', lock);
      if (r?.httpStatus >= 400 || typeof r?.playerResponse !== 'string')
        throw new Error('Não foi possível ler a confirmação da partida.');
      ready = { response: r.playerResponse };
    }
    if (phase === 'ChampSelect') {
      select = await getSelect(lock);
      if (select) lastTeams = { mine: select.mine, theirs: select.theirs };
    }
    let game = null;
    if (phase === 'GameStart' || phase === 'InProgress' || phase === 'Reconnect') {
      const g = await liveStats();
      const active = g?.activePlayer || {}, players = g?.allPlayers || [];
      const normId = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const me = players.find(p => (active.riotId && p.riotId === active.riotId) ||
        (active.riotIdGameName && normId(p.riotIdGameName) === normId(active.riotIdGameName) && p.riotIdTagLine === active.riotIdTagLine) ||
        (active.summonerName && p.summonerName === active.summonerName));
      const liveChamp = p => championDisplay(p?.rawChampionName ? String(p.rawChampionName).replace(/^game_character_displayname_/i, '') : p?.championName);
      const fallback = lastTeams?.mine?.find(p => p.me)?.champ;
      const selfChamp = liveChamp(me) || fallback || null;
      const enemyPlayers = me?.team ? players.filter(p => p.team && p.team !== me.team) : [];
      const enemies = enemyPlayers.length ? enemyPlayers.map(p => ({ champ: liveChamp(p), position: p.position || '' }))
        : (lastTeams?.theirs || []).filter(p => p.champ).map(p => ({ champ: p.champ, position: p.pos || '' }));
      const itemList = list => (list || []).filter(i => i.itemID > 0).map(i => ({ id: i.itemID, name: i.displayName, count: i.count || 1, slot: i.slot }));
      const items = itemList(me?.items);
      const mapId = /aram|howling abyss/i.test(`${g?.gameData?.gameMode || ''} ${g?.gameData?.mapName || ''}`) ? 12 : 11;
      const position = String(me?.position || lastTeams?.mine?.find(p => p.me)?.pos || '').toUpperCase();
      const time = Math.floor(g?.gameData?.gameTime || 0);
      game = { loaded: !!(g?.activePlayer && g?.gameData), time, mapId, teams: lastTeams,
        self: { champ: selfChamp, skinId: me?.skinID || 0, gold: Math.floor(active.currentGold || 0), level: me?.level || active.level || 0,
          position, items }, enemies };
      let puuid = '', riotHistory = null;
      if (game.loaded && RIOT_API_KEY && mapId !== 12) {
        const identity = await currentSummonerIdentity(lock);
        puuid = identity.puuid;
        riotHistory = ensureRiotHistory(puuid, identity.error);
      }
      if (game.loaded) {
        const sc = x => ({ kills: x?.scores?.kills || 0, deaths: x?.scores?.deaths || 0, assists: x?.scores?.assists || 0, cs: x?.scores?.creepScore || 0 });
        const coachEnemies = enemyPlayers.length
          ? enemyPlayers.map(p => ({ champId: liveChamp(p)?.id, position: p.position || '', items: itemList(p.items),
              live: { level: p.level || 0, ...sc(p), isDead: !!p.isDead, respawnTimer: p.respawnTimer || 0 } }))
          : enemies.map(e => ({ champId: e.champ?.id, position: e.position, items: [] }));
        game.coach = makeCoach({
          self: { champId: selfChamp?.id, position, items, level: game.self.level, ...sc(me) },
          enemies: coachEnemies, time, mapId, puuid, riotHistory,
        });
      }
    }
    if (['Lobby', 'Matchmaking', 'ReadyCheck'].includes(phase)) lastTeams = null;
    if (!['GameStart', 'InProgress', 'Reconnect', 'WaitingForStats'].includes(phase)) coachTarget = 0;
    if (phase === 'ChampSelect') ensureDD();
    set({ client: true, phase: phase || 'None', queue, ready, select, game });
  } catch {
    dropLock();
    set({ client: false, phase: 'None', queue: null, ready: null });
  } finally { pollInFlight = false; }
}

async function respond(action) {
  if (DEMO) { demo.acc = action === 'accept'; return true; }
  const lock = readLock();
  if (!lock) return false;
  try {
    const result = await lcu('POST', `/lol-matchmaking/v1/ready-check/${action}`, lock);
    if (result?.httpStatus >= 400) return false;
    poll(); return true;
  }
  catch { return false; }
}

async function queueAction(action, queueId) {
  if (!['start', 'cancel'].includes(action)) return { ok: false, error: 'Ação de fila inválida.' };
  if (action === 'start' && !QUEUE_IDS.has(+queueId)) return { ok: false, error: 'Esse modo de jogo não está disponível no Atalaia.' };
  if (DEMO) { demo.t = action === 'start' ? 3 : 0; demo.acc = false; demoTick(); return { ok: true }; }
  const lock = readLock();
  if (!lock) return { ok: false, error: 'Client fechado' };
  const phase = await lcu('GET', '/lol-gameflow/v1/gameflow-phase', lock);
  const failed = r => r && r.httpStatus >= 400 ? r.message || r.error || `Erro do client (${r.httpStatus})` : null;
  if (action === 'cancel') {
    const r = await lcu('DELETE', '/lol-lobby/v2/lobby/matchmaking/search', lock);
    const error = failed(r);
    if (error) return { ok: false, error };
    poll();
    return { ok: true };
  }
  if (!['Lobby', 'None'].includes(phase)) return { ok: false, error: 'A fila só pode começar quando o client estiver no lobby.' };
  const lobby = await lcu('GET', '/lol-lobby/v2/lobby', lock);
  const currentQueue = +(lobby?.gameConfig?.queueId || lobby?.queueId || 0);
  if (currentQueue && currentQueue !== +queueId)
    return { ok: false, error: 'O client já está em um lobby de outro modo. Saia dele ou escolha o mesmo modo.' };
  if (!currentQueue) {
    const created = await lcu('POST', '/lol-lobby/v2/lobby', lock, { queueId: +queueId });
    const error = failed(created);
    if (error) return { ok: false, error };
  }
  const started = await lcu('POST', '/lol-lobby/v2/lobby/matchmaking/search', lock);
  const error = failed(started);
  if (error) return { ok: false, error };
  poll();
  return { ok: true };
}

async function availableQueues() {
  const fallback = [...QUEUE_LABELS].map(([queueId, name]) => ({ queueId, name }));
  const lock = readLock();
  if (!lock) return fallback;
  try {
    const data = await lcu('GET', '/lol-lobby/v2/available-queues', lock);
    if (!Array.isArray(data)) return fallback;
    const found = data
      .map(q => ({ queueId: Number(q.queueId), name: QUEUE_LABELS.get(Number(q.queueId)) }))
      .filter(q => q.name);
    return found.length ? found : fallback;
  } catch { return fallback; }
}

async function setLobbyRoles(first, second) {
  if (DEMO) return { ok: true };
  const lock = readLock();
  if (!lock) return { ok: false, error: 'Client fechado' };
  const valid = new Set(['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY', 'FILL', 'UNSELECTED']);
  const firstPreference = valid.has(String(first).toUpperCase()) ? String(first).toUpperCase() : 'FILL';
  const secondPreference = valid.has(String(second).toUpperCase()) ? String(second).toUpperCase() : 'UNSELECTED';
  const r = await lcu('PUT', '/lol-lobby/v2/lobby/members/localMember/position-preferences', lock, { firstPreference, secondPreference });
  if (r?.httpStatus >= 400) return { ok: false, error: r.message || 'Não consegui definir as rotas.' };
  return { ok: true };
}

async function clientOverview() {
  if (DEMO) {
    const dd = ensureDD();
    return {
      connected: true,
      profile: { name: 'AtalaiaDemo', tag: 'BR1', level: 247, iconId: 29 },
      ranks: [
        { queue: 'Solo/Duo', tier: 'EMERALD', division: 'II', leaguePoints: 64, wins: 48, losses: 39 },
        { queue: 'Flex', tier: 'GOLD', division: 'I', leaguePoints: 82, wins: 19, losses: 14 },
      ],
      lobby: { active: true, queueId: 420, queueName: 'Ranqueada Solo/Duo',
        members: [{ name: 'AtalaiaDemo', tag: 'BR1', isLeader: true }], invitations: 0 },
      onlineFriends: [
        { name: 'Kaelen', tag: 'BR1', status: 'inGame' },
        { name: 'Vespera', tag: '007', status: 'Online' },
        { name: 'Drakon', tag: 'LOL', status: 'inQueue' },
      ],
      recentMatches: [
        { championId: 103, championName: 'Ahri', win: true, kills: 11, deaths: 2, assists: 9, duration: 1740, queue: 'Ranqueada Solo/Duo', date: Date.now() - 3600e3 },
        { championId: 157, championName: 'Yasuo', win: false, kills: 6, deaths: 7, assists: 4, duration: 1980, queue: 'Ranqueada Solo/Duo', date: Date.now() - 9200e3 },
        { championId: 222, championName: 'Jinx', win: true, kills: 14, deaths: 3, assists: 8, duration: 1620, queue: 'ARAM', date: Date.now() - 18000e3 },
      ],
      ownedChampions: dd ? Object.keys(dd.champions).length : DEMO_C.length,
      collection: DEMO_C.map(([id, name], idx) => ({ id, name, masteryLevel: 7 - (idx % 4), masteryPoints: (12 - idx) * 14500 })),
      rerolls: 2,
      currency: { blueEssence: 18450, riotPoints: 1350 },
    };
  }
  const lock = readLock();
  if (!lock) return { connected: false };
  const safeGet = async route => {
    try { const value = await lcu('GET', route, lock); return value?.httpStatus >= 400 ? null : value; }
    catch { return null; }
  };
  const [summoner, lobby, friends, championList, rerolls] = await Promise.all([
    safeGet('/lol-summoner/v1/current-summoner'),
    safeGet('/lol-lobby/v2/lobby'),
    safeGet('/lol-chat/v1/friends'),
    safeGet('/lol-champions/v1/owned-champions-minimal'),
    safeGet('/lol-summoner/v1/current-summoner/rerollPoints'),
  ]);
  if (!summoner) return { connected: false };
  if (!champNames) {
    const summary = await safeGet('/lol-game-data/assets/v1/champion-summary.json');
    if (Array.isArray(summary) && summary.length) { champNames = {}; summary.forEach(c => { champNames[c.id] = c.name; }); }
  }
  const puuid = String(summoner.puuid || '');
  const [ranked, blueEssenceWallet, riotPointsWallet, history] = await Promise.all([
    puuid ? safeGet(`/lol-ranked/v1/ranked-stats/${encodeURIComponent(puuid)}`) : null,
    safeGet('/lol-inventory/v1/wallet/BE'),
    safeGet('/lol-inventory/v1/wallet/RP'),
    puuid ? safeGet(`/lol-match-history/v1/products/lol/${encodeURIComponent(puuid)}/matches?begIndex=0&endIndex=5`) : null,
  ]);
  const queueMap = ranked?.queueMap || {};
  const ranks = Object.entries(queueMap).filter(([key]) => key.includes('RANKED')).map(([key, value]) => ({
    queue: key === 'RANKED_SOLO_5x5' ? 'Solo/Duo' : key === 'RANKED_FLEX_SR' ? 'Flex' : key.replaceAll('_', ' '),
    tier: value?.tier || 'UNRANKED', division: value?.division || '', leaguePoints: Number(value?.leaguePoints || 0),
    wins: Number(value?.wins || 0), losses: Number(value?.losses || 0),
  }));
  const memberList = Array.isArray(lobby?.members) ? lobby.members : [];
  const friendList = Array.isArray(friends) ? friends : [];
  const ownedRows = Array.isArray(championList) ? championList : Array.isArray(championList?.champions) ? championList.champions : [];
  const collection = ownedRows.map(row => {
    const id = Number(typeof row === 'number' || typeof row === 'string' ? row : row?.id ?? row?.championId ?? row?.key);
    if (!(id > 0)) return null;
    return { id, name: champNames?.[id] || row?.name || `Campeão ${id}`,
      masteryLevel: Number(row?.championLevel || row?.level || 0), masteryPoints: Number(row?.championPoints || row?.points || 0) };
  }).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name, 'pt'));
  const online = friendList.filter(f => String(f.availability || '').toLowerCase() === 'online').slice(0, 40).map(f => ({
    name: f.gameName || f.name || f.summonerName || 'Jogador', tag: f.gameTag || f.tagLine || '',
    status: f.lol?.gameStatus || f.statusMessage?.body || 'Online',
  }));
  const currencyValue = value => {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    for (const key of ['quantity', 'amount', 'balance', 'value']) {
      const amount = Number(value?.[key]); if (Number.isFinite(amount)) return amount;
    }
    return null;
  };
  const queueId = Number(lobby?.gameConfig?.queueId || lobby?.queueId || 0);
  const gameList = history?.games?.games || history?.games || [];
  const recentMatches = Array.isArray(gameList) ? gameList.slice(0, 5).map(game => {
    const identities = game.participantIdentities || [];
    const playerId = identities.find(x => x.player?.puuid === puuid)?.participantId;
    const participant = (game.participants || []).find(x => x.puuid === puuid) || (game.participants || []).find(x => x.participantId === playerId);
    if (!participant) return null;
    const champId = Number(participant.championId || participant.championID || 0);
    return { championId: champId, championName: champNames?.[champId] || `Campeão ${champId}`,
      win: !!(participant.stats?.win), kills: Number(participant.stats?.kills || 0), deaths: Number(participant.stats?.deaths || 0),
      assists: Number(participant.stats?.assists || 0), duration: Number(game.gameDuration || 0),
      queue: QUEUE_LABELS.get(Number(game.queueId)) || 'Partida', date: Number(game.gameCreation || 0) };
  }).filter(Boolean) : [];
  return {
    connected: true,
    profile: {
      name: summoner.gameName || summoner.displayName || summoner.summonerName || 'Invocador',
      tag: summoner.tagLine || '', level: Number(summoner.summonerLevel || 0), iconId: Number(summoner.profileIconId || 0),
    },
    ranks,
    lobby: { active: !!queueId, queueId, queueName: QUEUE_LABELS.get(queueId) || (queueId ? `Fila ${queueId}` : 'Sem grupo'),
      members: memberList.map(m => ({ name: m.gameName || m.summonerName || m.name || 'Jogador', tag: m.gameTag || m.tagLine || '', isLeader: !!m.isLeader })),
      invitations: Array.isArray(lobby?.invitations) ? lobby.invitations.length : 0 },
    onlineFriends: online,
    recentMatches,
    ownedChampions: collection.length || (Array.isArray(championList) ? championList.length : null),
    collection,
    rerolls: rerolls ? Number(rerolls.pointsToReroll ?? rerolls.currentPoints ?? rerolls.points ?? 0) : null,
    currency: { blueEssence: currencyValue(blueEssenceWallet), riotPoints: currencyValue(riotPointsWallet) },
  };
}

const DEMO_C = [[103,'Ahri'],[86,'Garen'],[222,'Jinx'],[99,'Lux'],[412,'Thresh'],[157,'Yasuo'],[238,'Zed'],[64,'Lee Sin'],[67,'Vayne'],[266,'Aatrox'],[17,'Teemo'],[122,'Darius'],[141,'Kayn'],[875,'Sett']];
function demoSelect(i) {
  const c = k => ({ id: DEMO_C[k][0], name: DEMO_C[k][1] });
  const shown = i < 3 ? 0 : Math.min(5, i - 2), pos = ['top', 'jungle', 'middle', 'bottom', 'utility'];
  const team = off => pos.map((p, j) => ({ champ: j < shown ? c(off + j) : null, locked: j < shown - 1 || i >= 7,
    active: j === shown - 1 && i < 7, pos: off ? '' : p, me: !off && j === 2 }));
  const nb = Math.min(2, i), nt = Math.min(2, Math.max(0, i - 1));
  const turn = i < 3 ? 'ban' : i === 5 ? 'pick' : null;
  return { turn, choices: turn ? DEMO_C.map(x => x[0]) : null, phase: i < 3 ? 'Fase de bans' : i < 7 ? 'Fase de picks' : 'Finalizando', timeLeft: 30 - i * 3,
    mine: team(0), theirs: team(5), bansMine: [0, 1].map(k => (k < nb ? c(10 + k) : null)), bansTheirs: [0, 1].map(k => (k < nt ? c(12 + k) : null)) };
}

// ---------- modo demo (simula uma fila completa, sem o client) ----------
const demo = { t: 0, acc: false };
function demoTick() {
  const t = demo.t++ % 44;
  if (t === 10) demo.acc = false;
  if (t < 3) return set({ client: true, phase: 'Lobby', queue: null, ready: null });
  if (t < 10) return set({ client: true, phase: 'Matchmaking', queue: { elapsed: t - 3, estimated: 40 }, ready: null });
  if (t < 18) return set({ client: true, phase: 'ReadyCheck', queue: null, ready: { response: demo.acc ? 'Accepted' : 'None' } });
  if (t < 30) {
    if (!demo.acc) return set({ client: true, phase: 'Lobby', queue: null, ready: null });
    const select = demoSelect(Math.min(7, Math.floor((t - 18) * 8 / 12)));
    lastTeams = { mine: select.mine, theirs: select.theirs };
    return set({ client: true, phase: 'ChampSelect', queue: null, ready: null, select });
  }
  if (!demo.acc) return set({ client: true, phase: 'Lobby', queue: null, ready: null });
  const roles = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'];
  const demoSelf = lastTeams?.mine?.find(p => p.me)?.champ || null;
  const demoGame = { self: { champ: demoSelf, skinId: 0, gold: 1350, level: 8, position: 'MIDDLE', items: [] },
    enemies: (lastTeams?.theirs || []).filter(p => p.champ).map((p, i) => ({ champ: p.champ, position: roles[i] || '' })) };
  const demoCoach = time => makeCoach({ self: { champId: demoSelf?.id, position: 'MIDDLE', items: [], level: 8, kills: 2, deaths: 1, assists: 3, cs: 62 },
    enemies: demoGame.enemies.map(e => ({ champId: e.champ?.id, position: e.position, items: [], live: { level: 7, kills: 1, deaths: 2, assists: 0, cs: 55, isDead: false, respawnTimer: 0 } })), time, mapId: 11 });
  if (t < 34) return set({ client: true, phase: 'GameStart', queue: null, ready: null, game: { ...demoGame, loaded: false, time: 0, teams: lastTeams } });
  if (t < 42) return set({ client: true, phase: 'InProgress', queue: null, ready: null, game: { ...demoGame, loaded: true, time: (t - 34) * 7, teams: lastTeams, coach: demoCoach((t - 34) * 7) } });
  return set({ client: true, phase: 'Lobby', queue: null, ready: null });
}

// ---------- servidor HTTP (só rede local + token) ----------
const isLan = a => /^(::ffff:)?(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|^::1$/.test(a || '');
const isLocal = a => /^(::ffff:)?127\.|^::1$/.test(a || '');
const isPairingAddress = address => net.isIPv4(address) && isLan(address) && !address.startsWith('127.');
const PID_FILE = path.join(DATA_DIR, '.pid');
const dgram = require('dgram');
const { exec } = require('child_process');
function openPair() {
  if (!process.argv.includes('--abrir')) return;
  const u = `http://localhost:${PORT}/pareamento`;
  exec(process.platform === 'win32' ? `start "" "${u}"` : process.platform === 'darwin' ? `open "${u}"` : `xdg-open "${u}"`);
}
let routeIp = null;
function detectRoute() {
  try {
    const sock = dgram.createSocket('udp4');
    sock.on('error', () => { try { sock.close(); } catch {} });
    sock.connect(80, '1.1.1.1', () => { try { routeIp = sock.address().address; } catch {} try { sock.close(); } catch {} });
  } catch {}
}
detectRoute(); setInterval(detectRoute, 10000);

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

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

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
<p style="color:#9c9fc4;font-size:12px">Se não abrir no celular, execute <b>scripts\\windows\\liberar-firewall.bat</b>.</p></main>
`;
}

async function handleRequest(req, res) {
  if (!isLan(req.socket.remoteAddress)) { res.writeHead(403).end(); return; }
  const url = new URL(req.url, 'http://x');

  if (url.pathname === '/pareamento' && isLocal(req.socket.remoteAddress)) {
    const ips = lanIps();
    const requestedIp = url.searchParams.get('ip') || '';
    if (isPairingAddress(requestedIp)) {
      ips.unshift({ name: 'IP informado', address: requestedIp, bad: false });
    }
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; base-uri 'none'",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    });
    return res.end(pairPage(ips));
  }

  if (url.pathname === '/') {
    const page = [path.join(PROJECT_ROOT, 'public', 'index.html'), path.join(PROJECT_ROOT, 'index.html')].find(p => fs.existsSync(p));
    fs.readFile(page || '', (err, data) => {
      if (err) { res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Atalaia: não achei public/index.html na pasta do projeto.'); }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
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
    return res.end(`<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body style="font-family:system-ui;background:#060A12;color:#E7EEF5;padding:32px;line-height:1.7"><h2>Atalaia: o celular alcançou o PC ✓</h2><p>Rede e porta ${PORT} funcionando.</p><p>Token: <b>${t == null ? 'não enviado' : t === TOKEN ? 'válido ✓' : 'inválido ✗ (escaneie o QR de novo)'}</b></p>`);
  }
  if (url.searchParams.get('t') !== TOKEN) { res.writeHead(401).end(); return; }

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
      : Object.entries(champNames || {}).map(([id, name]) => ({ id: +id, name })).filter(c => c.id > 0);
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
    coachTarget = Number(b.championId) > 0 ? Number(b.championId) : 0;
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
  const profileIcon = /^\/profile-icon\/(\d+)\.jpg$/.exec(url.pathname);
  if (profileIcon) {
    const key = `profile_${profileIcon[1]}`;
    if (!icons.has(key)) {
      const lock = readLock();
      if (!lock) { res.writeHead(404).end(); return; }
      try {
        const r = await lcuRaw(`/lol-game-data/assets/v1/profile-icons/${profileIcon[1]}.jpg`, lock);
        if (r.status !== 200) { res.writeHead(404).end(); return; }
        icons.set(key, r);
      } catch { res.writeHead(502).end(); return; }
    }
    const r = icons.get(key);
    res.writeHead(200, { 'Content-Type': r.type || 'image/jpeg', 'Cache-Control': 'max-age=86400' });
    return res.end(r.body);
  }
  const ic = /^\/champ\/(\d+)\.png$/.exec(url.pathname);
  if (ic) {
    if (!icons.has(ic[1])) {
      const lock = readLock();
      if (lock) {
        try {
          const r = await lcuRaw(`/lol-game-data/assets/v1/champion-icons/${ic[1]}.png`, lock);
          if (r.status === 200) icons.set(ic[1], r);
        } catch {}
      }
      if (!icons.has(ic[1])) {
        const dd = ensureDD();
        const c = dd?.byKey?.get(Number(ic[1]));
        if (c) { res.writeHead(302, { Location: `https://ddragon.leagueoflegends.com/cdn/${dd.version}/img/champion/${c.id}.png` }).end(); return; }
        res.writeHead(404).end(); return;
      }
    }
    const r = icons.get(ic[1]);
    res.writeHead(200, { 'Content-Type': r.type || 'image/png', 'Cache-Control': 'max-age=86400' });
    return res.end(r.body);
  }
  const splash = /^\/champ-splash\/(\d+)\/(\d+)\.jpg$/.exec(url.pathname);
  if (splash) {
    const key = `${splash[1]}_${splash[2]}`;
    if (!splashes.has(key)) {
      const lock = readLock();
      if (lock) {
        try {
          const splashId = Number(splash[1]) * 1000 + Number(splash[2]);
          const r = await lcuRaw(`/lol-game-data/assets/v1/champion-splashes/${splash[1]}/${splashId}.jpg`, lock);
          if (r.status === 200) splashes.set(key, r);
        } catch {}
      }
      if (!splashes.has(key)) {
        const dd = ensureDD();
        const c = dd?.byKey?.get(Number(splash[1]));
        if (c) { res.writeHead(302, { Location: `https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${c.id}_${Number(splash[2])}.jpg` }).end(); return; }
        res.writeHead(404).end(); return;
      }
    }
    const r = splashes.get(key);
    res.writeHead(200, { 'Content-Type': r.type || 'image/jpeg', 'Cache-Control': 'max-age=86400' });
    return res.end(r.body);
  }
  const item = /^\/item\/(\d+)\.png$/.exec(url.pathname);
  if (item) {
    if (!itemIcons.has(item[1])) {
      const lock = readLock();
      if (lock) {
        try {
          const r = await lcuRaw(`/lol-game-data/assets/v1/items/${item[1]}.png`, lock);
          if (r.status === 200) itemIcons.set(item[1], r);
        } catch {}
      }
      if (!itemIcons.has(item[1])) {
        const dd = ensureDD() || await ddReady().catch(() => null);
        if (dd) { res.writeHead(302, { Location: `https://ddragon.leagueoflegends.com/cdn/${dd.version}/img/item/${item[1]}.png` }).end(); return; }
        res.writeHead(404).end(); return;
      }
    }
    const r = itemIcons.get(item[1]);
    res.writeHead(200, { 'Content-Type': r.type || 'image/png', 'Cache-Control': 'max-age=86400' });
    return res.end(r.body);
  }
  if (url.pathname === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(`data: ${JSON.stringify(state)}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (req.method === 'POST' && (url.pathname === '/accept' || url.pathname === '/decline')) {
    const ok = await respond(url.pathname.slice(1));
    res.writeHead(ok ? 200 : 502).end();
    return;
  }
  res.writeHead(404).end();
}

http.createServer((req, res) => {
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
}).on('error', e => {
  if (e.code !== 'EADDRINUSE') throw e;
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
setInterval(() => clients.forEach(r => r.write(': ping\n\n')), 15000);
setInterval(DEMO ? demoTick : poll, 1000);
