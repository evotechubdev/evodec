'use strict';

const requestType = 'evotv-resolve-movie-url';
const responseType = 'evotv-resolved-movie-url';

window.addEventListener('message', event => {
  if (event.source !== window || event.origin !== location.origin || event.data?.type !== requestType) return;
  const requestId = String(event.data.requestId || '');
  const mediaId = String(event.data.mediaId || '');
  if (!/^[a-zA-Z0-9-]{8,80}$/.test(requestId) || !/^\d{1,20}$/.test(mediaId)) return;
  chrome.runtime.sendMessage({ type: requestType, mediaId }).then(response => {
    window.postMessage({ type: responseType, requestId, ...(response || { ok: false, error: 'NO_RESPONSE' }) }, location.origin);
  }).catch(error => {
    window.postMessage({ type: responseType, requestId, ok: false, error: String(error?.message || 'EXTENSION_ERROR') }, location.origin);
  });
});

window.postMessage({ type: 'evotv-link-bridge-ready' }, location.origin);
