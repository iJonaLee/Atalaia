'use strict';
// Modo demonstração: simula uma fila completa, sem precisar do client do LoL.
const { set, getLastTeams, setLastTeams } = require('./session');
const { makeCoach } = require('./guide');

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
    setLastTeams({ mine: select.mine, theirs: select.theirs });
    return set({ client: true, phase: 'ChampSelect', queue: null, ready: null, select });
  }
  if (!demo.acc) return set({ client: true, phase: 'Lobby', queue: null, ready: null });
  const roles = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'];
  const teams = getLastTeams();
  const demoSelf = teams?.mine?.find(p => p.me)?.champ || null;
  const demoGame = { self: { champ: demoSelf, skinId: 0, gold: 1350, level: 8, position: 'MIDDLE', items: [] },
    enemies: (teams?.theirs || []).filter(p => p.champ).map((p, i) => ({ champ: p.champ, position: roles[i] || '' })) };
  const demoCoach = time => makeCoach({ self: { champId: demoSelf?.id, position: 'MIDDLE', items: [], level: 8, kills: 2, deaths: 1, assists: 3, cs: 62 },
    enemies: demoGame.enemies.map(e => ({ champId: e.champ?.id, position: e.position, items: [], live: { level: 7, kills: 1, deaths: 2, assists: 0, cs: 55, isDead: false, respawnTimer: 0 } })), time, mapId: 11 });
  if (t < 34) return set({ client: true, phase: 'GameStart', queue: null, ready: null, game: { ...demoGame, loaded: false, time: 0, teams } });
  if (t < 42) return set({ client: true, phase: 'InProgress', queue: null, ready: null, game: { ...demoGame, loaded: true, time: (t - 34) * 7, teams, coach: demoCoach((t - 34) * 7) } });
  return set({ client: true, phase: 'Lobby', queue: null, ready: null });
}

module.exports = { DEMO_C, demoSelect, demo, demoTick };
