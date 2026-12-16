import test from 'node:test';
import assert from 'node:assert/strict';
import { episodeDetailBadges, premieredLabel } from './episode-media-info.js';

test('episode rating and release date are shown only when valid', () => {
  assert.deepEqual(episodeDetailBadges({ info: { rating: '7.649', releasedate: '2016-07-15' } }), [
    { text: 'Avaliação TMDB ★ 7,6/10', kind: 'rating' },
    { text: 'Estreou 15/07/2016', kind: 'release' },
  ]);
  assert.deepEqual(episodeDetailBadges({ info: { rating: 0, releasedate: '2016-02-30' } }), []);
  assert.equal(premieredLabel('2016-02-30', '2020-04-12'), 'Estreou 12/04/2020');
  assert.equal(premieredLabel('12/04/2020'), 'Estreou 12/04/2020');
});
