'use strict';

const video = document.querySelector('#player');
const status = document.querySelector('#status');
const mediaLabel = document.querySelector('#media-label');
const closeButton = document.querySelector('#close');
const extensionApi = globalThis.EvotvExtensionApi;
let transportPlayer = null;
let activeToken = '';
let activeMediaKind = '';
let lastProgressMessageAt = 0;

if (window.top !== window) document.body.classList.add('embedded');

function destroyTransportPlayer() {
  const player = transportPlayer;
  transportPlayer = null;
  if (!player) return;
  try { player.unload(); } catch { /* player já interrompido */ }
  try { player.detachMediaElement(); } catch { /* player já desconectado */ }
  try { player.destroy(); } catch { /* player já destruído */ }
}

function fail(message) {
  status.textContent = message;
  destroyTransportPlayer();
  video.pause();
  video.removeAttribute('src');
}

function mediaLabelFor(mediaKind) {
  if (mediaKind === 'live') return 'Canal';
  if (mediaKind === 'series') return 'Episódio';
  if (mediaKind === 'show') return 'Show';
  return 'Filme';
}

async function startNative(sourceUrl) {
  video.src = sourceUrl;
  video.load();
  try {
    await video.play();
    status.textContent = '';
  } catch { status.textContent = ''; }
}

function startTransportStream(sourceUrl, mediaKind) {
  const mpegts = window.mpegts;
  if (!mpegts?.createPlayer || !mpegts?.getFeatureList?.().mseLivePlayback) {
    fail('Este Orion não oferece o recurso necessário para reproduzir esta mídia.');
    return;
  }
  if (mpegts.LoggingControl) mpegts.LoggingControl.enableAll = false;
  const isLive = mediaKind === 'live';
  const player = mpegts.createPlayer({
    type: 'mpegts',
    isLive,
    cors: true,
    withCredentials: false,
    url: sourceUrl,
  }, {
    enableWorker: false,
    enableStashBuffer: true,
    stashInitialSize: 384 * 1024,
    isLive,
    lazyLoad: false,
    liveBufferLatencyChasing: false,
    liveSync: false,
    autoCleanupSourceBuffer: true,
    autoCleanupMaxBackwardDuration: 120,
    autoCleanupMinBackwardDuration: 60,
  });
  transportPlayer = player;
  player.on(mpegts.Events.MEDIA_INFO, () => {
    void video.play().then(() => { status.textContent = ''; }).catch(() => { status.textContent = ''; });
  });
  player.on(mpegts.Events.ERROR, () => {
    const mediaDescription = mediaKind === 'live' ? 'este canal'
      : mediaKind === 'show' ? 'este show' : 'este episódio';
    fail(`Não foi possível reproduzir ${mediaDescription} pela conexão do Orion.`);
  });
  player.attachMediaElement(video);
  player.load();
  void video.play().catch(() => {});
}

async function start() {
  if (!extensionApi?.runtime?.sendMessage) {
    fail('O Orion não disponibilizou a API da extensão. Recarregue-a e tente novamente.');
    return;
  }
  const token = location.hash.slice(1);
  if (!/^[a-f0-9]{32}$/.test(token)) {
    fail('Sessão de reprodução inválida. Volte ao PWA e abra a mídia novamente.');
    return;
  }
  const response = await extensionApi.runtime.sendMessage({ type: 'evotv-player-target', token });
  if (!response?.ok) {
    fail('O endereço temporário expirou. Volte ao PWA e abra a mídia novamente.');
    return;
  }
  const mediaExtension = String(response.mediaExtension || 'mp4').toLowerCase();
  const mediaKind = String(response.mediaKind || '');
  if (!/^[a-z0-9]{2,8}$/.test(mediaExtension)) {
    fail('O formato retornado para esta mídia é inválido.');
    return;
  }
  if (!['movie', 'live', 'series', 'show'].includes(mediaKind)) {
    fail('O tipo retornado para esta mídia é inválido.');
    return;
  }
  activeToken = token;
  activeMediaKind = mediaKind;
  mediaLabel.textContent = `${mediaLabelFor(mediaKind)} ${response.mediaId}`;
  let sourceUrl;
  try { sourceUrl = new URL(String(response.url || '')); }
  catch {
    fail('O endereço retornado para esta mídia é inválido.');
    return;
  }
  if (!['http:', 'https:'].includes(sourceUrl.protocol) || sourceUrl.username || sourceUrl.password) {
    fail('O endereço retornado para esta mídia é inválido.');
    return;
  }
  if (mediaExtension === 'ts') startTransportStream(sourceUrl.href, mediaKind);
  else await startNative(sourceUrl.href);
}

video.addEventListener('playing', () => { status.textContent = ''; });
video.addEventListener('waiting', () => { status.textContent = ''; });
function sendProgress(eventName) {
  if (window.parent === window || !activeToken || !['movie', 'series', 'show'].includes(activeMediaKind)) return;
  const now = Date.now();
  if (eventName === 'timeupdate' && now - lastProgressMessageAt < 900) return;
  lastProgressMessageAt = now;
  window.parent.postMessage({
    type: 'evotv-player-progress', token: activeToken, mediaKind: activeMediaKind,
    event: eventName, time: Number(video.currentTime) || 0,
    duration: Number.isFinite(video.duration) ? video.duration : 0,
    paused: video.paused,
  }, '*');
}
for (const eventName of ['loadedmetadata', 'playing', 'timeupdate', 'pause', 'ended']) {
  video.addEventListener(eventName, () => sendProgress(eventName));
}
window.addEventListener('message', event => {
  const data = event.data;
  if (event.source !== window.parent || data?.type !== 'evotv-player-seek'
    || !activeToken || data.token !== activeToken || !['movie', 'series', 'show'].includes(activeMediaKind)) return;
  const position = Number(data.position);
  if (!Number.isFinite(position) || position < 0) return;
  try {
    const duration = Number(video.duration) || 0;
    video.currentTime = duration > 0 ? Math.min(position, Math.max(0, duration - 1)) : position;
  } catch { /* o player ainda estÃ¡ inicializando */ }
});
video.addEventListener('error', () => {
  const code = Number(video.error?.code || 0);
  fail(`Não foi possível reproduzir a mídia pela conexão do Orion${code ? ` (erro ${code})` : ''}.`);
});
closeButton.addEventListener('click', () => window.close());
window.addEventListener('beforeunload', destroyTransportPlayer);

void start().catch(() => fail('Não foi possível iniciar o player da extensão.'));
