'use strict';
// Data Dragon: campeões e itens do patch atual, com cache e nova tentativa automática.
const Coach = require('./coach');

// ---------- Data Dragon (patch atual) ----------
// Carrega champion.json + item.json (pt_BR para exibir, en_US para casar os nomes do guia). Tenta de novo sozinho se falhar.
// Mantem o ultimo patch conhecido em cache perpetuo: se a rede cair, o coach continua
// funcionando com builds estaticos por archetipo em vez de bloquear tudo.
const DD_TTL = 6 * 60 * 60 * 1000;
let DD = null, ddLoading = null, ddFailAt = 0, ddLastOk = null;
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
  return data;
}
function ensureDD() {
  const fresh = DD && Date.now() - DD.at < DD_TTL;
  if (!fresh && !ddLoading && Date.now() - ddFailAt > 20000) {
    ddLoading = fetchDD()
      .then(d => { console.log(`Data Dragon carregado (patch ${d.version}).`); })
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
