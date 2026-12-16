import { tmdbSeriesSearchTitle } from './tmdb-feature-artwork.js';

const positiveTtl = 6 * 60 * 60 * 1000;
const negativeTtl = 5 * 60 * 1000;
const cache = new Map();
const pending = new Map();
const titleKey = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/\b(?:19|20)\d{2}\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const yearOf = value => String(value || '').match(/\b(?:19|20)\d{2}\b/)?.[0] || '';
const kindPath = kind => kind === 'series' ? 'tv' : 'movie';
const mediaTitle = (item, kind) => kind === 'series'
  ? [item?.name, item?.original_name] : [item?.title, item?.original_title];
const mediaDate = (item, kind) => kind === 'series' ? item?.first_air_date : item?.release_date;

async function tmdbJson(endpoint) {
  const response = await fetch(endpoint, {
    headers: { accept: 'application/json' }, signal: AbortSignal.timeout(6500),
  });
  if (!response.ok) return null;
  return response.json();
}

async function sourceId(kind, title, tmdbId, apiKey) {
  const directId = Number(tmdbId);
  if (Number.isSafeInteger(directId) && directId > 0) return directId;
  const searchTitle = kind === 'series' ? tmdbSeriesSearchTitle(title) : title;
  if (titleKey(searchTitle).length < 2) return 0;
  const endpoint = new URL(`https://api.themoviedb.org/3/search/${kindPath(kind)}`);
  endpoint.searchParams.set('api_key', apiKey);
  endpoint.searchParams.set('query', String(searchTitle).replace(/\s*(?:\(|\[)?(?:19|20)\d{2}(?:\)|\])?\s*$/, '').trim());
  endpoint.searchParams.set('language', 'pt-BR');
  endpoint.searchParams.set('include_adult', 'false');
  const year = yearOf(searchTitle);
  if (year) endpoint.searchParams.set(kind === 'series' ? 'first_air_date_year' : 'primary_release_year', year);
  const data = await tmdbJson(endpoint);
  const exact = (Array.isArray(data?.results) ? data.results : []).find(candidate =>
    mediaTitle(candidate, kind).some(value => titleKey(value) === titleKey(searchTitle))
      && (!year || yearOf(mediaDate(candidate, kind)) === year));
  return Number(exact?.id) || 0;
}

export async function findTmdbRecommendations({ kind, title, tmdbId = 0 }) {
  if (!['movie', 'series'].includes(kind)) return [];
  const apiKey = String(process.env.TMDB_API_KEY || '').trim();
  if (!apiKey) return [];
  const key = `${kind}:${Number(tmdbId) || titleKey(title)}:${yearOf(title)}`;
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.results;
  if (pending.has(key)) return pending.get(key);
  const request = (async () => {
    const id = await sourceId(kind, title, tmdbId, apiKey);
    if (!Number.isSafeInteger(id) || id < 1) return [];
    const pages = await Promise.all([1, 2].map(async page => {
      const endpoint = new URL(`https://api.themoviedb.org/3/${kindPath(kind)}/${id}/recommendations`);
      endpoint.searchParams.set('api_key', apiKey);
      endpoint.searchParams.set('language', 'pt-BR');
      endpoint.searchParams.set('page', String(page));
      const data = await tmdbJson(endpoint);
      return Array.isArray(data?.results) ? data.results : [];
    }));
    return pages.flat().filter(item => item?.adult !== true);
  })().catch(() => []).then(results => {
    cache.set(key, { results, expiresAt: Date.now() + (results.length ? positiveTtl : negativeTtl) });
    while (cache.size > 500) cache.delete(cache.keys().next().value);
    return results;
  }).finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}

export function matchCatalogRecommendations(entries, recommendations, kind, sourceCatalogId) {
  const byTitle = new Map();
  const byTmdbId = new Map();
  const idField = kind === 'series' ? 'series_id' : 'stream_id';
  for (const entry of entries) {
    const item = entry?.item || {};
    for (const title of [item.name, item.title, item.original_name, item.original_title,
      ...(kind === 'series' ? [tmdbSeriesSearchTitle(item.name)] : [])]) {
      const key = titleKey(title);
      if (!key) continue;
      if (!byTitle.has(key)) byTitle.set(key, []);
      byTitle.get(key).push(entry);
    }
    const tmdbId = Number(item.tmdb_id || item.tmdbId);
    if (Number.isSafeInteger(tmdbId) && tmdbId > 0) byTmdbId.set(tmdbId, entry);
  }
  const seen = new Set();
  const matches = [];
  for (const recommendation of recommendations) {
    if (recommendation?.adult === true) continue;
    const tmdbId = Number(recommendation?.id);
    if (!Number.isSafeInteger(tmdbId) || tmdbId < 1) continue;
    const candidates = [byTmdbId.get(tmdbId), ...mediaTitle(recommendation, kind)
      .flatMap(title => byTitle.get(titleKey(title)) || [])];
    const year = yearOf(mediaDate(recommendation, kind));
    const entry = candidates.find(candidate => {
      const item = candidate?.item;
      const id = String(item?.[idField] || '');
      const knownTmdbId = Number(item?.tmdb_id || item?.tmdbId);
      const itemYear = yearOf(item?.name) || yearOf(item?.releaseDate) || yearOf(item?.release_date)
        || yearOf(item?.first_air_date);
      return /^\d{1,20}$/.test(id) && id !== String(sourceCatalogId) && !seen.has(id)
        && (knownTmdbId === tmdbId || !itemYear || !year || itemYear === year);
    });
    if (!entry) continue;
    seen.add(String(entry.item[idField]));
    const rating = Number(recommendation.vote_average);
    const posterPath = String(recommendation.poster_path || '');
    matches.push({ entry, tmdbId,
      tmdbRating: Number.isFinite(rating) && rating > 0 && rating <= 10 ? rating : 0,
      posterUrl: /^\/[\w.-]+\.(?:jpe?g|png|webp)$/i.test(posterPath)
        ? `https://image.tmdb.org/t/p/w500${posterPath}` : '' });
  }
  return matches;
}
