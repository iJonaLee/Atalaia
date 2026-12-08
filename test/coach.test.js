'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { clean, archetypeOf, threatOf } = require('../src/coach');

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
});
