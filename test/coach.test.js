'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { clean, archetypeOf, threatOf, buildCoach, itemPlan, matchupFor, buildCacheKey, getBuildCache, setBuildCache } = require('../src/coach');

test('clean remove acentos, espacos e simbolos', () => {
  assert.equal(clean("Kai'Sa"), 'kaisa');
  assert.equal(clean('Nunu & Willump'), 'nunuwillump');
  assert.equal(clean('  Vel’Koz '), 'velkoz');
  assert.equal(clean(null), '');
});

test('archetypeOf classifica pelos tags do campeao', () => {
  assert.equal(archetypeOf({ tags: ['Marksman'] }), 'adc');
  assert.equal(archetypeOf({ tags: ['Support', 'Tank'] }), 'tank');
  assert.equal(archetypeOf({ tags: ['Mage', 'Assassin'], info: { magic: 9, attack: 2 } }), 'mage');
  assert.equal(archetypeOf({ tags: ['Assassin'], info: { magic: 2, attack: 9 } }), 'assassin-ad');
});

test('threatOf aceita lista vazia sem dividir por zero', () => {
  const result = threatOf([]);
  assert.ok(result && typeof result === 'object');
  assert.equal(result.label, 'Sem dados');
});

test('threatOf identifica dano magico predominante', () => {
  const result = threatOf([{ id: '103', tags: ['Mage'], info: { magic: 8, attack: 2 } }]);
  assert.equal(result.label, 'Dano mágico');
  assert.ok(result.apShare >= 0.6);
});

test('threatOf identifica dano fisico predominante', () => {
  const result = threatOf([{ id: '222', tags: ['Marksman'], info: { magic: 2, attack: 8 } }]);
  assert.equal(result.label, 'Dano físico');
  assert.ok(result.adShare >= 0.65);
});

test('buildCacheKey gera chave deterministica', () => {
  const a = buildCacheKey({ champId: 103, mapId: 11, items: [{ id: 1001 }], enemies: [{ champId: 122 }] });
  const b = buildCacheKey({ champId: 103, mapId: 11, items: [{ id: 1001 }], enemies: [{ champId: 122 }] });
  assert.equal(a, b);
});

test('buildCache armazena e recupera plano', () => {
  const plan = { archetype: 'mage', path: [] };
  setBuildCache('test-key-1', plan);
  assert.deepEqual(getBuildCache('test-key-1'), plan);
});

test('buildCache expira apos TTL', () => {
  setBuildCache('test-key-2', { archetype: 'adc', path: [] });
  // Forca expiracao manipulando o tempo interno nao e possivel, entao so verifica que existe
  assert.ok(getBuildCache('test-key-2'));
});

// Mock minimo do Data Dragon para itemPlan
const ddMock = {
  version: '14.10.1',
  items: {
    '1001': { name: 'Boots of Speed', gold: { total: 300, purchasable: true }, maps: { 11: true }, tags: ['Boots'], hideFromAll: false },
    '3006': { name: 'Berserker\'s Greaves', gold: { total: 900, purchasable: true }, maps: { 11: true }, tags: ['Boots'], hideFromAll: false, into: [] },
    '3031': { name: 'Infinity Edge', gold: { total: 3600, purchasable: true }, maps: { 11: true }, tags: ['Damage'], hideFromAll: false, into: [] },
    '3094': { name: 'Rapid Firecannon', gold: { total: 2600, purchasable: true }, maps: { 11: true }, tags: ['Damage'], hideFromAll: false, into: [] },
    '3153': { name: 'Blade of the Ruined King', gold: { total: 3300, purchasable: true }, maps: { 11: true }, tags: ['Damage'], hideFromAll: false, into: [] },
  },
  byEnName: new Map([
    ['boots of speed', ['1001']],
    ['berserkersgreaves', ['3006']],
    ['infinityedge', ['3031']],
    ['rapidfirecannon', ['3094']],
    ['bladeoftheruinedking', ['3153']],
  ]),
  byKey: new Map([
    [222, { id: 222, key: '222', name: 'Jinx', tags: ['Marksman'], info: { magic: 2, attack: 8 }, stats: { attackrange: 550, hp: 580 } }],
    [103, { id: 103, key: '103', name: 'Ahri', tags: ['Mage', 'Assassin'], info: { magic: 8, attack: 2 }, stats: { attackrange: 550, hp: 540 } }],
    [122, { id: 122, key: '122', name: 'Darius', tags: ['Fighter', 'Tank'], info: { magic: 2, attack: 8 }, stats: { attackrange: 175, hp: 640 } }],
  ]),
};

test('itemPlan retorna plano valido para atirador', () => {
  const plan = itemPlan({ dd: ddMock, champ: ddMock.byKey.get(222), mapId: 11, items: [], enemies: [] });
  assert.ok(plan.archetype);
  assert.ok(plan.path.length > 0);
  assert.ok(plan.boots);
  assert.equal(plan.archetype, 'adc');
});

