import test from 'node:test';
import assert from 'node:assert/strict';
import { episodeDurationClock } from './episode-duration.js';

test('normal series keeps exact seconds when the episode provides them', () => {
  assert.equal(episodeDurationClock({ info: { duration: '00:24:35' } }), '00:24:35');
  assert.equal(episodeDurationClock({ info: { duration: '00:42:43', duration_secs: 2563 } }), '00:42:43');
  assert.equal(episodeDurationClock({ info: { duration: '00:24:00', duration_secs: 1475 } }), '00:24:35');
  assert.equal(episodeDurationClock({ info: { duration: '00:24:00' }, duration: '00:24:35' }), '00:24:35');
  assert.equal(episodeDurationClock({ info: { duration: '00:24:00' } }), '00:24:00');
});

test('extra series always shows hours, minutes and seconds', () => {
  assert.equal(episodeDurationClock({ evo_extra_episode: true, duration: '60 min' }), '01:00:00');
  assert.equal(episodeDurationClock({ evo_extra_episode: true, duration: '76 min' }), '01:16:00');
  assert.equal(episodeDurationClock({ evo_extra_episode: true, duration: '00:24:35' }), '00:24:35');
  assert.equal(episodeDurationClock({ evo_extra_episode: true, duration: '60' }), '');
  assert.equal(episodeDurationClock({ info: { duration: '24 min' } }), '');
});
