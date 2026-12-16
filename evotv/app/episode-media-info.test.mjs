import test from 'node:test';
import assert from 'node:assert/strict';
import { episodeDetailBadges, episodeMediaBadges } from './episode-media-info.js';

test('a single English track does not imply dual audio or subtitles', () => {
  assert.deepEqual(episodeMediaBadges({ info: { audio: { tags: { language: 'eng' } } } }), ['Áudio em inglês']);
  assert.deepEqual(episodeMediaBadges({ info: { audio: { tags: { language: 'eng' } }, subtitles: { available: false } } }), ['Áudio em inglês']);
});

test('verified alternate audio and subtitle tracks receive badges', () => {
  assert.deepEqual(episodeMediaBadges({ info: { streams: [
    { codec_type: 'audio', tags: { language: 'por' } },
    { codec_type: 'audio', tags: { language: 'eng' } },
    { codec_type: 'subtitle', tags: { language: 'por' } },
  ] } }), ['Dual áudio', 'Legendas']);
});

test('episode rating and release date are shown only when valid', () => {
  assert.deepEqual(episodeDetailBadges({ info: { rating: '7.649', releasedate: '2016-07-15' } }), [
    { text: 'Avaliação Externa ★ 7,6/10', kind: 'rating' },
    { text: 'Estreia 15/07/2016', kind: 'release' },
  ]);
  assert.deepEqual(episodeDetailBadges({ info: { rating: 0, releasedate: '2016-02-30' } }), []);
});
