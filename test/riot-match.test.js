'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { fetchRecentRankedMatches, compactPersonalMatches, summarizePersonalMatches } = require('../src/riot-match');

function response(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

test('fetches only recent solo-queue matches and sends the key in the Riot header', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (calls.length === 1) return response(['BR1_1', 'BR1_2']);
    return response({ metadata: {}, info: { queueId: calls.length === 2 ? 420 : 450 } });
  };
  const matches = await fetchRecentRankedMatches({
    apiKey: 'local-test-key', region: 'americas', puuid: 'player-id', fetchImpl,
  });

  assert.equal(matches.length, 1);
  assert.match(calls[0].url, /queue=420/);
  assert.equal(calls[0].options.headers['X-Riot-Token'], 'local-test-key');
  assert.equal(calls.length, 3);
});

test('summarizes current-patch personal results without mixing roles or patches', () => {
  const makeMatch = (role, win, enemyId, itemId, gameVersion = '16.23.1.1234') => ({
    info: {
      queueId: 420,
      gameVersion,
      participants: [
        { puuid: 'me', teamId: 100, championId: 103, teamPosition: role, win, item0: itemId, item1: itemId },
        { puuid: 'enemy', teamId: 200, championId: enemyId, teamPosition: 'MIDDLE' },
      ],
    },
  });
  const summary = summarizePersonalMatches([
    makeMatch('MIDDLE', true, 157, 3157),
    makeMatch('MIDDLE', false, 157, 6655),
    makeMatch('TOP', true, 157, 3157),
    makeMatch('MIDDLE', true, 157, 3157, '16.22.1.1234'),
  ], { puuid: 'me', championId: 103, role: 'MID', opponentChampionId: 157, patch: '16.23.1' });

  assert.equal(summary.sample, 2);
  assert.equal(summary.wins, 1);
  assert.equal(summary.winRate, 0.5);
  assert.deepEqual(summary.matchup, { opponentId: 157, sample: 2, wins: 1, winRate: 0.5 });
  assert.deepEqual(summary.winItems, [{ id: 3157, winsWith: 1, frequency: 1 }]);
});

test('compacts responses to only the player results and enemy champion IDs', () => {
  const compact = compactPersonalMatches([{
    metadata: { participants: ['me', 'enemy', 'ally'] },
    info: {
      queueId: 420,
      gameVersion: '16.23.1.1234',
      participants: [
        { puuid: 'me', teamId: 100, championId: 103, teamPosition: 'MIDDLE', win: true, item0: 3157 },
        { puuid: 'enemy', teamId: 200, championId: 157, summonerName: 'not-retained' },
        { puuid: 'ally', teamId: 100, championId: 22 },
      ],
    },
  }], 'me');

  assert.equal(compact.length, 1);
  assert.equal(compact[0].player.puuid, undefined);
  assert.deepEqual(compact[0].enemies, [{ teamId: 200, championId: 157 }]);
  assert.equal(JSON.stringify(compact).includes('not-retained'), false);
  assert.equal(summarizePersonalMatches(compact, {
    puuid: 'me', championId: 103, role: 'MID', opponentChampionId: 157, patch: '16.23.1',
  }).sample, 1);
});

test('does not expose the API key when the Riot endpoint rejects a request', async () => {
  await assert.rejects(
    fetchRecentRankedMatches({
      apiKey: 'secret-local-key',
      region: 'americas',
      puuid: 'player-id',
      fetchImpl: async () => response({}, 403),
    }),
    error => error.message.includes('HTTP 403') && !error.message.includes('secret-local-key'),
  );
});
