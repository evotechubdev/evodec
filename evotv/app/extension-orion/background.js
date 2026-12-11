'use strict';

if (typeof importScripts === 'function') importScripts('compat.js', 'playback-grant.js');

const extensionApi = globalThis.EvotvExtensionApi;
const extensionCompat = globalThis.EvotvExtensionCompat;
const extensionStorage = extensionCompat?.storage;
if (!extensionApi?.runtime || !extensionStorage?.kind) {
  throw new Error('WEBEXTENSION_API_UNAVAILABLE');
}

const REQUEST_TIMEOUT_MS = 25_000;
const PLAYER_TARGET_TTL_MS = 8 * 60 * 60 * 1000;
const pendingByUrl = new Map();
const allowedMediaKinds = new Set(['movie', 'live', 'series', 'show']);
const allowedMovieExtensions = new Set(['mp4', 'm4v', 'mkv', 'avi', 'mov', 'webm', 'ts', 'm3u8']);
const forwardedRequestHeaders = ['accept', 'range', 'if-range'];
const forwardedResponseHeaders = [
  'accept-ranges', 'cache-control', 'content-disposition', 'content-length',
  'content-range', 'content-type', 'etag', 'last-modified',
];
const requiredPlayerAssets = ['player.html', 'player.css', 'player.js', 'vendor/mpegts.js'];

function validMediaId(value) {
  const id = String(value || '').trim();
  return /^\d{1,20}$/.test(id) ? id : '';
}

function validMediaKind(value) {
  const kind = String(value || '').trim().toLowerCase();
  return allowedMediaKinds.has(kind) ? kind : '';
}

function validMovieExtension(value) {
  const extension = String(value || '').trim().toLowerCase().replace(/^\.+/, '');
  return allowedMovieExtensions.has(extension) ? extension : 'mp4';
}

function mediaContentType(mediaExtension) {
  return ({
    mp4: 'video/mp4', m4v: 'video/mp4', mkv: 'video/x-matroska',
    avi: 'video/x-msvideo', mov: 'video/quicktime', webm: 'video/webm',
    ts: 'video/mp2t', m3u8: 'application/vnd.apple.mpegurl',
  })[mediaExtension] || 'application/octet-stream';
}

function initialMediaUrl(server, login, password, mediaKind, mediaId, mediaExtension) {
  const url = new URL(String(server || ''));
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('PROVIDER_SERVER_INVALID');
  }
  let basePath = url.pathname;
  while (basePath.endsWith('/')) basePath = basePath.slice(0, -1);
  url.pathname = basePath + '/' + mediaKind + '/' + encodeURIComponent(login) + '/' + encodeURIComponent(password) + '/' + mediaId + '.' + mediaExtension;
  return url;
}

function providerLocationTarget(value, requestedExtension) {
  try {
    const url = new URL(String(value || ''));
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    const suffix = /\.([a-z0-9]{2,8})$/i.exec(url.pathname);
    const returnedExtension = String(suffix?.[1] || '').toLowerCase();
    const mediaExtension = allowedMovieExtensions.has(returnedExtension)
      ? returnedExtension : validMovieExtension(requestedExtension);
    return { url: url.href, mediaExtension };
  } catch { return null; }
}

function locationHeader(details) {
  const header = (details.responseHeaders || []).find(item => item.name.toLowerCase() === 'location');
  const raw = header?.value || (header?.binaryValue
    ? new TextDecoder().decode(new Uint8Array(header.binaryValue)) : '');
  if (!raw) return '';
  try { return new URL(raw, details.url).href; }
  catch { return ''; }
}

function complete(url, response) {
  const pending = pendingByUrl.get(url);
  if (!pending) return false;
  pendingByUrl.delete(url);
  clearTimeout(pending.timeoutId);
  pending.abortController.abort();
  pending.resolve(response);
  return true;
}

extensionApi.webRequest?.onHeadersReceived?.addListener(
  details => {
    if (!pendingByUrl.has(details.url)) return;
    const location = locationHeader(details);
    const finalStatus = (details.statusCode >= 200 && details.statusCode < 300) || details.statusCode >= 400;
    if (location || finalStatus) {
      complete(details.url, { statusCode: details.statusCode, location });
    }
  },
  { urls: ['http://*/*', 'https://*/*'], types: ['xmlhttprequest'] },
  ['responseHeaders']
);

extensionApi.webRequest?.onBeforeRedirect?.addListener(
  details => {
    if (!pendingByUrl.has(details.url)) return;
    complete(details.url, { statusCode: details.statusCode, location: details.redirectUrl || '' });
  },
  { urls: ['http://*/*', 'https://*/*'], types: ['xmlhttprequest'] }
);

