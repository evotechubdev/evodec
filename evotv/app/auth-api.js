import './release-config.js';

export const FIREBASE_API_KEY = 'AIzaSyDbSMFXN6pmkqfhtBm3no2bXoAbyT_FoAo';
export const APP_PWA_VERSION = globalThis.EVOTV_PWA_RELEASE.version;
export const APP_PWA_VERSION_CODE = globalThis.EVOTV_PWA_RELEASE.versionCode;
export const APP_PWA_CACHE_ID = globalThis.EVOTV_PWA_RELEASE.cacheId;
const FIREBASE_AUTH_URL = `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${FIREBASE_API_KEY}`;
const FIREBASE_REFRESH_URL = `https://securetoken.googleapis.com/v1/token?key=${FIREBASE_API_KEY}`;
export const APP_BACKEND_URL = 'https://multimideas-evo-backend.onrender.com';
const LOGIN_DOMAIN = 'evotv.com.br';
const CLIENT_PLATFORM = 'web';
const REQUEST_TIMEOUT_MS = 30_000;
const PAYMENT_REQUEST_TIMEOUT_MS = 100_000;
const DEVICE_ID_STORAGE_KEY = 'evotv.device-id';

function deviceId() {
  try {
    const stored = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(stored || '')) return stored;
    const generated = crypto.randomUUID();
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, generated);
    return generated;
  } catch { return crypto.randomUUID(); }
}

async function deviceName() {
  const userAgent = navigator.userAgent || '';
  const data = navigator.userAgentData;
  let model = '';
  try { model = String((await data?.getHighEntropyValues?.(['model']))?.model || '').trim(); } catch { /* modelo indisponível */ }
  const platform = String(data?.platform || (/Android/i.test(userAgent) ? 'Android' : /iPhone|iPad/i.test(userAgent) ? 'iOS' : /Windows/i.test(userAgent) ? 'Windows' : /Macintosh/i.test(userAgent) ? 'macOS' : navigator.platform || 'Web'));
  const browser = /Edg\//.test(userAgent) ? 'Edge' : /Firefox\//.test(userAgent) ? 'Firefox' : /Chrome\//.test(userAgent) ? 'Chrome' : /Safari\//.test(userAgent) ? 'Safari' : 'Navegador';
  return `${model || platform} · ${browser}`.slice(0, 80);
}

export class EvoApiError extends Error {
  constructor(message, code = '', status = 0) {
    super(message);
    this.name = 'EvoApiError';
    this.code = code;
    this.status = status;
  }
}

