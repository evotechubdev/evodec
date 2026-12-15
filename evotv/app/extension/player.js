'use strict';

const video = document.querySelector('#player');
const status = document.querySelector('#status');
const mediaLabel = document.querySelector('#media-label');
const closeButton = document.querySelector('#close');
const seriesControls = document.querySelector('#series-controls');
const seriesSeek = document.querySelector('#series-seek');
const seriesPlay = document.querySelector('#series-play');
const seriesTime = document.querySelector('#series-time');
const seriesPrevious = document.querySelector('#series-previous');
const seriesNext = document.querySelector('#series-next');
const previousLiveChannel = document.querySelector('#previous-live-channel');
const nextLiveChannel = document.querySelector('#next-live-channel');
const seriesMute = document.querySelector('#series-mute');
const seriesVolume = document.querySelector('#series-volume');
const seriesFullscreen = document.querySelector('#series-fullscreen');
const playerMain = document.querySelector('main');
const playerFeedback = document.querySelector('#player-feedback');
let transportPlayer = null;
let activeToken = '';
let activeMediaKind = '';
let activeMediaId = '';
let nativeSourceUrl = '';
let lastKnownPosition = 0;
let resumeAfterRecovery = 0;
let recoveryAttempts = 0;
let recoveryTimer = 0;
let recoveryStableTimer = 0;
let lastProgressMessageAt = 0;
let controlsHideTimer = 0;
let embeddedFullscreenActive = false;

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
  clearTimeout(recoveryTimer);
  clearTimeout(recoveryStableTimer);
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

