'use strict';

const requestType = 'evotv-resolve-movie-url';
const responseType = 'evotv-resolved-movie-url';
const probeType = 'evotv-link-bridge-probe';
const readyType = 'evotv-link-bridge-ready';

window.addEventListener('message', event => {
  if (event.source !== window || event.origin !== location.origin) return;
  if (event.data?.type === probeType) {
    const requestId = String(event.data.requestId || '');
    if (/^[a-zA-Z0-9-]{8,80}$/.test(requestId)) {
      window.postMessage({ type: readyType, requestId }, location.origin);
    }
    return;
  }
  if (event.data?.type !== requestType) return;
  const requestId = String(event.data.requestId || '');
  const mediaId = String(event.data.mediaId || '');
  if (!/^[a-zA-Z0-9-]{8,80}$/.test(requestId) || !/^\d{1,20}$/.test(mediaId)) return;
  chrome.runtime.sendMessage({
    type: requestType,
    mediaId,
    openPlayer: event.data.openPlayer === true,
  }).then(response => {
    window.postMessage({ type: responseType, requestId, ...(response || { ok: false, error: 'NO_RESPONSE' }) }, location.origin);
  }).catch(error => {
    window.postMessage({ type: responseType, requestId, ok: false, error: String(error?.message || 'EXTENSION_ERROR') }, location.origin);
  });
});

window.postMessage({ type: readyType }, location.origin);
