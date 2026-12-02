import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../app/', import.meta.url);
const source = name => readFile(new URL(name, root), 'utf8');

test('PWA consumes the unified backend and never the retired app backend', async () => {
  const files = await Promise.all(['app.js', 'auth-api.js', 'catalog-db.js', 'series-catalog-db.js', 'index.html'].map(source));
  const combined = files.join('\n');
  assert.match(combined, /https:\/\/multimideas-evo-backend\.onrender\.com/);
  assert.doesNotMatch(combined, /multimideas-evo-backend-app\.onrender\.com/);
  assert.match(files[0], /transport:\s*'edge'/);
  const runtimeVersion = /APP_PWA_VERSION = '([^']+)'/.exec(files[1])?.[1];
  const visibleVersion = /Versão:\s*([^<]+)/.exec(files[4])?.[1]?.trim();
  assert.ok(runtimeVersion);
  assert.equal(visibleVersion, runtimeVersion);
  assert.match(files[0], /new URL\(authorizedUrl\.pathname, MEDIA_PROXY_ORIGIN\)/);
  assert.doesNotMatch(files[0], /debugMediaPlayback|LINK HTTP COMPLETO|LINK HTTPS FINAL/);
});

test('PWA does not globally isolate cross-origin artwork', async () => {
  const [app, worker] = await Promise.all([source('app.js'), source('sw.js')]);
  assert.doesNotMatch(`${app}\n${worker}`, /Cross-Origin-Embedder-Policy|Cross-Origin-Opener-Policy|set-isolation-policy|isolateNavigation/);
});

test('PWA cache version and application version stay in lockstep', async () => {
  const [auth, worker] = await Promise.all([source('auth-api.js'), source('sw.js')]);
  const version = /APP_PWA_VERSION = '([^']+)'/.exec(auth)?.[1];
  const code = /APP_PWA_VERSION_CODE = '([a-f0-9]{64})'/.exec(auth)?.[1];
  assert.ok(version && code);
  assert.match(worker, new RegExp(`const CACHE = '${version}${code}'`));
});

test('standalone live screen accepts only the fixed Cloudflare relay', async () => {
  const screen = await source('live-screen.js');
  assert.match(screen, /url\.origin !== MEDIA_PROXY_ORIGIN/);
  assert.match(screen, /url\.pathname\.startsWith\('\/open-stream\/'\)/);
});

test('PWA does not expose the retired offline catalog fallback', async () => {
  const [app, worker, placeholder] = await Promise.all([
    source('app.js'), source('sw.js'), source('assets/media-placeholder.svg'),
  ]);
  assert.doesNotMatch(`${app}\n${worker}\n${placeholder}`, /CAT[ÁA]LOGO OFFLINE|poster-placeholder/i);
  assert.match(app, /assets\/media-placeholder\.svg/);
});

test('PWA prepares the initial Home before revealing the selected profile', async () => {
  const [app, styles] = await Promise.all([source('app.js'), source('styles.css')]);
  assert.match(app, /updateSessionUi\(\);\s*const homeReady = await enterHomeView\(\);[\s\S]*?showScreen\('app'\)/);
  assert.doesNotMatch(app, /showScreen\('app'\);\s*void enterHomeView\(\)/);
  assert.match(app, /await Promise\.allSettled\(firstItems\.map\(item => hydrateHomeFeatureArtwork\(item, generation\)\)\);[\s\S]*?item\.tmdbFeatureImageUrl[\s\S]*?map\(preloadHomeImage\)/);
  assert.match(app, /items\.slice\(0, 5\)\.map\(createHomeCard\)/);
  assert.match(app, /news\.items\) \? news\.items : \[\]\)\.slice\(0, 5\)/);
  assert.match(app, /active\.key === 'continueWatching' \? ' is-continue-watching' : ''/);
  assert.match(styles, /\.home-dashboard\.is-continue-watching[\s\S]*?height:\s*max\(590px, calc\(100dvh - 142px\)\)/);
  assert.match(styles, /\.home-dashboard\.is-continue-watching > \.home-row[\s\S]*?position:\s*absolute[\s\S]*?bottom:\s*0/);
  assert.match(app, /poster:\s*firstHomeImage\(catalog\.poster, raw\.poster\)/);
  assert.match(app, /for \(let attempt = 0; attempt < 1 && !details; attempt \+= 1\)/);
  assert.match(app, /showProfileLoading\(\)[\s\S]*?await enterHomeView\(\)[\s\S]*?hideProfileLoading\(\)/);
  assert.match(styles, /\.profile-loading-dots span[\s\S]*?animation:\s*profile-dot-flow/);
  assert.match(app, /if \(!homeReady\) notice\(/);
  assert.match(app, /action:\s*'get_series'[\s\S]*?\.catch\(\(\) => \{\}\)/);
  assert.match(app, /item\.continueEpisodeLabel = episodeName \? `Epis\\u00f3dio/);
  assert.match(app, /const providerBackdrop = firstHomeImage\(item\.backdrop\)[\s\S]*?return providerBackdrop/);
  assert.doesNotMatch(app, /image\.crossOrigin = 'anonymous'/);
  assert.match(app, /requestHomeCatalogByIds\('movie'[\s\S]*?requestHomeCatalogByIds\('series'/);
  assert.match(app, /const movieCatalog = mapHomeCatalog\(moviesRaw, 'movie', metrics\.movies \|\| \[\]\)/);
  assert.match(app, /let featureImage = firstHomeImage\(details\.backdrop_path, details\.backdrop\)[\s\S]*?api\.homeFeatureArtwork/);
  assert.match(app, /mediaBackdropImage[\s\S]*?seriesBackdropImage/);
  assert.match(app, /async function hydrateShowDetails[\s\S]*?item\.stream_icon[\s\S]*?elements\.modalBackdrop/);
  assert.doesNotMatch(app, /hydrateShowDetails[\s\S]{0,900}fetchMovieDetails/);
  assert.match(app, /episodes\.evoSeriesInfo[\s\S]*?elements\.seriesBackdrop/);
  assert.match(app, /text\.startsWith\('\['\)[\s\S]*?JSON\.parse\(text\)/);
  assert.match(app, /replace\(\/\^https:\\\/\{3,\}\/i, 'https:\/\/'\)/);
  assert.match(app, /if \(!text\) return ''/);
  assert.match(app, /const initialPoster = firstHomeImage\(item\.stream_icon[\s\S]*?if \(resolvedPoster\) item\.stream_icon = resolvedPoster/);
  assert.match(app, /function decodedMediaText[\s\S]*?decodeURIComponent[\s\S]*?TextDecoder\('utf-8'/);
  assert.match(styles, /body\.catalog-page \.media-layout[\s\S]*?min-height:\s*430px/);
  assert.match(styles, /\.series-header \{[\s\S]*?min-height:\s*430px/);
});