async function resolveMediaUrl(mediaKind, mediaId, requestedExtension, requestedProviderKind) {
  const kind = validMediaKind(mediaKind);
  const id = validMediaId(mediaId);
  if (!kind || !id) throw new Error('MEDIA_ID_INVALID');
  const providerKind = kind === 'show'
    ? (['live', 'movie'].includes(requestedProviderKind) ? requestedProviderKind : 'live') : kind;
  const preferredExtension = providerKind === 'live' ? validMovieExtension(requestedExtension || 'ts')
    : validMovieExtension(requestedExtension);
  const session = await extensionStorage.get([
    'providerServer', 'providerLogin', 'providerPassword', 'providerCredentialsExpiresAt', 'providerCredentialSource',
  ]);
  if (session.providerCredentialSource !== 'backend-grant') {
    await extensionStorage.remove([
      'providerServer', 'providerLogin', 'providerPassword', 'providerProfile',
      'providerCredentialsExpiresAt', 'providerCredentialSource',
    ]);
    throw new Error('PROVIDER_CREDENTIALS_REQUIRED');
  }
  if (session.providerCredentialSource === 'backend-grant'
    && Number(session.providerCredentialsExpiresAt || 0) <= Date.now()) {
    await extensionStorage.remove([
      'providerServer', 'providerLogin', 'providerPassword', 'providerProfile',
      'providerCredentialsExpiresAt', 'providerCredentialSource',
    ]);
    throw new Error('PROVIDER_CREDENTIALS_EXPIRED');
  }
  const server = String(session.providerServer || '').trim();
  const login = String(session.providerLogin || '').trim();
  const password = String(session.providerPassword || '');
  if (!server || !login || !password) throw new Error('PROVIDER_CREDENTIALS_REQUIRED');
  const extensions = providerKind === 'live' ? [preferredExtension] : [...new Set([preferredExtension, 'mp4'])];
  let lastStatusCode = 0;
  for (const mediaExtension of extensions) {
    const initial = initialMediaUrl(server, login, password, providerKind, id, mediaExtension);
    const response = await new Promise((resolve, reject) => {
      const abortController = new AbortController();
      const timeoutId = setTimeout(() => {
        pendingByUrl.delete(initial.href);
        abortController.abort();
        reject(new Error('PROVIDER_TIMEOUT'));
      }, REQUEST_TIMEOUT_MS);
      pendingByUrl.set(initial.href, { resolve, reject, timeoutId, abortController });
      fetch(initial.href, {
        method: 'GET', redirect: 'follow', cache: 'no-store', credentials: 'omit',
        signal: abortController.signal,
      }).then(followed => {
        if (!pendingByUrl.has(initial.href)) return;
        complete(initial.href, {
          statusCode: Number(followed.status || 0),
          location: String(followed.url || ''),
        });
      }).catch(error => {
        const pending = pendingByUrl.get(initial.href);
        if (!pending) return;
        pendingByUrl.delete(initial.href);
        clearTimeout(timeoutId);
        reject(error);
      });
    });
    lastStatusCode = Number(response.statusCode || 0);
    const directResponse = lastStatusCode >= 200 && lastStatusCode < 300;
    const target = providerLocationTarget(response.location || (directResponse ? initial.href : ''), mediaExtension);
    if (target) {
      return {
        mediaKind: kind,
        providerKind,
        mediaId: id,
        mediaExtension: target.mediaExtension,
        url: target.url,
        statusCode: lastStatusCode,
      };
    }
  }
  throw new Error(`LOCATION_UNAVAILABLE_HTTP_${lastStatusCode}`);
}

function playerToken() {
  return crypto.randomUUID().replace(/-/g, '');
}

async function assertPlayerAssetsAvailable() {
  try {
    for (const asset of requiredPlayerAssets) {
      const url = new URL(extensionApi.runtime.getURL(asset));
      if (!url.protocol || !url.pathname) throw new Error('PLAYER_ASSET_UNAVAILABLE');
    }
  } catch {
    throw new Error('PLAYER_ASSET_UNAVAILABLE');
  }
}

async function prepareMediaPlayer(result) {
  await assertPlayerAssetsAvailable();
  const token = playerToken();
  await extensionStorage.set({
    [`player:${token}`]: {
      mediaKind: result.mediaKind,
      providerKind: result.providerKind,
      mediaId: result.mediaId,
      mediaExtension: result.mediaExtension,
      url: result.url,
      expiresAt: Date.now() + PLAYER_TARGET_TTL_MS,
    },
  });
  return {
    token,
    url: extensionApi.runtime.getURL(`player.html#${token}`),
  };
}

async function playerTarget(token) {
  if (!/^[a-f0-9]{32}$/.test(String(token || ''))) throw new Error('PLAYER_TOKEN_INVALID');
  const key = `player:${token}`;
  const stored = (await extensionStorage.get(key))[key];
  if (!stored || Number(stored.expiresAt || 0) <= Date.now()) {
    await extensionStorage.remove(key);
    throw new Error('PLAYER_TOKEN_EXPIRED');
  }
  const mediaKind = validMediaKind(stored.mediaKind);
  const providerKind = mediaKind === 'show'
    ? (['live', 'movie'].includes(stored.providerKind) ? stored.providerKind : '') : mediaKind;
  const mediaId = validMediaId(stored.mediaId);
  const mediaExtension = validMovieExtension(stored.mediaExtension);
  const target = providerLocationTarget(stored.url, mediaExtension);
  if (!mediaKind || !providerKind || !target || target.mediaExtension !== mediaExtension) {
    throw new Error('PLAYER_TARGET_INVALID');
  }
  return { mediaKind, providerKind, mediaId, mediaExtension, url: target.url };
}

