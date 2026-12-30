'use strict';
// Visão geral do client: perfil, elos, amigos online, coleção e partidas recentes.
const { ensureDD } = require('./ddragon');
const { lcu, readLock, isLcuError } = require('./lcu');
const { DEMO, QUEUE_LABELS } = require('./config');
const { getChampNames, setChampNames } = require('./champions');
const { DEMO_C } = require('./demo');

// Cache curto em memória (padrão de live.js): /client-overview dispara ~10 chamadas ao
// LCU e o celular pergunta seguidamente. Resultados "offline" não são guardados, para
// o client voltar a aparecer no primeiro request em que ele reabrir.
const OVERVIEW_TTL = 4000;
let overviewCache = { at: 0, data: null };
let overviewInflight = null;

async function clientOverview() {
  if (overviewCache.data && Date.now() - overviewCache.at < OVERVIEW_TTL) return overviewCache.data;
  if (overviewInflight) return overviewInflight;
  overviewInflight = clientOverviewRaw()
    .then(data => {
      if (data && data.connected) overviewCache = { at: Date.now(), data };
      return data;
    })
    .finally(() => { overviewInflight = null; });
  return overviewInflight;
}

async function clientOverviewRaw() {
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
  const lock = await readLock();
  if (!lock) return { connected: false };
  const safeGet = async route => {
    try { const value = await lcu('GET', route, lock); return isLcuError(value) ? null : value; }
    catch (error) { console.warn('[Overview]', route, error.message); return null; }
  };
  const [summoner, lobby, friends, championList, rerolls] = await Promise.all([
    safeGet('/lol-summoner/v1/current-summoner'),
    safeGet('/lol-lobby/v2/lobby'),
    safeGet('/lol-chat/v1/friends'),
    safeGet('/lol-champions/v1/owned-champions-minimal'),
    safeGet('/lol-summoner/v1/current-summoner/rerollPoints'),
  ]);
  if (!summoner) return { connected: false };
  if (!getChampNames()) {
    const summary = await safeGet('/lol-game-data/assets/v1/champion-summary.json');
    if (Array.isArray(summary) && summary.length) {
      const names = {};
      summary.forEach(c => { names[c.id] = c.name; });
      setChampNames(names);
    }
  }
  const champNames = getChampNames() || {};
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

module.exports = { clientOverview };
