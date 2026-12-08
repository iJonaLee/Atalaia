'use strict';
// Estado do client + SSE: acompanha a fase do jogo e transmite as mudanças para o celular.
const { readLock, dropLock, lcu } = require('./lcu');
const { ensureDD } = require('./ddragon');
const { RIOT_API_KEY } = require('./config');
const { getSelect, championDisplay } = require('./champions');
const { liveStats } = require('./live');
const { makeCoach, currentSummonerIdentity, ensureRiotHistory, setCoachTarget } = require('./guide');

let state = { client: false, phase: 'None', queue: null, ready: null };
const clients = new Set();
let pollInFlight = false;
let lastTeams = null;

const getState = () => state;
const getLastTeams = () => lastTeams;
const setLastTeams = value => { lastTeams = value; };
const addClient = res => { clients.add(res); };
const removeClient = res => { clients.delete(res); };

function set(next) {
  if (JSON.stringify(next) === JSON.stringify(state)) return;
  state = next;
  for (const res of clients) res.write(`data: ${JSON.stringify(state)}\n\n`);
}

function pingClients() {
  for (const res of clients) res.write(': ping\n\n');
}

async function poll() {
  if (pollInFlight) return;
  pollInFlight = true;
  const lock = readLock();
  if (!lock) { set({ client: false, phase: 'None', queue: null, ready: null }); pollInFlight = false; return; }
  try {
    let teams = getLastTeams();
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
      if (select) { teams = { mine: select.mine, theirs: select.theirs }; setLastTeams(teams); }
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
      const fallback = teams?.mine?.find(p => p.me)?.champ;
      const selfChamp = liveChamp(me) || fallback || null;
      const enemyPlayers = me?.team ? players.filter(p => p.team && p.team !== me.team) : [];
      const enemies = enemyPlayers.length ? enemyPlayers.map(p => ({ champ: liveChamp(p), position: p.position || '' }))
        : (teams?.theirs || []).filter(p => p.champ).map(p => ({ champ: p.champ, position: p.pos || '' }));
      const itemList = list => (list || []).filter(i => i.itemID > 0).map(i => ({ id: i.itemID, name: i.displayName, count: i.count || 1, slot: i.slot }));
      const items = itemList(me?.items);
      const mapId = /aram|howling abyss/i.test(`${g?.gameData?.gameMode || ''} ${g?.gameData?.mapName || ''}`) ? 12 : 11;
      const position = String(me?.position || teams?.mine?.find(p => p.me)?.pos || '').toUpperCase();
      const time = Math.floor(g?.gameData?.gameTime || 0);
      game = { loaded: !!(g?.activePlayer && g?.gameData), time, mapId, teams,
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
    if (['Lobby', 'Matchmaking', 'ReadyCheck'].includes(phase)) { teams = null; setLastTeams(null); }
    if (!['GameStart', 'InProgress', 'Reconnect', 'WaitingForStats'].includes(phase)) setCoachTarget(0);
    if (phase === 'ChampSelect') ensureDD();
    set({ client: true, phase: phase || 'None', queue, ready, select, game });
  } catch {
    dropLock();
    set({ client: false, phase: 'None', queue: null, ready: null });
  } finally { pollInFlight = false; }
}

module.exports = {
  poll, set, getState, getLastTeams, setLastTeams, addClient, removeClient, pingClients,
};
