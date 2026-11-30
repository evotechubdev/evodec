'use strict';

const REQUEST_TIMEOUT_MS = 25_000;
const pendingByUrl = new Map();
const allowedMediaHosts = new Set(['89.222.120.168:34871', '89.222.120.168:30266']);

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

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== 'evotv-resolve-movie-url') return false;
  resolveMovieUrl(message.mediaId)
    .then(result => sendResponse({ ok: true, ...result }))
    .catch(error => sendResponse({ ok: false, error: String(error?.message || 'RESOLVE_FAILED') }));
  return true;
});