export class EvoAuthApi {
  async signIn(rawLogin, password) {
    const login = String(rawLogin || '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{1,64}$/.test(login)) throw new EvoApiError('Login inválido.');
    const response = await fetchWithTimeout(FIREBASE_AUTH_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: `${login}@${LOGIN_DOMAIN}`, password, returnSecureToken: true }),
    });
    const data = await jsonResponse(response);
    if (!response.ok) {
      const code = text(data?.error?.message);
      if (['INVALID_LOGIN_CREDENTIALS', 'EMAIL_NOT_FOUND', 'INVALID_PASSWORD'].includes(code)) {
        throw new EvoApiError('Login ou senha inválidos.', code, response.status);
      }
      throw new EvoApiError(code || 'Não foi possível entrar no Firebase.', code, response.status);
    }
    return {
      login,
      idToken: requiredText(data, 'idToken'),
      refreshToken: requiredText(data, 'refreshToken'),
      expiresAt: Date.now() + Math.max(integer(data.expiresIn, 3600) - 60, 1) * 1000,
      loginExpiresAt: Date.now() + 12 * 60 * 60 * 1000,
    };
  }

  async account(auth) {
    const data = await this.backend('/api/account', auth);
    const screens = clamp(integer(data.screens, 1), 1, 20);
    return {
      screens,
      customerName: text(data.customerName),
      profileNames: Array.isArray(data.profileNames) ? data.profileNames.map(text) : [],
      profileAvatars: Array.isArray(data.profileAvatars) ? data.profileAvatars.slice(0, 20).map(safeProfileAvatarUrl) : [],
      accountType: (text(data.accountType) || 'STANDARD').toUpperCase(),
      billingRestricted: data.billingRestricted === true,
    };
  }

  async appVersion(auth) {
    const data = await this.backend('/api/app-version', auth);
    return {
      appPwa: text(data.app_pwa),
      appPwaVersionCode: text(data.app_pwa_cod_versao),
      appPwaExtensionVersion: text(data.app_pwa_ext_versao),
    };
  }

  extraCatalog(auth, session, options = null) {
    const params = new URLSearchParams();
    if (options) {
      params.set('compact', '1');
      params.set('paged', '1');
      params.set('category', text(options.category).slice(0, 64));
      if (options.submenu) params.set('submenu', text(options.submenu).slice(0, 32));
      params.set('page', String(clamp(integer(options.page, 1), 1, 100000)));
      params.set('limit', String(clamp(integer(options.limit, 48), 1, 60)));
      params.set('query', text(options.query).slice(0, 100));
      if (options.adult === true) params.set('adult', '1');
      if (Array.isArray(options.ids)) {
        params.set('ids', options.ids.map(text)
          .filter(value => /^[a-z0-9][a-z0-9-]{1,126}[a-z0-9]$/.test(value))
          .slice(0, 256).join(','));
      }
    }
    const suffix = params.size ? `?${params}` : '';
    return this.backend(`/api/extras/catalog${suffix}`, auth, { headers: sessionHeaders(session) });
  }

  extraSeriesEpisodes(auth, session, seriesId) {
    const id = String(seriesId || '');
    if (!/^[a-z0-9][a-z0-9-]{1,126}[a-z0-9]$/.test(id)) throw new EvoApiError('Mininovela inválida.');
    return this.backend(`/api/extras/series/${encodeURIComponent(id)}/episodes`, auth, { headers: sessionHeaders(session) });
  }

  async extraStreamUrl(auth, session, id, seriesId, download = false) {
    const path = download ? '/api/extras/download-ticket' : '/api/extras/stream-ticket';
    const data = await this.backend(path, auth, {
      method: 'POST',
      headers: sessionHeaders(session),
      body: JSON.stringify({ id: String(id || ''), seriesId: String(seriesId || '') }),
    });
    const url = new URL(requiredText(data, 'url'));
    if (url.protocol !== 'https:' || url.origin !== APP_BACKEND_URL
      || !url.pathname.startsWith(download ? '/extra-download/' : '/extra-stream/')) {
      throw new EvoApiError('O servidor retornou um link de conteúdo extra inválido.');
    }
    return url.href;
  }

  homeData(auth, session) {
    return this.backend('/api/home/data', auth, { headers: sessionHeaders(session) });
  }

  homeTmdbRatings(auth, session, items) {
    const media = (Array.isArray(items) ? items : []).map(item => ({
      kind: String(item?.kind || ''), id: String(item?.homeId || item?.id || ''),
    })).filter(item => ['movie', 'series'].includes(item.kind)
      && (/^\d{1,20}$/.test(item.id) || (item.kind === 'series' && /^tmdb-\d{1,20}$/.test(item.id)))).slice(0, 20);
    return this.backend('/api/home/tmdb-ratings', auth, {
      method: 'POST', headers: sessionHeaders(session), body: JSON.stringify({ items: media }),
    });
  }

  homeRecommendations(auth, session, kind, id) {
    const type = String(kind || '').trim();
    const mediaId = String(id || '').trim();
    if (!['movie', 'series'].includes(type)
      || !(/^\d{1,20}$/.test(mediaId) || (type === 'series' && /^tmdb-\d{1,20}$/.test(mediaId)))) {
      throw new EvoApiError('Conteúdo inválido para sugestões.');
    }
    return this.backend('/api/home/recommendations', auth, {
      method: 'POST', headers: sessionHeaders(session),
      body: JSON.stringify({ kind: type, id: mediaId }),
    });
  }

  homeTmdbDetails(auth, session, kind, id, tmdbId = '') {
    const type = String(kind || '').trim();
    const mediaId = String(id || '').trim();
    if (!['movie', 'series'].includes(type)
      || !(/^[1-9]\d{0,19}$/.test(mediaId)
        || (type === 'series' && /^tmdb-[1-9]\d{0,9}$/.test(mediaId))
        || (type === 'movie' && /^tmdb-movie-[1-9]\d{0,9}$/.test(mediaId)))) {
      throw new EvoApiError('Conteúdo inválido para detalhes.');
    }
    return this.backend('/api/home/tmdb-details', auth, {
      method: 'POST', headers: sessionHeaders(session),
      body: JSON.stringify({ kind: type, id: mediaId, tmdbId: String(tmdbId || '').trim() }),
    });
  }

  seriesTmdbHighlights(auth, session, { offset = 0, limit = 32, query = '' } = {}) {
    return this.backend('/api/series/tmdb-highlights', auth, {
      method: 'POST', headers: sessionHeaders(session),
      body: JSON.stringify({ page: Math.floor(Math.max(0, Number(offset) || 0) / Math.max(1, Number(limit) || 32)) + 1,
        limit, query: String(query || '').slice(0, 100) }),
    });
  }

  homeRating(auth, session, kind, id) {
    const type = String(kind || '').trim().toLowerCase();
    const mediaId = String(id || '').trim();
    if (!['movie', 'series'].includes(type) || !(/^\d{1,20}$/.test(mediaId) || (type === 'series' && /^tmdb-\d{1,20}$/.test(mediaId)))) {
      throw new EvoApiError('Conteúdo inválido para avaliação.');
    }
    return this.backend(`/api/home/rating/${encodeURIComponent(type)}/${encodeURIComponent(mediaId)}`, auth, {
      headers: sessionHeaders(session),
    });
  }

  voteHome(auth, session, type, id, rating, media = {}) {
    const kind = String(type || '').trim().toLowerCase();
    const mediaId = String(id || '').trim();
    const value = Number(rating);
    if (!['movie', 'series'].includes(kind) || !(/^\d{1,20}$/.test(mediaId) || (kind === 'series' && /^tmdb-\d{1,20}$/.test(mediaId)))
      || !Number.isInteger(value) || value < 1 || value > 5) {
      throw new EvoApiError('Avaliação inválida.');
    }
    return this.backend('/api/home/vote', auth, {
      method: 'POST',
      headers: sessionHeaders(session),
      body: JSON.stringify({
        type: kind,
        id: mediaId,
        rating: value,
        media: {
          kind,
          id: mediaId,
          title: String(media?.title || '').slice(0, 160),
          // The PC client does not attach an episode/provider cover when the
          // vote represents a whole series. Keep the web payload identical so
          // the backend resolves the series by its provider ID.
          poster: kind === 'series' ? '' : String(media?.poster || '').slice(0, 512),
        },
      }),
    });
  }

  playbackContinue(auth, session) {
    return this.backend('/api/playback-progress/continue', auth, { headers: sessionHeaders(session) });
  }

  syncPlaybackProgress(auth, session, items, played = []) {
    return this.backend('/api/playback-progress/sync', auth, {
      method: 'POST',
      headers: sessionHeaders(session),
      body: JSON.stringify({ items, played }),
    });
  }

  profileFavorites(auth, session) {
    return this.backend('/api/profile/favorites', auth, { headers: sessionHeaders(session) });
  }

  saveProfileFavorites(auth, session, favorites) {
    return this.backend('/api/profile/favorites', auth, {
      method: 'POST', headers: sessionHeaders(session), body: JSON.stringify(favorites),
    });
  }

  news(auth, session) {
    return this.backend('/api/news', auth, { headers: sessionHeaders(session) });
  }

  async homeFeatureArtwork(auth, session, kind, id) {
    if (!['movie', 'series'].includes(kind) || !/^\d{1,20}$/.test(String(id || ''))) return '';
    const data = await this.backend('/api/home/feature-artwork', auth, {
      method: 'POST',
      headers: sessionHeaders(session),
      body: JSON.stringify({ kind, id: String(id) }),
    });
    return tmdbImageUrl(data.imageUrl);
  }

  async homeBackgroundArtwork(auth, session, kind, id, excludeUrls = []) {
    const mediaId = String(id || '');
    if (!['movie', 'series'].includes(kind)
      || !(/^\d{1,20}$/.test(mediaId) || (kind === 'series' && /^tmdb-\d{1,20}$/.test(mediaId)))) return '';
    const data = await this.backend('/api/home/background-artwork', auth, {
      method: 'POST', headers: sessionHeaders(session),
      body: JSON.stringify({ kind, id: mediaId, excludeUrls: excludeUrls.slice(0, 4) }),
    });
    return tmdbImageUrl(data.imageUrl);
  }

  async homeSeriesArtwork(auth, session, id) {
    if (!/^\d{1,20}$/.test(String(id || ''))) return { posterUrl: '', imageUrl: '', synopsis: '' };
    const data = await this.backend('/api/home/feature-artwork', auth, {
      method: 'POST',
      headers: sessionHeaders(session),
      body: JSON.stringify({ kind: 'series', id: String(id) }),
    });
    return {
      posterUrl: tmdbImageUrl(data.posterUrl), imageUrl: httpsImageUrl(data.imageUrl),
      synopsis: typeof data.overview === 'string' ? data.overview.trim()
        : typeof data.synopsis === 'string' ? data.synopsis.trim() : '',
    };
  }

  async seriesEpisodeArtwork(auth, session, seriesId, episodes) {
    const id = String(seriesId || '').trim();
    const requested = (Array.isArray(episodes) ? episodes : []).map(item => ({
      season: Number(item?.season),
      episode: Number(item?.episode),
    })).filter(item => Number.isInteger(item.season) && item.season >= 0 && item.season <= 100
      && Number.isInteger(item.episode) && item.episode >= 1 && item.episode <= 1000).slice(0, 200);
    if (!/^\d{1,20}$/.test(id) || !requested.length) return {};
    const data = await this.backend('/api/home/episode-artwork', auth, {
      method: 'POST',
      headers: sessionHeaders(session),
      body: JSON.stringify({ seriesId: id, episodes: requested }),
    });
    const images = data?.imageUrls && typeof data.imageUrls === 'object' ? data.imageUrls : {};
    return Object.fromEntries(Object.entries(images).filter(([key, imageUrl]) => /^\d{1,3}:\d{1,4}$/.test(key)
      && /^https:\/\/image\.tmdb\.org\/t\/p\/(?:original|w\d+)\/[\w./-]+\.(?:jpe?g|png|webp)$/i.test(String(imageUrl || ''))
      && !String(imageUrl).includes('..')));
  }

  async selectProfile(auth, profile, pin, playbackPublicKey = '') {
    const body = { profile, force: true, pin, deviceId: deviceId(), deviceName: await deviceName() };
    if (playbackPublicKey) {
      if (typeof playbackPublicKey !== 'string' || playbackPublicKey.length < 300
        || playbackPublicKey.length > 1500 || !/^[A-Za-z0-9+/=]+$/.test(playbackPublicKey)) {
        throw new EvoApiError('A extensão forneceu uma chave de reprodução inválida.', 'PLAYBACK_KEY_INVALID');
      }
      body.playbackPublicKey = playbackPublicKey;
    }
    const data = await this.backend('/api/profile', auth, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    const sessionToken = requiredText(data, 'sessionToken');
    const parental = object(data.parental) || {};
    return {
      profile,
      sessionToken,
      parental,
      adultAllowed: data.adultAllowed === true || parental.adultMode === 'free',
      adultVisible: data.adultVisible !== false && parental.adultVisible !== false,
      accountType: (text(data.accountType) || 'STANDARD').toUpperCase(),
      billingRestricted: data.billingRestricted === true,
      avatarUrl: safeProfileAvatarUrl(data.avatarUrl),
      playbackGrant: object(data.playbackGrant),
    };
  }

  async saveProfileAvatar(auth, session, imageDataUrl) {
    const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(imageDataUrl || ''));
    if (!match) throw new EvoApiError('A foto processada não é válida.');
    const binary = atob(match[1]);
    const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
    if (!bytes.length || bytes.length > 512 * 1024
      || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
      throw new EvoApiError('A foto processada não é válida ou ficou muito grande.');
    }
    const data = await this.backend('/api/profile/avatar', auth, {
      method: 'POST',
      headers: { ...sessionHeaders(session), 'content-type': 'image/jpeg' },
      body: bytes,
    });
    const avatarUrl = safeProfileAvatarUrl(data.avatarUrl);
    if (!avatarUrl) throw new EvoApiError('O servidor retornou uma foto inválida.');
    return { avatarUrl };
  }

  paymentConfig(auth, session) {
    return this.backend('/api/payment/config', auth, { headers: sessionHeaders(session) });
  }

  paymentCheckout(auth, session) {
    return this.backend('/api/payment/checkout', auth, {
      method: 'POST', headers: sessionHeaders(session), body: '{}', timeoutMs: PAYMENT_REQUEST_TIMEOUT_MS,
    });
  }

  paymentStatus(auth, session) {
    return this.backend('/api/payment/status', auth, { headers: sessionHeaders(session), timeoutMs: PAYMENT_REQUEST_TIMEOUT_MS });
  }

  parental(auth, session) {
    return this.backend('/api/parental', auth, { headers: sessionHeaders(session) });
  }

  parentalSettings(auth, session) {
    return this.backend('/api/parental/settings', auth, { headers: sessionHeaders(session) });
  }

  async unlockParental(auth, session, pin) {
    const data = await this.backend('/api/parental/unlock', auth, {
      method: 'POST',
      headers: sessionHeaders(session),
      body: JSON.stringify({ pin: String(pin || ''), requirePin: true }),
    });
    if (data.adultAllowed !== true || !data.sessionToken) {
      throw new EvoApiError('O servidor não confirmou a liberação por PIN.');
    }
    return {
      sessionToken: text(data.sessionToken),
      parental: object(data.parental) || session.parental,
      adultAllowed: true,
      adultVisible: data.adultVisible !== false && data.parental?.adultVisible !== false,
      pinVerified: data.pinVerified === true,
    };
  }

  profileSettings(auth, session) {
    return this.backend('/api/profiles/settings', auth, { headers: sessionHeaders(session) });
  }

  async saveProfileSettings(auth, session, settings) {
    const data = await this.backend('/api/profiles/settings', auth, {
      method: 'POST',
      headers: sessionHeaders(session),
      body: JSON.stringify({ profiles: settings.profiles, expectedRevision: settings.revision }),
    });
    if (data.saved !== true || !Array.isArray(data.profileNames)) {
      throw new EvoApiError('O servidor não confirmou o salvamento dos perfis.');
    }
    return { profileNames: data.profileNames.map(text) };
  }

  async saveParental(auth, session, settings) {
    const data = await this.backend('/api/parental/settings', auth, {
      method: 'POST',
      headers: sessionHeaders(session),
      body: JSON.stringify({
        profiles: settings.profiles,
        expectedRevision: settings.revision,
        currentPin: String(settings.currentPin || ''),
        newPin: String(settings.newPin || ''),
      }),
    });
    if (data.saved !== true) throw new EvoApiError('O servidor não confirmou o controle parental.');
    return { saved: true };
  }

  async releaseProfile(auth, session) {
    if (!auth || !session?.sessionToken) return;
    try {
      await this.backend('/api/session', auth, {
        method: 'DELETE',
        headers: sessionHeaders(session),
      });
    } catch { /* limpeza de melhor esforço */ }
  }

  async heartbeatSession(auth, session) {
    if (!auth || !session?.sessionToken) return;
    await this.backend('/api/session/heartbeat', auth, {
      method: 'POST', headers: sessionHeaders(session), body: '{}',
    });
  }

  async watchSession(auth, session, signal) {
    const token = await this.currentToken(auth);
    const response = await fetch(`${APP_BACKEND_URL}/api/session/events`, {
      headers: backendHeaders(token, sessionHeaders(session)),
      signal,
    });
    if (!response.ok) throw await responseError(response);
    const reader = response.body?.getReader();
    if (!reader) return null;
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const result = await reader.read();
      buffer += decoder.decode(result.value || new Uint8Array(), { stream: !result.done });
      let boundary = buffer.match(/\r?\n\r?\n/);
      while (boundary?.index !== undefined) {
        const block = buffer.slice(0, boundary.index);
        buffer = buffer.slice(boundary.index + boundary[0].length);
        const lines = block.split(/\r?\n/);
        const event = lines.find((line) => line.startsWith('event:'))?.slice(6).trim();
        if (event === 'session-ended') {
          const raw = lines.filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim()).join('\n');
          try {
            const data = JSON.parse(raw);
            return { code: text(data.code) || 'SESSION_INVALID', message: text(data.message) || 'A sessão deste perfil foi encerrada.' };
          } catch {
            return { code: 'SESSION_INVALID', message: 'A sessão deste perfil foi encerrada.' };
          }
        }
        boundary = buffer.match(/\r?\n\r?\n/);
      }
      if (result.done) return null;
    }
  }

  async backend(path, auth, init = {}) {
    const token = await this.currentToken(auth);
    const { timeoutMs = REQUEST_TIMEOUT_MS, ...requestInit } = init;
    let response;
    try {
      response = await fetchWithTimeout(`${APP_BACKEND_URL}${path}`, {
        ...requestInit,
        cache: 'no-store',
        headers: backendHeaders(token, requestInit.headers),
      }, timeoutMs);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new EvoApiError('O servidor demorou demais para responder.');
      }
      throw new EvoApiError('Não foi possível acessar o servidor. Verifique a conexão e o CORS do backend.');
    }
    const data = await jsonResponse(response);
    if (!response.ok) throw errorFromData(data, response.status);
    if (!object(data)) throw new EvoApiError('O serviço retornou uma resposta inválida.');
    return data;
  }

  async currentToken(auth) {
    if (!auth?.refreshToken) throw new EvoApiError('Faça login novamente.');
    if (auth.loginExpiresAt && Date.now() >= auth.loginExpiresAt) {
      throw new EvoApiError('Sua sessão de 12 horas terminou. Faça login novamente.', 'LOGIN_EXPIRED', 401);
    }
    if (auth.idToken && Date.now() < auth.expiresAt) return auth.idToken;
    const response = await fetchWithTimeout(FIREBASE_REFRESH_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: auth.refreshToken }),
    });
    const data = await jsonResponse(response);
    if (!response.ok) throw errorFromData(data, response.status);
    auth.idToken = requiredText(data, 'id_token');
    auth.refreshToken = requiredText(data, 'refresh_token');
    auth.expiresAt = Date.now() + Math.max(integer(data.expires_in, 3600) - 60, 1) * 1000;
    return auth.idToken;
  }
}

