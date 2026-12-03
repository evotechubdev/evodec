'use strict';

const responseTypes = new Map([
  ['evotv-resolve-movie-url', 'evotv-resolved-movie-url'],
  ['evotv-resolve-live-url', 'evotv-resolved-live-url'],
  ['evotv-resolve-series-url', 'evotv-resolved-series-url'],
  ['evotv-resolve-show-url', 'evotv-resolved-show-url'],
  ['evotv-link-bridge-key-request', 'evotv-link-bridge-key-response'],
  ['evotv-link-bridge-grant-request', 'evotv-link-bridge-grant-response'],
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
      const runtime = extensionRuntime();
      if (!runtime) {
        window.postMessage({ type: readyType, requestId, runtimeAvailable: false, extensionVersion: '' }, location.origin);
      } else {
        runtime.sendMessage({ type: 'evotv-extension-health' }).then(response => {
          window.postMessage({
            type: readyType,
            requestId,
            runtimeAvailable: response?.ok === true,
            extensionVersion: runtime.getManifest?.().version || '',
            error: response?.ok === true ? '' : String(response?.error || 'PLAYER_ASSET_UNAVAILABLE'),
          }, location.origin);
        }).catch(() => {
          window.postMessage({
            type: readyType, requestId, runtimeAvailable: false,
            extensionVersion: runtime.getManifest?.().version || '', error: 'PLAYER_ASSET_UNAVAILABLE',
          }, location.origin);
        });
      }
    }
    return;
  }
  const requestType = String(event.data?.type || '');
  const responseType = responseTypes.get(requestType);
  if (!responseType) return;
  const requestId = String(event.data.requestId || '');
  if (!/^[a-zA-Z0-9-]{8,80}$/.test(requestId)) return;
  const runtime = extensionRuntime();
  if (!runtime) {
    window.postMessage({ type: responseType, requestId, ok: false, error: 'EXTENSION_CONTEXT_INVALID' }, location.origin);
    return;
  }
  if (requestType === 'evotv-link-bridge-key-request') {
    runtime.sendMessage({ type: 'evotv-playback-key' }).then(response => {
      window.postMessage({ type: responseType, requestId, ...(response || { ok: false, error: 'NO_RESPONSE' }) }, location.origin);
    }).catch(error => {
      window.postMessage({ type: responseType, requestId, ok: false, error: String(error?.message || 'EXTENSION_ERROR') }, location.origin);
    });
    return;
  }
  if (requestType === 'evotv-link-bridge-grant-request') {
    const profile = Number(event.data.profile);
    const grant = event.data.grant;
    if (!Number.isInteger(profile) || profile < 1 || profile > 20
      || !grant || typeof grant !== 'object' || Array.isArray(grant)) {
      window.postMessage({ type: responseType, requestId, ok: false, error: 'PLAYBACK_GRANT_INVALID' }, location.origin);
      return;
    }
    runtime.sendMessage({ type: 'evotv-install-playback-grant', profile, grant }).then(response => {
      window.postMessage({ type: responseType, requestId, ...(response || { ok: false, error: 'NO_RESPONSE' }) }, location.origin);
    }).catch(error => {
      window.postMessage({ type: responseType, requestId, ok: false, error: String(error?.message || 'EXTENSION_ERROR') }, location.origin);
    });
    return;
  }
  const mediaId = String(event.data.mediaId || '');
  const mediaExtension = String(event.data.mediaExtension || 'mp4').trim().toLowerCase();
  const providerKind = String(event.data.providerKind || '').trim().toLowerCase();
  if (!/^\d{1,20}$/.test(mediaId)) return;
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
