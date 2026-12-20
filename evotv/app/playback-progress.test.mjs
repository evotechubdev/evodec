import test from 'node:test';
import assert from 'node:assert/strict';
import { PlaybackProgress } from './playback-progress.js';

function storage() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
}

function progress(remote, initial = {}) {
  const local = storage();
  const tracker = new PlaybackProgress({ storage: local, remote });
  tracker.select('0123abcd', 1);
  local.setItem(tracker.storageKey, JSON.stringify({ version: 2, items: initial }));
  return tracker;
}

const older = { position: 120, duration: 1200, updatedAt: Date.now() - 30_000,
  title: 'Episódio 1', homeTitle: 'Série salva', homeId: '42', poster: 'https://example.com/poster.jpg', source: 'series' };

test('opening a profile preserves Continue Assistindo when cloud sync fails', async () => {
  const tracker = progress({ sync: async () => { throw new Error('offline'); } }, { 'series:81': older });
  assert.equal(await tracker.syncRemote(), false);
  assert.equal(tracker.all()['series:81'].position, 120);
  assert.deepEqual(tracker.continueItems().map(item => [item.id, item.homeId, item.title]),
    [['81', '42', 'Série salva']]);
});

test('opening a profile sends local progress and keeps newer cloud values', async () => {
  let submitted;
  const cloud = { ...older, position: 300, updatedAt: older.updatedAt + 10_000 };
  const tracker = progress({ sync: async (items, played) => {
    submitted = { items, played };
    return { items: { 'series:81': cloud } };
  } }, { 'series:81': { ...older, syncPending: true } });
  assert.equal(await tracker.syncRemote(), true);
  assert.equal(submitted.items[0][0], 'series:81');
  assert.equal(submitted.items[0].length, 10);
  assert.deepEqual(submitted.played, []);
  assert.equal(tracker.all()['series:81'].position, 300);
  assert.equal(tracker.all()['series:81'].syncPending, false);
});

test('a newer cloud completion remains completed after profile reentry', async () => {
  const tracker = progress({ sync: async () => ({ items: {
    'series:81': { deleted: true, updatedAt: older.updatedAt + 10_000 },
  } }) }, { 'series:81': older });
  assert.equal(await tracker.syncRemote(), true);
  assert.deepEqual(tracker.continueItems(), []);
});

test('a fresh device receives Continue Assistindo from the cloud', async () => {
  const tracker = progress({ sync: async () => ({ items: { 'series:81': older } }) });
  assert.equal(await tracker.syncRemote(), true);
  assert.equal(tracker.continueItems()[0].id, '81');
});
