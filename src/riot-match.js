'use strict';

const ROUTING_REGIONS = new Set(['americas', 'asia', 'europe', 'sea']);
const RANKED_SOLO_QUEUE_ID = 420;
const MAX_MATCH_COUNT = 10;
// Lotes de partidas: 4 requisições simultâneas em vez de 10 sequenciais (o guia pede
// até 10 partidas e o endpoint de detalhe era batido uma a uma).
const MATCH_CONCURRENCY = 4;
const RATE_LIMIT_RETRIES = 2;

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const retryAfterSeconds = response => {
  const value = Number(typeof response?.headers?.get === 'function' ? response.headers.get('retry-after') : 0);
  return Number.isFinite(value) && value > 0 ? value : 1;
};

function normalizeRole(value) {
  const role = String(value || '').trim().toUpperCase();
  return ({ MID: 'MIDDLE', ADC: 'BOTTOM', BOT: 'BOTTOM', SUPPORT: 'UTILITY' })[role] || role;
}

async function requestJson(fetchImpl, url, apiKey, attempt = 0) {
  const response = await fetchImpl(url, {
    headers: { Accept: 'application/json', 'X-Riot-Token': apiKey },
    signal: AbortSignal.timeout(8000),
  });
  // 429: espera o Retry-After e tenta de novo (rate limit da Riot) antes de desistir.
  if (response.status === 429 && attempt < RATE_LIMIT_RETRIES) {
    await delay(Math.min(5000, Math.max(1000, retryAfterSeconds(response) * 1000)));
    return requestJson(fetchImpl, url, apiKey, attempt + 1);
  }
  if (!response.ok) {
    const error = new Error(`Riot Match-V5 HTTP ${response.status}.`);
    error.status = response.status;
    if (response.status === 429) error.retryAfter = retryAfterSeconds(response);
    throw error;
  }
  return response.json();
}

async function fetchRecentRankedMatches({ apiKey, region, puuid, fetchImpl = globalThis.fetch, count = MAX_MATCH_COUNT }) {
  const routingRegion = String(region || '').toLowerCase();
  if (!apiKey) throw new Error('Riot API key is not configured.');
  if (!ROUTING_REGIONS.has(routingRegion)) throw new Error('Unsupported Riot routing region.');
  if (!puuid) throw new Error('Player PUUID is unavailable.');
  if (typeof fetchImpl !== 'function') throw new Error('Fetch is unavailable in this Node.js runtime.');

  const limit = Math.max(1, Math.min(MAX_MATCH_COUNT, Math.floor(Number(count) || MAX_MATCH_COUNT)));
  const base = `https://${routingRegion}.api.riotgames.com/lol/match/v5/matches`;
  const idsUrl = `${base}/by-puuid/${encodeURIComponent(puuid)}/ids?start=0&count=${limit}&queue=${RANKED_SOLO_QUEUE_ID}`;
  const ids = await requestJson(fetchImpl, idsUrl, apiKey);
  if (!Array.isArray(ids)) throw new Error('Riot Match-V5 returned an invalid match list.');

  const matches = [];
  const wanted = ids.slice(0, limit).filter(id => typeof id === 'string' && id);
  for (let index = 0; index < wanted.length; index += MATCH_CONCURRENCY) {
    const batch = wanted.slice(index, index + MATCH_CONCURRENCY);
    const results = await Promise.allSettled(
      batch.map(id => requestJson(fetchImpl, `${base}/${encodeURIComponent(id)}`, apiKey)),
    );
    for (const result of results) {
      // Uma partida que falhou não derruba as outras: o guia usa o que chegou.
      if (result.status !== 'fulfilled') continue;
      const match = result.value;
      if (Number(match?.info?.queueId) === RANKED_SOLO_QUEUE_ID) matches.push(match);
    }
    // Se o lote estourou o rate limit, espera o Retry-After antes do próximo.
    const limited = results.find(result => result.status === 'rejected'
      && result.reason && result.reason.status === 429);
    if (limited && index + MATCH_CONCURRENCY < wanted.length)
      await delay(Math.min(5000, Math.max(1000, (Number(limited.reason.retryAfter) || 1) * 1000)));
  }
  return matches;
}