function formatTime(seconds) {
  const value = Math.max(0, Math.floor(Number(seconds) || 0));
  const minutes = Math.floor(value / 60);
  const time = `${String(minutes % 60).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
  return minutes >= 60 ? `${Math.floor(minutes / 60)}:${time}` : `${minutes}:${String(value % 60).padStart(2, '0')}`;
}

function syncSeriesControls() {
  if (seriesControls.hidden) return;
  const live = activeMediaKind === 'live';
  const series = activeMediaKind === 'series';
  const duration = Number.isFinite(video.duration) ? video.duration : 0;
  seriesSeek.hidden = live;
  seriesSeek.disabled = live || duration <= 0;
  seriesSeek.value = duration > 0 ? String(Math.round(1000 * video.currentTime / duration)) : '0';
  seriesTime.textContent = live ? 'AO VIVO' : `${formatTime(video.currentTime)} / ${formatTime(duration)}`;
  seriesPrevious.hidden = !series;
  seriesNext.hidden = !series;
  previousLiveChannel.hidden = !live;
  nextLiveChannel.hidden = !live;
  seriesPlay.classList.toggle('is-playing', !video.paused);
  seriesPlay.setAttribute('aria-label', video.paused ? 'Reproduzir' : 'Pausar');
  seriesPlay.title = video.paused ? 'Reproduzir' : 'Pausar';
  seriesControls.classList.toggle('is-paused', video.paused);
  seriesMute.classList.toggle('is-muted', video.muted || video.volume === 0);
  seriesMute.setAttribute('aria-label', video.muted || video.volume === 0 ? 'Ativar volume' : 'Silenciar');
  seriesVolume.value = String(video.muted ? 0 : video.volume);
}

function revealSeriesControls() {
  if (seriesControls.hidden) return;
  playerMain.classList.add('controls-visible');
  clearTimeout(controlsHideTimer);
  controlsHideTimer = setTimeout(() => playerMain.classList.remove('controls-visible'), 2400);
}

async function startNative(sourceUrl) {
  nativeSourceUrl = sourceUrl;
  video.src = sourceUrl;
  video.load();
  try {
    await video.play();
    status.textContent = '';
  } catch { status.textContent = ''; }
}

function startTransportStream(sourceUrl, mediaKind) {
  nativeSourceUrl = '';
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
    void video.play().then(() => { status.textContent = ''; }).catch(() => { status.textContent = ''; });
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
  activeToken = token;
  activeMediaKind = mediaKind;
  activeMediaId = String(response.mediaId || '');
  seriesControls.hidden = window.parent === window;
  video.controls = seriesControls.hidden;
  syncSeriesControls();
  if (window.parent !== window) {
    window.parent.postMessage({ type: 'evotv-player-ready', token: activeToken, mediaKind }, '*');
  }
  mediaLabel.textContent = `${mediaLabelFor(mediaKind)} ${response.mediaId}`;
  const sourceUrl = chrome.runtime.getURL(`media/${token}/${mediaKind}/${response.mediaId}.${mediaExtension}`);
  if (mediaExtension === 'ts') startTransportStream(sourceUrl, mediaKind);
  else await startNative(sourceUrl);
}

video.addEventListener('playing', () => {
  status.textContent = '';
  syncSeriesControls();
  clearTimeout(recoveryStableTimer);
  recoveryStableTimer = setTimeout(() => { recoveryAttempts = 0; }, 20_000);
});
video.addEventListener('waiting', () => { status.textContent = ''; clearTimeout(recoveryStableTimer); });
video.addEventListener('timeupdate', () => {
  if (Number.isFinite(video.currentTime) && video.currentTime > 0) lastKnownPosition = video.currentTime;
});
video.addEventListener('loadedmetadata', () => {
  if (resumeAfterRecovery <= 0) return;
  const position = resumeAfterRecovery;
  resumeAfterRecovery = 0;
  try { video.currentTime = Math.min(position, Math.max(0, Number(video.duration || position + 1) - 1)); }
  catch { /* a mídia ainda não permite avançar */ }
  void video.play().catch(() => {});
});
for (const eventName of ['loadedmetadata', 'timeupdate', 'pause', 'ended', 'volumechange']) {
  video.addEventListener(eventName, syncSeriesControls);
}
for (const eventName of ['pointermove', 'pointerdown', 'touchstart', 'keydown', 'focusin']) {
  playerMain.addEventListener(eventName, revealSeriesControls, { passive: eventName === 'touchstart' });
}
let cursorHideTimer = 0;
function scheduleCursorHide(event) {
  if (event.pointerType !== 'mouse') return;
  playerMain.classList.remove('cursor-idle');
  clearTimeout(cursorHideTimer);
  if (!activeToken) return;
  cursorHideTimer = setTimeout(() => {
    if (activeToken) playerMain.classList.add('cursor-idle');
  }, 3000);
}
for (const eventName of ['pointerenter', 'pointermove', 'pointerdown']) {
  playerMain.addEventListener(eventName, scheduleCursorHide);
}
playerMain.addEventListener('pointerleave', () => {
  clearTimeout(cursorHideTimer);
  playerMain.classList.remove('cursor-idle');
});
function flashPlayerFeedback(kind) {
  const cue = playerFeedback.querySelector(`[data-feedback="${kind === 'play' || kind === 'pause' ? 'center' : kind}"]`);
  if (!cue) return;
  if (kind === 'play' || kind === 'pause') cue.dataset.state = kind;
  cue.classList.remove('is-active');
  void cue.offsetWidth;
  cue.classList.add('is-active');
}
function toggleVideoPlayback() {
  if (video.paused) { void video.play().catch(() => {}); flashPlayerFeedback('play'); }
  else { video.pause(); flashPlayerFeedback('pause'); }
}
function seekVideoBySeconds(seconds) {
  if (!['movie', 'series', 'show'].includes(activeMediaKind)) return;
  const duration = Number(video.duration);
  if (!Number.isFinite(duration) || duration <= 0) return;
  try {
    video.currentTime = Math.max(0, Math.min(duration, video.currentTime + seconds));
    flashPlayerFeedback(seconds > 0 ? 'forward' : 'back');
  } catch { /* a mídia ainda não permite avançar */ }
}
seriesPlay.addEventListener('click', toggleVideoPlayback);
for (const [button, direction] of [[previousLiveChannel, -1], [nextLiveChannel, 1]]) {
  button.addEventListener('click', () => {
    if (window.parent !== window && activeToken && activeMediaKind === 'live' && !button.disabled) {
      window.parent.postMessage({ type: 'evotv-player-channel-step', token: activeToken, direction }, '*');
    }
  });
}
seriesSeek.addEventListener('input', () => {
  const duration = video.duration;
  if (Number.isFinite(duration) && duration > 0) video.currentTime = duration * Number(seriesSeek.value) / 1000;
});
for (const [button, direction] of [[seriesPrevious, -1], [seriesNext, 1]]) {
  button.addEventListener('click', () => {
    if (window.parent !== window && activeToken && activeMediaKind === 'series') {
      window.parent.postMessage({ type: 'evotv-player-episode-step', token: activeToken, direction }, '*');
    }
  });
}
seriesMute.addEventListener('click', () => {
  video.muted = !video.muted;
  if (!video.muted && video.volume === 0) video.volume = 0.6;
  syncSeriesControls();
});
seriesVolume.addEventListener('input', () => {
  video.volume = Number(seriesVolume.value);
  video.muted = video.volume === 0;
  syncSeriesControls();
});
function syncFullscreenButton() {
  const active = embeddedFullscreenActive || document.fullscreenElement === playerMain;
  seriesFullscreen.setAttribute('aria-label', active ? 'Sair da tela cheia' : 'Tela cheia');
  seriesFullscreen.title = active ? 'Sair da tela cheia' : 'Tela cheia';
}
function focusPlayerForKeyboard() {
  playerMain.tabIndex = -1;
  playerMain.focus({ preventScroll: true });
}
function togglePlayerFullscreen() {
  if (document.fullscreenElement) {
    void document.exitFullscreen().catch(() => {});
    return;
  }
  if (window.parent !== window && activeToken) {
    window.parent.postMessage({ type: 'evotv-player-fullscreen-toggle', token: activeToken }, '*');
    return;
  }
  void playerMain.requestFullscreen?.().catch(() => {});
}
seriesFullscreen.addEventListener('click', () => {
  togglePlayerFullscreen();
  focusPlayerForKeyboard();
});
let playerClickTimer = 0;
video.addEventListener('click', (event) => {
  if (event.button !== 0 || event.detail !== 1 || !activeToken) return;
  clearTimeout(playerClickTimer);
  playerClickTimer = setTimeout(() => {
    playerClickTimer = 0;
    if (!activeToken) return;
    toggleVideoPlayback();
  }, 400);
});
video.addEventListener('dblclick', (event) => {
  event.preventDefault();
  clearTimeout(playerClickTimer);
  playerClickTimer = 0;
  togglePlayerFullscreen();
});
document.addEventListener('keydown', (event) => {
  if (!['Space', 'ArrowLeft', 'ArrowRight'].includes(event.code)
    || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !activeToken) return;
  if (event.target instanceof Element && event.target.closest('button, input, textarea, select, a, [contenteditable]')) return;
  if (event.code === 'Space' && event.repeat) return;
  if (activeMediaKind === 'live' && event.code !== 'Space') {
    event.preventDefault();
    const direction = event.code === 'ArrowRight' ? 1 : -1;
    const button = direction === 1 ? nextLiveChannel : previousLiveChannel;
    if (window.parent !== window && !button.disabled) {
      window.parent.postMessage({ type: 'evotv-player-channel-step', token: activeToken, direction }, '*');
    }
    return;
  }
  const duration = Number(video.duration);
  if (event.code !== 'Space' && (!Number.isFinite(duration) || duration <= 0)) return;
  event.preventDefault();
  if (event.code === 'Space') {
    toggleVideoPlayback();
  } else {
    seekVideoBySeconds(event.code === 'ArrowRight' ? 10 : -10);
  }
});
document.addEventListener('fullscreenchange', syncFullscreenButton);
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
  if (event.source !== window.parent || !activeToken || data?.token !== activeToken) return;
  if (data.type === 'evotv-player-focus') {
    focusPlayerForKeyboard();
    return;
  }
  if (data.type === 'evotv-player-fullscreen-state') {
    embeddedFullscreenActive = data.active === true;
    syncFullscreenButton();
    return;
  }
  if (data.type === 'evotv-player-episode-navigation' && activeMediaKind === 'series') {
    seriesPrevious.disabled = data.previousEnabled !== true;
    seriesNext.disabled = data.nextEnabled !== true;
    return;
  }
  if (data.type === 'evotv-player-channel-navigation' && activeMediaKind === 'live') {
    previousLiveChannel.disabled = data.previousEnabled !== true;
    nextLiveChannel.disabled = data.nextEnabled !== true;
    return;
  }
  if (data.type !== 'evotv-player-seek' || !['movie', 'series', 'show'].includes(activeMediaKind)) return;
  const position = Number(data.position);
  if (!Number.isFinite(position) || position < 0) return;
  try {
    const duration = Number(video.duration) || 0;
    video.currentTime = duration > 0 ? Math.min(position, Math.max(0, duration - 1)) : position;
  } catch { /* o player ainda estÃ¡ inicializando */ }
});
function recoverNativeNetworkError() {
  if (!nativeSourceUrl || !['movie', 'series', 'show'].includes(activeMediaKind)
    || recoveryAttempts >= 2 || recoveryTimer) return false;
  recoveryAttempts += 1;
  clearTimeout(recoveryStableTimer);
  resumeAfterRecovery = Math.max(lastKnownPosition, Number(video.currentTime) || 0);
  status.textContent = `Reconectando a mídia (${recoveryAttempts}/2)...`;
  recoveryTimer = setTimeout(async () => {
    recoveryTimer = 0;
    try {
      if (recoveryAttempts > 1) {
        const refreshed = await chrome.runtime.sendMessage({ type: 'evotv-player-refresh', token: activeToken });
        if (!refreshed?.ok || refreshed.mediaKind !== activeMediaKind || String(refreshed.mediaId) !== activeMediaId
          || !/^[a-z0-9]{2,8}$/.test(String(refreshed.mediaExtension || ''))) throw new Error('PLAYER_REFRESH_FAILED');
        nativeSourceUrl = chrome.runtime.getURL(`media/${activeToken}/${activeMediaKind}/${activeMediaId}.${refreshed.mediaExtension}`);
      }
      video.src = nativeSourceUrl;
      video.load();
      if (resumeAfterRecovery <= 0) void video.play().catch(() => {});
    } catch {
      if (!recoverNativeNetworkError()) fail('Não foi possível reconectar a mídia pela conexão do Chrome.');
    }
  }, 1200 * recoveryAttempts);
  return true;
}

video.addEventListener('error', () => {
  const code = Number(video.error?.code || 0);
  if (code === 2 && recoverNativeNetworkError()) return;
  fail(`Não foi possível reproduzir a mídia pela conexão do Chrome${code ? ` (erro ${code})` : ''}.`);
});
closeButton.addEventListener('click', () => window.close());
window.addEventListener('beforeunload', destroyTransportPlayer);

void start().catch(() => fail('Não foi possível iniciar o player da extensão.'));
