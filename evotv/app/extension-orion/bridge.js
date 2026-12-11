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
const bridgeVariant = 'orion';

function postBridgeMessage(message) {
  window.postMessage({ ...message, bridgeVariant }, location.origin);
}

function extensionRuntime() {
  const compat = globalThis.EvotvExtensionCompat;
  return typeof compat?.sendMessage === 'function' && compat?.api?.runtime ? compat : null;
}

window.addEventListener('message', event => {
  if (event.source !== window || event.origin !== location.origin) return;
  if (event.data?.type === probeType) {
    const requestId = String(event.data.requestId || '');
    if (/^[a-zA-Z0-9-]{8,80}$/.test(requestId)) {
      const runtime = extensionRuntime();
      if (!runtime) {
        postBridgeMessage({ type: readyType, requestId, runtimeAvailable: false, extensionVersion: '' });
      } else {
        runtime.sendMessage({ type: 'evotv-extension-health' }).then(response => {
          postBridgeMessage({
            type: readyType,
            requestId,
            runtimeAvailable: response?.ok === true,
            extensionVersion: runtime.getManifest?.().version || '',
            error: response?.ok === true ? '' : String(response?.error || 'PLAYER_ASSET_UNAVAILABLE'),
          });
        }).catch(() => {
          postBridgeMessage({
            type: readyType, requestId, runtimeAvailable: false,
            extensionVersion: runtime.getManifest?.().version || '', error: 'PLAYER_ASSET_UNAVAILABLE',
          });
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
    postBridgeMessage({ type: responseType, requestId, ok: false, error: 'EXTENSION_CONTEXT_INVALID' });
    return;
  }
  if (requestType === 'evotv-link-bridge-key-request') {
    runtime.sendMessage({ type: 'evotv-playback-key' }).then(response => {
      postBridgeMessage({ type: responseType, requestId, ...(response || { ok: false, error: 'NO_RESPONSE' }) });
    }).catch(error => {
      postBridgeMessage({ type: responseType, requestId, ok: false, error: String(error?.message || 'EXTENSION_ERROR') });
    });
    return;
  }
  if (requestType === 'evotv-link-bridge-grant-request') {
    const profile = Number(event.data.profile);
    const grant = event.data.grant;
    if (!Number.isInteger(profile) || profile < 1 || profile > 20
      || !grant || typeof grant !== 'object' || Array.isArray(grant)) {
      postBridgeMessage({ type: responseType, requestId, ok: false, error: 'PLAYBACK_GRANT_INVALID' });
      return;
    }
    runtime.sendMessage({ type: 'evotv-install-playback-grant', profile, grant }).then(response => {
      postBridgeMessage({ type: responseType, requestId, ...(response || { ok: false, error: 'NO_RESPONSE' }) });
    }).catch(error => {
      postBridgeMessage({ type: responseType, requestId, ok: false, error: String(error?.message || 'EXTENSION_ERROR') });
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
    postBridgeMessage({ type: responseType, requestId, ...(response || { ok: false, error: 'NO_RESPONSE' }) });
  }).catch(error => {
    postBridgeMessage({ type: responseType, requestId, ok: false, error: String(error?.message || 'EXTENSION_ERROR') });
  });
});

postBridgeMessage({ type: readyType, runtimeAvailable: Boolean(extensionRuntime()) });
