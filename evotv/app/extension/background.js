'use strict';

const REQUEST_TIMEOUT_MS = 25_000;
const PLAYER_TARGET_TTL_MS = 8 * 60 * 60 * 1000;
const pendingByUrl = new Map();
const allowedMediaHosts = new Set(['89.222.120.168:34871', '89.222.120.168:30266']);
const forwardedRequestHeaders = ['accept', 'range', 'if-range'];
const forwardedResponseHeaders = [
  'accept-ranges', 'cache-control', 'content-disposition', 'content-length',
  'content-range', 'content-type', 'etag', 'last-modified',
];

function validMediaId(value) {
  const id = String(value || '').trim();
  return /^\d{1,20}$/.test(id) ? id : '';
}

function initialMovieUrl(login, password, mediaId) {
  const url = new URL('http://p.xvply.net/');
  url.pathname = `/movie/${encodeURIComponent(login)}/${encodeURIComponent(password)}/${mediaId}.mp4`;
  return url;
}

function validVauthUrl(value, mediaId) {
  try {
    const url = new URL(String(value || ''));
    if (url.protocol !== 'http:' || !allowedMediaHosts.has(url.host.toLowerCase())
      || url.username || url.password || url.search || url.hash
      || !/^\/vauth\/[A-Za-z0-9._~-]{16,2048}\//.test(url.pathname)
      || !url.pathname.endsWith(`/${mediaId}.mp4`)) return '';
    return url.href;
  } catch { return ''; }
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
  pending.resolve(response);
  return true;
}

chrome.webRequest.onHeadersReceived.addListener(
  details => {
    if (!pendingByUrl.has(details.url)) return;
    const location = locationHeader(details);
    if (location || details.statusCode >= 300) {
      complete(details.url, { statusCode: details.statusCode, location });
    }
  },
  { urls: ['http://p.xvply.net/*'], types: ['xmlhttprequest'] },
  ['responseHeaders']
);

chrome.webRequest.onBeforeRedirect.addListener(
  details => {
    if (!pendingByUrl.has(details.url)) return;
    complete(details.url, { statusCode: details.statusCode, location: details.redirectUrl || '' });
  },
  { urls: ['http://p.xvply.net/*'], types: ['xmlhttprequest'] }
);

async function resolveMovieUrl(mediaId) {
  const id = validMediaId(mediaId);
  if (!id) throw new Error('MEDIA_ID_INVALID');
  const session = await chrome.storage.session.get(['providerLogin', 'providerPassword']);
  const login = String(session.providerLogin || '').trim();
  const password = String(session.providerPassword || '');
  if (!login || !password) throw new Error('PROVIDER_CREDENTIALS_REQUIRED');
  const initial = initialMovieUrl(login, password, id);
  const response = await new Promise((resolve, reject) => {
    const timeoutId = setTimeout(() => {
      pendingByUrl.delete(initial.href);
      reject(new Error('PROVIDER_TIMEOUT'));
    }, REQUEST_TIMEOUT_MS);
    pendingByUrl.set(initial.href, { resolve, reject, timeoutId });
    fetch(initial.href, {
      method: 'GET', redirect: 'manual', cache: 'no-store', credentials: 'omit'
    }).catch(error => {
      const pending = pendingByUrl.get(initial.href);
      if (!pending) return;
      pendingByUrl.delete(initial.href);
      clearTimeout(timeoutId);
      reject(error);
    });
  });
  const url = validVauthUrl(response.location, id);
  if (!url) throw new Error(`LOCATION_UNAVAILABLE_HTTP_${Number(response.statusCode || 0)}`);
  return { mediaId: id, url, statusCode: Number(response.statusCode || 0) };
}

function playerToken() {
  return crypto.randomUUID().replace(/-/g, '');
}

async function prepareMoviePlayer(result) {
  const token = playerToken();
  await chrome.storage.session.set({
    [`player:${token}`]: {
      mediaId: result.mediaId,
      url: result.url,
      expiresAt: Date.now() + PLAYER_TARGET_TTL_MS,
    },
  });
  return {
    token,
    url: chrome.runtime.getURL(`player.html#${token}`),
  };
}

async function playerTarget(token) {
  if (!/^[a-f0-9]{32}$/.test(String(token || ''))) throw new Error('PLAYER_TOKEN_INVALID');
  const key = `player:${token}`;
  const stored = (await chrome.storage.session.get(key))[key];
  if (!stored || Number(stored.expiresAt || 0) <= Date.now()) {
    await chrome.storage.session.remove(key);
    throw new Error('PLAYER_TOKEN_EXPIRED');
  }
  const mediaId = validMediaId(stored.mediaId);
  const url = validVauthUrl(stored.url, mediaId);
  if (!url) throw new Error('PLAYER_TARGET_INVALID');
  return { mediaId, url };
}

function mediaRoute(url) {
  if (url.protocol !== 'chrome-extension:' || url.hostname !== chrome.runtime.id) return null;
  const match = /^\/media\/([a-f0-9]{32})\/(\d{1,20})\.mp4$/.exec(url.pathname);
  return match ? { token: match[1], mediaId: match[2] } : null;
}

async function streamMedia(request, route) {
  if (!['GET', 'HEAD'].includes(request.method)) {
    return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
  }
  const target = await playerTarget(route.token);
  if (target.mediaId !== route.mediaId) return new Response(null, { status: 403 });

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
  if (!responseHeaders.has('content-type')) responseHeaders.set('content-type', 'video/mp4');
  return new Response(request.method === 'HEAD' ? null : upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}

self.addEventListener('fetch', event => {
  let route;
  try { route = mediaRoute(new URL(event.request.url)); }
  catch { return; }
  if (!route) return;
  event.respondWith(streamMedia(event.request, route).catch(() => (
    new Response(null, { status: 502, headers: { 'cache-control': 'no-store' } })
  )));
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'evotv-resolve-movie-url') {
    resolveMovieUrl(message.mediaId)
      .then(async result => {
        if (message.openPlayer !== true) return { ok: true, ...result };
        const player = await prepareMoviePlayer(result);
        return {
          ok: true,
          mediaId: result.mediaId,
          statusCode: result.statusCode,
          playerReady: true,
          playerToken: player.token,
          playerUrl: player.url,
        };
      })
      .then(sendResponse)
      .catch(error => sendResponse({ ok: false, error: String(error?.message || 'RESOLVE_FAILED') }));
    return true;
  }
  if (message?.type === 'evotv-player-target') {
    playerTarget(message.token)
      .then(result => sendResponse({ ok: true, mediaId: result.mediaId }))
      .catch(error => sendResponse({ ok: false, error: String(error?.message || 'PLAYER_FAILED') }));
    return true;
  }
  return false;
});
