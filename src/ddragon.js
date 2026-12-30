'use strict';
// Data Dragon: campeões e itens do patch atual, com cache e nova tentativa automática.
const fs = require('fs');
const path = require('path');
const Coach = require('./coach');
const { DATA_DIR } = require('./config');

// ---------- Data Dragon (patch atual) ----------
// Carrega champion.json + item.json (pt_BR para exibir, en_US para casar os nomes do guia). Tenta de novo sozinho se falhar.
// Mantem o ultimo patch conhecido em cache perpetuo: se a rede cair, o coach continua
// funcionando com builds estaticos por archetipo em vez de bloquear tudo.
// O payload tambem vai para data/ddragon-cache.json: no proximo start (ou sem
// internet) o coach guia com o snapshot local em vez de baixar MBs de novo.
const DD_TTL = 6 * 60 * 60 * 1000;
const DD_CACHE_FILE = path.join(DATA_DIR, 'ddragon-cache.json');
let DD = null, ddLoading = null, ddFailAt = 0, ddLastOk = null;

// Reconstrói os Maps a partir do JSON persistido (Map não sobrevive ao JSON.stringify).
function hydrate(payload) {
  const byKey = new Map(Object.values(payload.champions || {}).map(c => [Number(c.key), c]));
  const byEnName = new Map(payload.byEnName || []);
  return { at: payload.at, version: payload.version, champions: payload.champions || {}, byKey,
    items: payload.items || {}, byEnName, details: new Map() };
}

// Grava o snapshot do patch com escrita atômica (tmp + rename); falha aqui nunca
// derruba a carga da rede — é só um atalho para os próximos starts.
async function persistDD(data) {
  const payload = { version: data.version, at: data.at, champions: data.champions, items: data.items, byEnName: [...data.byEnName] };
  const tmp = `${DD_CACHE_FILE}.tmp`;
  try {
    await fs.promises.writeFile(tmp, JSON.stringify(payload));
    await fs.promises.rename(tmp, DD_CACHE_FILE);
  } catch (error) { console.warn('[DataDragon] nao consegui salvar o cache local:', error.message); }
}

// Tenta restaurar o snapshot local uma vez por processo, sem bloquear o start.
// A promessa fica em ddLoading: ensureDD/ddReady esperam a restauração em vez
// de disparar um fetch que competiria com a leitura local (e venceria, baixando
// MBs à toa num start com snapshot fresco).
function loadPersistedDD() {
  ddLoading = fs.promises.readFile(DD_CACHE_FILE, 'utf8').then(text => {
    const payload = JSON.parse(text);
    if (!payload?.version || !payload?.champions || DD) return;
    const data = hydrate(payload);
    DD = data; ddLastOk = data;
    console.log(`Data Dragon restaurado do cache local (patch ${data.version}).`);
  }).catch(() => { /* sem cache local ou ilegível: a rede resolve na primeira carga */ })
    .finally(() => { ddLoading = null; });
}
loadPersistedDD();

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
  const data = { at: Date.now(), version, champions: champs.data || {}, byKey, items: itemsPt.data || {}, byEnName, details: new Map() };
  DD = data;
  ddLastOk = data;
  ddFailAt = 0;
  console.log(`Data Dragon carregado (patch ${version}).`);
  await persistDD(data);
  return data;
}
function ensureDD() {
  const fresh = DD && Date.now() - DD.at < DD_TTL;
  if (!fresh && !ddLoading && Date.now() - ddFailAt > 20000) {
    ddLoading = fetchDD()
      .then(() => { /* fetchDD já loga o patch carregado */ })
      .catch(e => { ddFailAt = Date.now(); console.warn(`[DataDragon] ${e.message}. Nova tentativa em 20s.`); })
      .finally(() => { ddLoading = null; });
  }
  return DD || ddLastOk; // devolve o cache antigo ou o ultimo valido se nunca carregou
}
async function ddReady(timeoutMs = 3000) {
  ensureDD();
  const loading = ddLoading;
  if (loading) {
    if (timeoutMs > 0) {
      let timer = null;
      try {
        return await Promise.race([
          loading.then(() => DD || ddLastOk),
          new Promise(resolve => { timer = setTimeout(() => resolve(DD || ddLastOk), timeoutMs); }),
        ]);
      } finally { if (timer) clearTimeout(timer); }
    }
    await loading;
  }
  return DD || ddLastOk;
}
const currentDD = () => DD || ddLastOk;
const ddStale = () => Boolean(DD && Date.now() - DD.at >= DD_TTL);
const ddFailed = () => Boolean(ddFailAt);

module.exports = { ensureDD, ddReady, currentDD, ddFailed };
