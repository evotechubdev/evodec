'use strict';

const video = document.querySelector('#player');
const status = document.querySelector('#status');
const mediaLabel = document.querySelector('#media-label');
const closeButton = document.querySelector('#close');
let transportPlayer = null;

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

async function startNative(sourceUrl, mediaKind) {
  video.src = sourceUrl;
  video.load();
  try {
    await video.play();
    status.textContent = '';
  } catch {
    status.textContent = `${mediaLabelFor(mediaKind)} carregado. Clique em reproduzir para iniciar.`;
  }
}

function startTransportStream(sourceUrl, mediaKind) {
  const mpegts = window.mpegts;
  if (!mpegts?.createPlayer || !mpegts?.getFeatureList?.().mseLivePlayback) {
    fail('Este Chrome não oferece o recurso necessário para reproduzir esta mídia.');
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
    void video.play().then(() => { status.textContent = ''; }).catch(() => {
      status.textContent = `${mediaLabelFor(mediaKind)} carregado. Clique em reproduzir para iniciar.`;
    });
  });
  player.on(mpegts.Events.ERROR, () => {
    const mediaDescription = mediaKind === 'live' ? 'este canal'
      : mediaKind === 'show' ? 'este show' : 'este episódio';
    fail(`Não foi possível reproduzir ${mediaDescription} pela conexão do Chrome.`);
  });
  player.attachMediaElement(video);
  player.load();
  void video.play().catch(() => {});
}

async function start() {
  const token = location.hash.slice(1);
  if (!/^[a-f0-9]{32}$/.test(token)) {
    fail('Sessão de reprodução inválida. Volte ao PWA e abra a mídia novamente.');
    return;
  }
  const response = await chrome.runtime.sendMessage({ type: 'evotv-player-target', token });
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
  mediaLabel.textContent = `${mediaLabelFor(mediaKind)} ${response.mediaId}`;
  const sourceUrl = chrome.runtime.getURL(`media/${token}/${mediaKind}/${response.mediaId}.${mediaExtension}`);
  if (mediaExtension === 'ts') startTransportStream(sourceUrl, mediaKind);
  else await startNative(sourceUrl, mediaKind);
}

video.addEventListener('playing', () => { status.textContent = ''; });
video.addEventListener('waiting', () => { status.textContent = 'Carregando mídia...'; });
video.addEventListener('error', () => {
  const code = Number(video.error?.code || 0);
  fail(`Não foi possível reproduzir a mídia pela conexão do Chrome${code ? ` (erro ${code})` : ''}.`);
});
closeButton.addEventListener('click', () => window.close());
window.addEventListener('beforeunload', destroyTransportPlayer);

void start().catch(() => fail('Não foi possível iniciar o player da extensão.'));
