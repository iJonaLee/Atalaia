'use strict';
// Ações do jogador: escolher/travar campeão, aceitar partida, fila e rotas do lobby.
const { readLock, lcu, isLcuError } = require('./lcu');
const { DEMO, QUEUE_IDS, QUEUE_LABELS } = require('./config');
const { poll } = require('./session');
const { demo, demoTick } = require('./demo');

// Só executa o que a pessoa tocou: escolher (hover) e, se pedido, travar. Nada é automático.
async function selectChamp(id, lockIn, actionType = 'pick', skinId = null) {
  if (DEMO) return { ok: true };
  const lock = await readLock();
  if (!lock || !(id > 0)) return { ok: false, error: 'Client fechado' };
  const ses = await lcu('GET', '/lol-champ-select/v1/session', lock);
  if (isLcuError(ses)) return { ok: false, error: ses.message || 'Não consegui ler a seleção de campeões.' };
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

async function respond(action) {
  if (DEMO) { demo.acc = action === 'accept'; return true; }
  const lock = await readLock();
  if (!lock) return false;
  try {
    const result = await lcu('POST', `/lol-matchmaking/v1/ready-check/${action}`, lock);
    if (result?.httpStatus >= 400) return false;
    poll(); return true;
  }
  catch (error) { console.warn('[Actions] respond:', error.message); return false; }
}

async function queueAction(action, queueId) {
  if (!['start', 'cancel'].includes(action)) return { ok: false, error: 'Ação de fila inválida.' };
  if (action === 'start' && !QUEUE_IDS.has(+queueId)) return { ok: false, error: 'Esse modo de jogo não está disponível no Atalaia.' };
  if (DEMO) { demo.t = action === 'start' ? 3 : 0; demo.acc = false; demoTick(); return { ok: true }; }
  const lock = await readLock();
  if (!lock) return { ok: false, error: 'Client fechado' };
  const phase = await lcu('GET', '/lol-gameflow/v1/gameflow-phase', lock);
  if (isLcuError(phase)) return { ok: false, error: phase.message || 'Não consegui ler o estado do client.' };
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
  if (isLcuError(lobby)) return { ok: false, error: lobby.message || 'Não consegui ler o lobby.' };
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
  const lock = await readLock();
  if (!lock) return fallback;
  try {
    const data = await lcu('GET', '/lol-lobby/v2/available-queues', lock);
    if (!Array.isArray(data)) return fallback;
    const found = data
      .map(q => ({ queueId: Number(q.queueId), name: QUEUE_LABELS.get(Number(q.queueId)) }))
      .filter(q => q.name);
    return found.length ? found : fallback;
  } catch (error) { console.warn('[Actions] availableQueues:', error.message); return fallback; }
}

async function setLobbyRoles(first, second) {
  if (DEMO) return { ok: true };
  const lock = await readLock();
  if (!lock) return { ok: false, error: 'Client fechado' };
  const valid = new Set(['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY', 'FILL', 'UNSELECTED']);
  const firstPreference = valid.has(String(first).toUpperCase()) ? String(first).toUpperCase() : 'FILL';
  const secondPreference = valid.has(String(second).toUpperCase()) ? String(second).toUpperCase() : 'UNSELECTED';
  const r = await lcu('PUT', '/lol-lobby/v2/lobby/members/localMember/position-preferences', lock, { firstPreference, secondPreference });
  if (r?.httpStatus >= 400) return { ok: false, error: r.message || 'Não consegui definir as rotas.' };
  return { ok: true };
}

module.exports = { selectChamp, respond, queueAction, availableQueues, setLobbyRoles };
