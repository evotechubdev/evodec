'use strict';

const responseTypes = new Map([
  ['evotv-resolve-movie-url', 'evotv-resolved-movie-url'],
  ['evotv-resolve-live-url', 'evotv-resolved-live-url'],
  ['evotv-resolve-series-url', 'evotv-resolved-series-url'],
  ['evotv-resolve-show-url', 'evotv-resolved-show-url'],
]);
const probeType = 'evotv-link-bridge-probe';
const readyType = 'evotv-link-bridge-ready';

function extensionRuntime() {
  const runtime = globalThis.chrome?.runtime;
  return runtime?.id && typeof runtime.sendMessage === 'function' ? runtime : null;
}

window.addEventListener('message', event => {
  if (event.source !== window || event.origin !== location.origin) return;
  if (event.data?.type === probeType) {
    const requestId = String(event.data.requestId || '');
    if (/^[a-zA-Z0-9-]{8,80}$/.test(requestId)) {
      window.postMessage({ type: readyType, requestId, runtimeAvailable: Boolean(extensionRuntime()) }, location.origin);
    }
    return;
  }
  const requestType = String(event.data?.type || '');
  const responseType = responseTypes.get(requestType);
  if (!responseType) return;
  const requestId = String(event.data.requestId || '');
  const mediaId = String(event.data.mediaId || '');
  const mediaExtension = String(event.data.mediaExtension || 'mp4').trim().toLowerCase();
  const providerKind = String(event.data.providerKind || '').trim().toLowerCase();
  if (!/^[a-zA-Z0-9-]{8,80}$/.test(requestId) || !/^\d{1,20}$/.test(mediaId)) return;
  const runtime = extensionRuntime();
  if (!runtime) {
    window.postMessage({ type: responseType, requestId, ok: false, error: 'EXTENSION_CONTEXT_INVALID' }, location.origin);
    return;
  }
  runtime.sendMessage({
    type: requestType,
    mediaId,
    mediaExtension: /^[a-z0-9]{2,8}$/.test(mediaExtension) ? mediaExtension : 'mp4',
    providerKind: ['live', 'movie'].includes(providerKind) ? providerKind : '',
    openPlayer: event.data.openPlayer === true,
  }).then(response => {
    window.postMessage({ type: responseType, requestId, ...(response || { ok: false, error: 'NO_RESPONSE' }) }, location.origin);
  }).catch(error => {
    window.postMessage({ type: responseType, requestId, ok: false, error: String(error?.message || 'EXTENSION_ERROR') }, location.origin);
  });
});

window.postMessage({ type: readyType, runtimeAvailable: Boolean(extensionRuntime()) }, location.origin);