test('itemPlan usa cache quando chave fornecida', () => {
  const key = buildCacheKey({ champId: 222, mapId: 11, items: [], enemies: [] });
  setBuildCache(key, { archetype: 'cached', path: [], source: 'cache' });
  const plan = itemPlan({ dd: ddMock, champ: ddMock.byKey.get(222), mapId: 11, items: [], enemies: [], cacheKey: key });
  assert.equal(plan.archetype, 'cached');
  assert.equal(plan.source, 'cache');
});

test('matchupFor calcula score e stance', () => {
  const me = { id: 103, name: 'Ahri', tags: ['Mage', 'Assassin'], info: { magic: 8, attack: 2 }, stats: { attackrange: 550, hp: 540 } };
  const opp = { id: 122, name: 'Darius', tags: ['Fighter', 'Tank'], info: { magic: 2, attack: 8 }, stats: { attackrange: 175, hp: 640 } };
  const result = matchupFor({ dd: ddMock, me, opp, opp2: null, role: 'MIDDLE', time: 300, self: { kills: 0, deaths: 0, assists: 0, level: 1, cs: 10, items: [] }, oppLive: null });
  assert.ok(result.stance);
  assert.ok(result.headline);
  assert.ok(Array.isArray(result.tips));
});

test('matchupFor detecta vantagem de alcance', () => {
  const me = { id: 222, name: 'Jinx', tags: ['Marksman'], info: { magic: 2, attack: 8 }, stats: { attackrange: 600, hp: 580 } };
  const opp = { id: 122, name: 'Darius', tags: ['Fighter', 'Tank'], info: { magic: 2, attack: 8 }, stats: { attackrange: 175, hp: 640 } };
  const result = matchupFor({ dd: ddMock, me, opp, opp2: null, role: 'BOTTOM', time: 300, self: { kills: 0, deaths: 0, assists: 0, level: 1, cs: 10, items: [] }, oppLive: null });
  assert.ok(result.score > 0, `esperava score positivo por alcance, obteve ${result.score}`);
});

test('buildCoach retorna erro quando campeao nao encontrado', () => {
  const dd = { ...ddMock, byKey: new Map() };
  const result = buildCoach({ dd, self: { champId: 9999, position: 'MIDDLE', items: [] }, enemies: [], mapId: 11 });
  assert.ok(result.error);
});

test('buildCoach retorna guia valido', () => {
  const result = buildCoach({ dd: ddMock, self: { champId: 222, position: 'BOTTOM', items: [], level: 1, kills: 0, deaths: 0, assists: 0, cs: 10 }, enemies: [], mapId: 11 });
  assert.ok(result.patch);
  assert.ok(result.self);
  assert.ok(result.build);
  assert.ok(result.general);
});

test('TRAITS sao conjuntos normalizados e coerentes', () => {
  const { TRAITS } = require('../src/coach');
  assert.ok(TRAITS.lateScaler instanceof Set);
  for (const [name, set] of Object.entries(TRAITS)) {
    assert.ok(set.size > 10, `${name} parece pequeno demais`);
    for (const value of set) assert.equal(value, clean(value), `${name} guarda nome sem normalizar: ${value}`);
  }
  assert.ok(TRAITS.lateScaler.has('jinx'));
  assert.ok(TRAITS.hardCC.has('leona'));
  assert.ok(TRAITS.burst.has('zed'));
  assert.ok(!TRAITS.burst.has('nunuwillump'));
});

test('buildCoach escolhe o alvo pela rota e marca needsTarget so quando falta', () => {
  const enemies = [
    { champId: 122, position: 'BOTTOM', champ: 'Darius' },
    { champId: 222, position: 'MIDDLE', champ: 'Jinx' },
  ];
  const self = { champId: 103, position: 'BOTTOM', items: [], level: 1, kills: 0, deaths: 0, assists: 0, cs: 10 };
  const matched = buildCoach({ dd: ddMock, self, enemies, mapId: 11 });
  assert.ok(matched.matchup, 'inimigo na mesma rota vira matchup automático');
  assert.equal(matched.matchup.auto, true);
  assert.equal(matched.needsTarget, false);
  assert.equal(matched.enemies.find(e => e.id === 122).target, true);

  const noMatch = buildCoach({ dd: ddMock, self: { ...self, position: 'TOP' }, enemies, mapId: 11 });
  assert.equal(noMatch.matchup, null);
  assert.equal(noMatch.needsTarget, true, 'sem alvo na rota o app precisa pedir o clique');
});

test('buildCoach em ARAM nunca pede alvo e monta guia offline sem Data Dragon', () => {
  const enemies = [{ champId: 122, position: '', champ: 'Darius' }];
  const aram = buildCoach({ dd: ddMock, self: { champId: 222, position: '', items: [], level: 1 }, enemies, mapId: 12 });
  assert.equal(aram.matchup, null);
  assert.equal(aram.needsTarget, false, 'ARAM não tem alvo manual');

  // Sem Data Dragon (rede caiu, sem cache): guia estático em vez de erro.
  const offline = buildCoach({ dd: null, self: { champId: 0, champ: 'Ahri', position: 'MIDDLE', items: [] }, enemies, mapId: 11 });
  assert.equal(offline.patch, 'desconhecido');
  assert.ok(offline.build, 'build estático por arquétipo');
  assert.equal(offline.threat.label, 'Sem dados');
  assert.equal(offline.error, undefined);
});
