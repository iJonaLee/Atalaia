'use strict';
// Campeões: nomes, tela de seleção (champ select) e escolha/trava de campeão.
const { lcu, isLcuError } = require('./lcu');
const { ensureDD, ddReady, currentDD } = require('./ddragon');

let champNames = null;

const getChampNames = () => champNames;
// Sempre passar por aqui (inclusive dentro de ensureChampNames) para reconstruir o
// índice de exibição usado por championDisplay().
const setChampNames = value => { champNames = value; displayIndex = null; };

async function ensureChampNames(lock) {
  if (champNames && Object.keys(champNames).length) return champNames;
  if (lock) {
    try {
      const l = await lcu('GET', '/lol-game-data/assets/v1/champion-summary.json', lock);
      if (Array.isArray(l) && l.length) {
        const names = {};
        l.forEach(c => { if (Number(c.id) > 0) names[c.id] = c.name; });
        setChampNames(names);
        return champNames;
      }
    } catch (error) { console.warn('[Campeões]', error.message); }
  }
  const dd = ensureDD() || await ddReady().catch(() => null);
  if (dd?.champions) {
    const names = {};
    for (const c of Object.values(dd.champions)) names[Number(c.key)] = c.name;
    setChampNames(names);
  }
  return champNames;
}

// championDisplay() roda várias vezes por segundo durante a partida; em vez de varrer
// Object.entries a cada chamada, mantemos um Map normalizado (nome/id -> campeão).
const cleanKey = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
let displayIndex = null;
let displayIndexDD = null; // Data Dragon usado na última montagem do índice

function getDisplayIndex() {
  const dd = currentDD();
  if (displayIndex && displayIndexDD === dd) return displayIndex;
  const map = new Map();
  const add = (id, name) => {
    const label = cleanKey(name);
    if (label && !map.has(label)) map.set(label, { id: Number(id), name });
    const key = cleanKey(id);
    if (key && !map.has(key)) map.set(key, { id: Number(id), name });
  };
  // Data Dragon entra depois: nomes do client têm prioridade (como no find anterior).
  for (const [id, name] of Object.entries(champNames || {})) add(id, name);
  if (dd) for (const c of Object.values(dd.champions)) add(c.key, c.name);
  displayIndex = map;
  displayIndexDD = dd;
  return map;
}

function championDisplay(raw) {
  if (!raw) return null;
  const found = getDisplayIndex().get(cleanKey(raw));
  const name = found ? found.name : String(raw);
  let slug = cleanKey(raw);
  if (slug === 'nunuwillump') slug = 'nunu';
  return { id: found ? found.id : 0, name, slug };
}

async function getSelect(lock) {
  const ses = await lcu('GET', '/lol-champ-select/v1/session', lock);
  if (isLcuError(ses)) return null;
  if (!ses || !ses.myTeam) return null;
  await ensureChampNames(lock);
  const c = id => (id > 0 ? { id, name: champNames?.[id] || currentDD()?.byKey?.get(Number(id))?.name || '' } : null);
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

module.exports = { ensureChampNames, championDisplay, getSelect, getChampNames, setChampNames };
