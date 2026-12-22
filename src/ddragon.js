'use strict';
// Data Dragon: campeões e itens do patch atual, com cache e nova tentativa automática.
const Coach = require('./coach');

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
// Espera o Data Dragon ficar pronto, com teto de espera (padrão 3s): sem isso uma
// rota pode pendurar o socket por ~18s enquanto o download do patch tenta e tenta.
// timeoutMs = 0 mantém o comportamento antigo (espera indefinida).
async function ddReady(timeoutMs = 3000) {
  ensureDD();
  const loading = ddLoading;
  if (loading) {
    if (timeoutMs > 0) {
      let timer = null;
      try {
        return await Promise.race([
          loading.then(() => DD),
          new Promise(resolve => { timer = setTimeout(() => resolve(DD), timeoutMs); }),
        ]);
      } finally { if (timer) clearTimeout(timer); }
    }
    await loading;
  }
  return DD;
}

// Dados atuais sem disparar atualização (null se ainda não carregou).
const currentDD = () => DD;
// Verdadeiro se a última tentativa de carregar falhou.
const ddFailed = () => Boolean(ddFailAt);

module.exports = { ensureDD, ddReady, currentDD, ddFailed };
