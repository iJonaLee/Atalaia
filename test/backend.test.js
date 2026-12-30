'use strict';
// Testes de unidade dos módulos backend (D3): lockfile/LCU, persistência do
// Data Dragon, broadcast do SSE e validação de runas. Tudo isolado em diretório
// temporário — nenhum lockfile real, rede real ou data/ do projeto é tocado.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// ANTES de qualquer require de src/: diretório de dados próprio e lockfile
// controlado (LOL_LOCKFILE é o primeiro candidato de readLock).
const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'atalaia-backend-'));
const lockFile = path.join(tmpData, 'lockfile');
fs.writeFileSync(lockFile, 'LeagueClient:4312:12345:password123:https\n', 'utf8');
process.env.ATALAIA_DATA_DIR = tmpData;
process.env.LOL_LOCKFILE = lockFile;

const { readLock, dropLock, isLcuError, lcuOk } = require('../src/lcu');

// ---------- lcu.js: lockfile assíncrono + contrato de erro ----------

test('readLock devolve uma promessa e parseia porta/senha do lockfile', async () => {
  const pending = readLock();
  assert.ok(pending instanceof Promise, 'readLock deve ser assíncrono (não bloqueia o event loop)');
  const lock = await pending;
  assert.deepEqual(lock, { port: '12345', pw: 'password123' });
});

test('readLock serve do cache e dropLock força a releitura', async () => {
  await readLock(); // aquece o cache (TTL de 500ms)
  fs.writeFileSync(lockFile, 'LeagueClient:4312:9999:novasenha:https\n', 'utf8');
  const cached = await readLock();
  assert.equal(cached.port, '12345', 'dentro do TTL o disco não é relido');
  dropLock();
  const fresh = await readLock();
  assert.equal(fresh.port, '9999', 'dropLock invalida o cache');
  assert.equal(fresh.pw, 'novasenha');
});

test('contrato do lcu(): >=400 resolve como objeto, sucesso não é erro', () => {
  assert.ok(isLcuError({ httpStatus: 404, message: 'x' }));
  assert.ok(isLcuError({ httpStatus: 503 }));
  assert.ok(!isLcuError({ httpStatus: 200 }));
  assert.ok(!isLcuError(null));
  assert.ok(!isLcuError(undefined));
  assert.ok(lcuOk({ ok: true }));
  assert.ok(!lcuOk({ httpStatus: 500, message: 'boom' }));
});

// ---------- runes.js: validação sem tocar no client ----------

const { applyRuneRecommendation, getRuneRecommendations } = require('../src/runes');

test('runas: página incompleta é rejeitada antes de qualquer chamada ao client', async () => {
  const result = await applyRuneRecommendation({});
  assert.equal(result.ok, false);
  assert.match(result.error, /incompleta/i);

  const partial = await applyRuneRecommendation({ primaryStyleId: 8000, subStyleId: 8100, perkIds: [1, 2, 3] });
  assert.equal(partial.ok, false);
});

test('runas: recomendações devolvem lista vazia quando o LCU não responde', async () => {
  const pages = await getRuneRecommendations(222);
  assert.ok(Array.isArray(pages));
  assert.equal(pages.length, 0);
});

// ---------- session.js: set() só transmite mudanças ----------

const session = require('../src/session');

function fakeRes() {
  const frames = [];
  return {
    frames,
    destroyed: false,
    writableEnded: false,
    on() {},
    write(chunk) { frames.push(chunk); },
    end() { this.writableEnded = true; },
  };
}

test('session.set transmite uma única moldura só quando o estado muda', () => {
  const res = fakeRes();
  session.addClient(res);

  session.set({ client: true, phase: 'Lobby', queue: null, ready: null });
  session.set({ client: true, phase: 'Lobby', queue: null, ready: null }); // igual → descarta
  session.set({ client: true, phase: 'Matchmaking', queue: { elapsed: 1, estimated: 10 }, ready: null });

  assert.equal(res.frames.length, 2, 'estado idêntico não pode gerar broadcast');
  assert.match(res.frames[0], /^data: \{.*\}\n\n$/);
  const second = JSON.parse(res.frames[1].slice('data: '.length));
  assert.equal(second.phase, 'Matchmaking');
  assert.equal(session.getState().phase, 'Matchmaking');

  session.removeClient(res);
  session.set({ client: false, phase: 'None', queue: null, ready: null });
  assert.equal(res.frames.length, 2, 'cliente removido não recebe mais nada');
});

// ---------- ddragon.js: carga com rede simulada + persistência (C2) ----------

const ddragon = require('../src/ddragon');

const fakeChamps = { data: { Aatrox: { id: 'Aatrox', key: '266', name: 'Aatrox', tags: ['Fighter'], info: { attack: 8, magic: 2 }, stats: { attackrange: 175 } } } };
const fakeItemsPt = { data: { '1001': { name: 'Botas de Velocidade', gold: { total: 300, purchasable: true }, maps: { 11: true }, tags: ['Boots'] } } };
const fakeItemsEn = { data: { '1001': { name: 'Boots of Speed', gold: { total: 300, purchasable: true }, maps: { 11: true }, tags: ['Boots'] } } };

function installFetch() {
  global.fetch = async url => {
    const u = String(url);
    if (u.endsWith('/api/versions.json')) return { ok: true, json: async () => ['14.10.1'] };
    if (u.includes('/pt_BR/champion.json')) return { ok: true, json: async () => fakeChamps };
    if (u.includes('/pt_BR/item.json')) return { ok: true, json: async () => fakeItemsPt };
    if (u.includes('/en_US/item.json')) return { ok: true, json: async () => fakeItemsEn };
    throw new Error(`url inesperada: ${u}`);
  };
}

test('ensureDD baixa, monta os Maps e grava o snapshot em data/', async () => {
  installFetch();
  const dd = await ddragon.ddReady(3000);
  assert.ok(dd, 'esperava Data Dragon carregado');
  assert.equal(dd.version, '14.10.1');
  assert.ok(dd.byKey instanceof Map);
  assert.equal(dd.byKey.get(266).name, 'Aatrox');
  assert.deepEqual(dd.byEnName.get('bootsofspeed'), ['1001']);

  const file = path.join(tmpData, 'ddragon-cache.json');
  const persisted = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(persisted.version, '14.10.1');
  assert.ok(Array.isArray(persisted.byEnName), 'byEnName precisa ser serializado como pares');
  assert.ok(persisted.champions.Aatrox);
});

test('restart sem rede restaura o snapshot do data/ (C2)', async () => {
  // Simula novo processo: módulo recarregado, rede indisponível.
  delete require.cache[require.resolve('../src/ddragon')];
  global.fetch = async () => { throw new Error('offline'); };
  const restarted = require('../src/ddragon');

  let dd = null;
  for (let i = 0; i < 50 && !dd; i++) {
    dd = restarted.currentDD();
    if (!dd) await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.ok(dd, 'esperava o snapshot restaurado do disco');
  assert.equal(dd.version, '14.10.1');
  assert.ok(dd.byKey instanceof Map && dd.byKey.get(266), 'Maps reconstruídos na hidratação');

  // ensureDD com a rede fora não pode derrubar o snapshot servido.
  restarted.ensureDD();
  const served = await restarted.ddReady(500);
  assert.equal(served.version, '14.10.1');
});

test.after(() => {
  try { fs.rmSync(tmpData, { recursive: true, force: true }); } catch {}
});