function compactPersonalMatches(matches, puuid) {
  if (!puuid) return [];
  return (Array.isArray(matches) ? matches : []).flatMap(match => {
    const info = match?.info;
    if (Number(info?.queueId) !== RANKED_SOLO_QUEUE_ID || !Array.isArray(info?.participants)) return [];
    const participant = info.participants.find(player => player?.puuid === puuid);
    if (!participant) return [];
    const player = {
      teamId: Number(participant.teamId),
      championId: Number(participant.championId),
      teamPosition: participant.teamPosition || '',
      individualPosition: participant.individualPosition || '',
      win: participant.win === true,
    };
    for (let slot = 0; slot < 6; slot++) player[`item${slot}`] = Number(participant[`item${slot}`]) || 0;
    const enemies = info.participants
      .filter(other => Number(other.teamId) !== player.teamId)
      .map(other => ({ teamId: Number(other.teamId), championId: Number(other.championId) }));
    return [{ queueId: RANKED_SOLO_QUEUE_ID, gameVersion: info.gameVersion || '', player, enemies }];
  });
}

function summarizePersonalMatches(matches, { puuid, championId, role, opponentChampionId = 0, patch = '' }) {
  const targetChampionId = Number(championId);
  const targetRole = normalizeRole(role);
  const patchLine = value => String(value || '').match(/^\d+\.\d+/)?.[0] || '';
  const currentPatch = patchLine(patch);
  if (!puuid || !(targetChampionId > 0) || !targetRole) {
    return { sample: 0, wins: 0, winRate: null, matchup: null, winItems: [] };
  }

  const relevant = [];
  for (const match of Array.isArray(matches) ? matches : []) {
    const info = match?.info || match;
    if (Number(info?.queueId) !== RANKED_SOLO_QUEUE_ID) continue;
    if (currentPatch && patchLine(info.gameVersion) !== currentPatch) continue;
    const participants = Array.isArray(info?.participants) ? info.participants : [];
    const player = match?.player || participants.find(participant => participant?.puuid === puuid);
    if (!player || Number(player.championId) !== targetChampionId ||
        normalizeRole(player.teamPosition || player.individualPosition) !== targetRole) continue;
    const enemies = Array.isArray(match?.enemies) ? match.enemies : participants
      .filter(participant => Number(participant.teamId) !== Number(player.teamId));
    relevant.push({ player, enemies, win: player.win === true });
  }

  const wins = relevant.filter(match => match.win).length;
  const opponentId = Number(opponentChampionId);
  const headToHead = opponentId > 0
    ? relevant.filter(match => match.enemies.some(enemy => Number(enemy.championId) === opponentId))
    : [];
  const headToHeadWins = headToHead.filter(match => match.win).length;
  const itemCounts = new Map();
  for (const match of relevant.filter(entry => entry.win)) {
    const seen = new Set();
    for (let slot = 0; slot < 6; slot++) {
      const id = Number(match.player[`item${slot}`]);
      if (!(id > 0) || seen.has(id)) continue;
      seen.add(id);
      itemCounts.set(id, (itemCounts.get(id) || 0) + 1);
    }
  }

  return {
    sample: relevant.length,
    wins,
    winRate: relevant.length ? wins / relevant.length : null,
    matchup: opponentId > 0 ? {
      opponentId,
      sample: headToHead.length,
      wins: headToHeadWins,
      winRate: headToHead.length ? headToHeadWins / headToHead.length : null,
    } : null,
    winItems: [...itemCounts.entries()]
      .map(([id, winsWith]) => ({ id, winsWith, frequency: wins ? winsWith / wins : 0 }))
      .sort((a, b) => b.winsWith - a.winsWith || a.id - b.id)
      .slice(0, 5),
  };
}

module.exports = {
  ROUTING_REGIONS, RANKED_SOLO_QUEUE_ID, fetchRecentRankedMatches, compactPersonalMatches, summarizePersonalMatches,
};
