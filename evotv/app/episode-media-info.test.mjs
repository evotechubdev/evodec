import test from 'node:test';
import assert from 'node:assert/strict';
import { episodeDetailBadges } from './episode-media-info.js';

test('episode rating and release date are shown only when valid', () => {
  assert.deepEqual(episodeDetailBadges({ info: { rating: '7.649', releasedate: '2016-07-15' } }), [
    { text: 'Avaliação Externa ★ 7,6/10', kind: 'rating' },
    { text: 'Estreia 15/07/2016', kind: 'release' },
  ]);
  assert.deepEqual(episodeDetailBadges({ info: { rating: 0, releasedate: '2016-02-30' } }), []);
});