function mediaRoute(url) {
  const extensionRoot = new URL(extensionApi.runtime.getURL('/'));
  if (url.origin !== extensionRoot.origin) return null;
  const match = /^\/media\/([a-f0-9]{32})\/(movie|live|series|show)\/(\d{1,20})\.([a-z0-9]{2,8})$/.exec(url.pathname);
  if (!match || !allowedMovieExtensions.has(match[4])) return null;
  return { token: match[1], mediaKind: match[2], mediaId: match[3], mediaExtension: match[4] };
}

async function streamMedia(request, route) {
  if (!['GET', 'HEAD'].includes(request.method)) {
    return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
  }
  const target = await playerTarget(route.token);
  if (target.mediaKind !== route.mediaKind || target.mediaId !== route.mediaId
    || target.mediaExtension !== route.mediaExtension) {
    return new Response(null, { status: 403 });
  }

  const requestHeaders = new Headers();
  for (const name of forwardedRequestHeaders) {
    const value = request.headers.get(name);
    if (value) requestHeaders.set(name, value);
  }
  const upstream = await fetch(target.url, {
    method: request.method,
    headers: requestHeaders,
    redirect: 'follow',
    cache: 'no-store',
    credentials: 'omit',
  });
  const responseHeaders = new Headers({
    'cache-control': 'private, no-store',
    'x-content-type-options': 'nosniff',
  });
  for (const name of forwardedResponseHeaders) {
    const value = upstream.headers.get(name);
    if (value) responseHeaders.set(name, value);
  }
  if (!responseHeaders.has('content-type')) {
    responseHeaders.set('content-type', mediaContentType(route.mediaExtension));
  }
  return new Response(request.method === 'HEAD' ? null : upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}

if (typeof ServiceWorkerGlobalScope !== 'undefined' && self instanceof ServiceWorkerGlobalScope) {
  self.addEventListener('fetch', event => {
    let route;
    try { route = mediaRoute(new URL(event.request.url)); }
    catch { return; }
    if (!route) return;
    event.respondWith(streamMedia(event.request, route).catch(() => (
      new Response(null, { status: 502, headers: { 'cache-control': 'no-store' } })
    )));
  });
}

extensionApi.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'evotv-extension-health') {
    assertPlayerAssetsAvailable()
      .then(() => sendResponse({ ok: true, storageKind: extensionStorage.kind }))
      .catch(error => sendResponse({ ok: false, error: String(error?.message || 'PLAYER_ASSET_UNAVAILABLE') }));
    return true;
  }
  if (message?.type === 'evotv-playback-key') {
    EvotvPlaybackGrant.ensureKey()
      .then(result => sendResponse({ ok: true, publicKey: result.publicKey }))
      .catch(error => sendResponse({ ok: false, error: String(error?.message || 'PLAYBACK_KEY_FAILED') }));
    return true;
  }
  if (message?.type === 'evotv-install-playback-grant') {
    EvotvPlaybackGrant.installGrant(message.grant, message.profile)
      .then(result => sendResponse({ ok: true, profile: result.profile, expiresAt: result.expiresAt }))
      .catch(error => sendResponse({ ok: false, error: String(error?.message || 'PLAYBACK_GRANT_FAILED') }));
    return true;
  }
  const resolveMatch = /^evotv-resolve-(movie|live|series|show)-url$/.exec(String(message?.type || ''));
  if (resolveMatch) {
    resolveMediaUrl(resolveMatch[1], message.mediaId, message.mediaExtension, message.providerKind)
      .then(async result => {
        if (message.openPlayer !== true) return { ok: true, ...result };
        const player = await prepareMediaPlayer(result);
        let playerOpened = false;
        if (extensionApi.tabs?.create) {
          try {
            await extensionCompat.createTab({ url: player.url, active: true });
            playerOpened = true;
          } catch { /* o PWA tentara abrir o player incorporado */ }
        }
        return {
          ok: true,
          mediaKind: result.mediaKind,
          providerKind: result.providerKind,
          mediaId: result.mediaId,
          mediaExtension: result.mediaExtension,
          statusCode: result.statusCode,
          playerReady: true,
          playerOpened,
          playerToken: player.token,
          playerUrl: playerOpened ? '' : player.url,
        };
      })
      .then(sendResponse)
      .catch(error => sendResponse({ ok: false, error: String(error?.message || 'RESOLVE_FAILED') }));
    return true;
  }
  if (message?.type === 'evotv-player-target') {
    playerTarget(message.token)
      .then(result => sendResponse({
        ok: true,
        mediaKind: result.mediaKind,
        providerKind: result.providerKind,
        mediaId: result.mediaId,
        mediaExtension: result.mediaExtension,
        url: result.url,
      }))
      .catch(error => sendResponse({ ok: false, error: String(error?.message || 'PLAYER_FAILED') }));
    return true;
  }
  return false;
});
