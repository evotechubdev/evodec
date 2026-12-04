import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';

const env = { ALLOWED_PANEL_ORIGINS: 'https://evotechub.com.br,https://evotechubdev.github.io,http://127.0.0.1:4173' };
const origin = 'https://evotechub.com.br';
const bookId = '6a8752ac7c23cb02b40f062b';
const panelRequest = (path, init = {}) => new Request(`https://relay.example${path}`, {
  ...init, headers: { origin, ...(init.headers || {}) },
});

test('health announces H.264 preference', async () => {
  const response = await worker.fetch(panelRequest('/health'), env);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).preferredVideoCodec, 'h264');
});

test('refuses external origins and write methods', async () => {
  const forbidden = await worker.fetch(new Request(`https://relay.example/v1/metadata?id=${bookId}`, {
    headers: { origin: 'https://attacker.example' },
  }), env);
  assert.equal(forbidden.status, 403);
  assert.equal((await worker.fetch(panelRequest(`/v1/metadata?id=${bookId}`, { method: 'POST' }), env)).status, 405);
});

test('prefers H.264 and never publishes an HEVC playlist', async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (_target, init) => {
    const headers = new Headers(init.headers);
    assert.equal(headers.get('origin'), 'https://reelshort.dramafren.org');
    assert.equal(headers.get('origin') === origin, false);
    return Response.json({
      episode: 7,
      videoUrl: 'https://v-mps.crazymaplestudios.com/video/h264-low.m3u8',
      qualities: [
        { quality: 'H265 720p', url: 'https://v-mps.crazymaplestudios.com/video/hevc-720.m3u8' },
        { quality: 'H264 540p', url: 'https://v-mps.crazymaplestudios.com/video/h264-540.m3u8' },
        { quality: 'Adaptive (Auto) H265', url: 'https://v-mps.crazymaplestudios.com/video/hevc-auto.m3u8' },
      ],
    });
  };
  const response = await worker.fetch(panelRequest(`/v1/playback?id=${bookId}&episode=7`), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    episode: 7,
    playlistUrl: 'https://v-mps.crazymaplestudios.com/video/h264-540.m3u8',
    sourceProvider: 'dramafren',
    videoCodec: 'h264',
    quality: 'H264 540p',
  });
});

test('prefers the provider H.264 fallback when neutral labels do not identify the codec', async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => Response.json({
    episode: 3,
    videoUrl: 'https://v-mps.crazymaplestudios.com/video/low.m3u8',
    qualities: [
      { quality: '480p', url: 'https://v-mps.crazymaplestudios.com/video/480.m3u8' },
      { quality: '1080p', url: 'https://v-mps.crazymaplestudios.com/video/1080.m3u8' },
    ],
  });
  const response = await worker.fetch(panelRequest(`/v1/playback?id=${bookId}&episode=3`), env);
  const data = await response.json();
  assert.equal(data.playlistUrl, 'https://v-mps.crazymaplestudios.com/video/low.m3u8');
  assert.equal(data.videoCodec, 'h264');
});