function sessionHeaders(session) {
  return { 'x-evo-session': session.sessionToken, 'x-evo-profile': String(session.profile) };
}

function backendHeaders(token, extra = {}) {
  const headers = new Headers({
    accept: 'application/json',
    'content-type': 'application/json',
    authorization: `Bearer ${token}`,
    'x-evo-platform': CLIENT_PLATFORM,
    'x-evo-version': APP_PWA_VERSION,
    'x-evo-version-code': APP_PWA_VERSION_CODE,
  });
  new Headers(extra).forEach((value, key) => headers.set(key, value));
  return headers;
}

async function fetchWithTimeout(input, init, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try { return await fetch(input, { ...init, signal: controller.signal }); }
  finally { window.clearTimeout(timer); }
}

async function jsonResponse(response) {
  const body = await response.text();
  if (!body.trim()) return {};
  try { return JSON.parse(body); }
  catch { throw new EvoApiError('O serviço retornou uma resposta inválida.'); }
}

async function responseError(response) {
  return errorFromData(await jsonResponse(response), response.status);
}

function errorFromData(data, status) {
  const code = text(data?.code || data?.error?.code);
  const raw = typeof data?.error === 'string' ? data.error : data?.error?.message || data?.message;
  return new EvoApiError(text(raw).replace(/\bIPTV\b/gi, 'TV') || `O serviço respondeu com o código ${status}.`, code, status);
}

function object(value) { return value && typeof value === 'object' && !Array.isArray(value) ? value : null; }
function text(value) { return value === null || value === undefined ? '' : String(value); }
function tmdbImageUrl(value) {
  const imageUrl = text(value).trim();
  return /^https:\/\/image\.tmdb\.org\/t\/p\/(?:original|w\d+)\/[\w./-]+\.(?:jpe?g|png|webp)$/i.test(imageUrl)
    && !imageUrl.includes('..') ? imageUrl : '';
}
function httpsImageUrl(value) {
  try {
    const url = new URL(text(value).trim());
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}
function safeProfileAvatarUrl(value) {
  try {
    const url = new URL(text(value));
    return url.protocol === 'https:' && url.hostname === 'i.ibb.co' ? url.href : '';
  } catch { return ''; }
}
function integer(value, fallback) { const result = Number.parseInt(text(value), 10); return Number.isFinite(result) ? result : fallback; }
function clamp(value, minimum, maximum) { return Math.min(maximum, Math.max(minimum, value)); }
function requiredText(data, key) { const value = text(data?.[key]); if (!value) throw new EvoApiError(`Campo ausente: ${key}.`); return value; }
