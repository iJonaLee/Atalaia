'use strict';
// Guia da partida: coach, histórico pessoal (Riot Match-V5) e builds do Data Dragon.
const { ensureDD, ddReady, ddFailed } = require('./ddragon');
const Coach = require('./coach');
const RiotMatch = require('./riot-match');
const { lcu } = require('./lcu');
const { RIOT_API_KEY, RIOT_ROUTING_REGION } = require('./config');

let coachTarget = 0; // oponente de rota escolhido manualmente pelo toque no celular
const setCoachTarget = value => { coachTarget = Number(value) > 0 ? Number(value) : 0; };

function makeCoach(input) {
  const dd = ensureDD();
  if (!dd) return ddFailed() ? { offline: true } : { loading: true };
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
    } catch (error) { console.warn('[Guia] detalhe do campeão:', error.message); }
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

module.exports = {
  makeCoach, currentSummonerIdentity, ensureRiotHistory, getDDragonGuide,
  setCoachTarget,
};
