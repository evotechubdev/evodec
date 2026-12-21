import {
  APP_BACKEND_URL,
  APP_PWA_CACHE_ID,
  APP_PWA_VERSION,
  APP_PWA_VERSION_CODE,
  EvoAuthApi,
  FIREBASE_API_KEY,
} from './auth-api.js';
import { clearLegacyCatalog, normalized } from './catalog-db.js';
import { clearSeriesCatalogCache, episodesForSeries } from './series-catalog-db.js';
import { episodeDurationClock } from './episode-duration.js';
import { episodeDetailBadges } from './episode-media-info.js';
import { PlaybackProgress } from './playback-progress.js';
import {
  clearProfilePins,
  clearRememberedCredentials,
  clearRememberedAuth,
  deleteProfilePin,
  readProfilePin,
  readRememberedCredentials,
  saveProfilePin,
  saveRememberedCredentials,
  saveRememberedAuth,
} from './device-vault.js';

const PAGE_SIZE = 32;
const HOME_CARD_LIMIT = 5;
const MEDIA_BACKEND_URL = APP_BACKEND_URL;
const MEDIA_PROXY_ORIGIN = 'https://evotv-media-relay.evotechubdev.workers.dev';
const TICKET_TIMEOUT_MS = 45_000;
const MOVIE_TICKET_TIMEOUT_MS = 90_000;
const APPLE_MOBILE_DEVICE = /iPhone|iPad|iPod/i.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const LINK_BRIDGE_PROBE_TIMEOUT_MS = APPLE_MOBILE_DEVICE ? 2_500 : 3_000;
const LINK_BRIDGE_CONTROL_TIMEOUT_MS = APPLE_MOBILE_DEVICE ? 10_000 : 4_000;
const LINK_BRIDGE_REQUEST_TIMEOUT_MS = 55_000;
const LINK_BRIDGE_VARIANT = 'chrome';
const APP_VERSION_MISMATCH_MESSAGE = 'Versão de cache diferente da versão publicada, faça limpeza de cache e cookies do seu navegador e teste novamente, se persistir o erro contate o suporte.';
const SAVED_LOGIN_KEY = 'evo_app_login_v1';
const MOVIE_RELEASES_CATEGORY = 'evo_movie_releases_2026';
const SERIES_HIGHLIGHTS_CATEGORY = 'evo_series_tmdb_highlights';
const RECENT_CATEGORY = 'evo_recent';
const FAVORITES_CATEGORY = 'evo_content_favorites';
const SHOW_FAVORITES_CATEGORY = 'evo_show_favorites';
const ALL_CATEGORY = 'all';
const LIVE_FAVORITES_CATEGORY = 'evo_channel_list';
const LIVE_MAINTENANCE_CATEGORY = 'evo_live_maintenance';
const EXTRA_FAVORITES_CATEGORY = 'evo_extra_favorites';
const EXTRA_GAMES_FALLBACK = [
  { id: 'nfsu2', title: 'Need for Speed Underground 2', description: 'Versão recompilada para navegador com WebAssembly e WebGPU, modo carreira, free roam e partidas online.', targetUrl: 'https://nfsu2.xyz/#play', imageFile: 'nfsu2-cover-hd.png', musicTitle: 'Get Low', musicArtist: 'Lil Jon & The East Side Boyz com Ying Yang Twins', musicFile: 'get-low.mp3' },
  { id: 'bt3', title: 'Dragon Ball Z: Budokai Tenkaichi 3', description: 'Dragon Ball Z: Budokai Tenkaichi 3 é um jogo eletrônico para PlayStation 2 e Wii em 3D, dos gêneros ação e luta, desenvolvido pela Spike e publicado pela Atari. Foi lançado em 2007.', targetUrl: 'https://dragonballbt3.online/', imageFile: 'bt3-cover-hd.png', musicTitle: 'Temos a Força', musicArtist: '', musicFile: 'temos-a-forca.m4a' },
];
const gameMusicAudio = new Audio();
gameMusicAudio.loop = true;
gameMusicAudio.preload = 'none';
let activeGameMusicId = '';
let activeGameFrame = null;
let extraLoadingTimer = 0;
const api = new EvoAuthApi();
let playbackProgressStorage = null;
try { playbackProgressStorage = window.localStorage; } catch { /* armazenamento local opcional */ }
const playbackProgress = new PlaybackProgress({
  storage: playbackProgressStorage,
  remote: { sync: (items, played = []) => api.syncPlaybackProgress(state.auth, state.session, items, played) },
});

let storedView = 'grid';
try { storedView = localStorage.getItem('evotv-catalog-view') === 'list' ? 'list' : 'grid'; } catch { /* opcional */ }
let publicContactsCache = null;
let publicContactsRequest = null;

const state = {
  catalog: null, catalogLoad: null, catalogWarmup: null, categories: [], filtered: [],
  page: { offset: 0, hasMore: false, loading: false, generation: 0 }, searchTimer: 0,
  activeSection: 'home', seriesCatalog: null, liveCatalog: null, showCatalog: null, extraCatalog: null, adultExtraCatalog: null, activeSeries: null, activeSeriesEpisodes: [], seriesSeason: '', favoriteEpisodesOnly: false,
  selected: null, candidateIndex: 0, moviePlaybackRetries: 0, ticketController: null, mpegtsPlayer: null, hlsPlayer: null, playbackAttempt: 0, screenPlaybackUrl: '',
  progressTracker: null, extensionProgressToken: '',
  liveChannelNavigation: null, liveNavigationPending: false, mediaControlsHideTimer: 0,
  selectedShowPartIndex: 0,
  miniLivePlayers: new Map(), ownLiveScreens: new Map(), nextMiniLivePlayerId: 0, nextOwnScreenId: 0, preserveLiveOnModalClose: false,
  restoreModalAfterPictureInPicture: false,
  liveFavorites: null, adultLiveFavorites: null,
  liveFavoriteKeysById: new Map(),
  view: storedView, auth: null, account: null, session: null, pendingProfile: 0,
  busy: false, adultView: false, profileSettings: null, parentalSettings: null,
  parentalMode: 'settings', sessionWatcher: null, sessionWatcherRetry: 0, noticeTimer: null, rememberDevice: true, extrasMenuOpen: false,
  homeData: null, homeTab: '', homeSelection: null, homeLoadGeneration: 0, homeSelectionRequest: 0, homeCarouselTimer: 0,
  favorites: new Set(),
};

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const extensionPlayerFrame = document.createElement('iframe');
extensionPlayerFrame.id = 'extension-player';
extensionPlayerFrame.title = 'EVOTV Player';
extensionPlayerFrame.allow = 'autoplay; fullscreen; picture-in-picture';
extensionPlayerFrame.hidden = true;
$('#trailer-player').insertAdjacentElement('afterend', extensionPlayerFrame);
function createRatingUi(prefix, buttonClass, label) {
  const button = document.createElement('button');
  button.id = `rate-${prefix}`; button.className = buttonClass; button.type = 'button';
  button.textContent = `🏆 ${label}`; button.hidden = true;
  button.setAttribute('aria-expanded', 'false'); button.setAttribute('aria-controls', `${prefix}-rating-panel`);
  const panel = document.createElement('div'); panel.id = `${prefix}-rating-panel`; panel.className = 'rating-panel'; panel.hidden = true;
  const options = document.createElement('div'); options.id = `${prefix}-rating-options`; options.className = 'rating-options';
  options.setAttribute('role', 'group'); options.setAttribute('aria-label', 'Escolha a quantidade de taças da avaliação na EVOTV');
  const status = document.createElement('p'); status.id = `${prefix}-rating-status`; status.className = 'media-rating-status';
  status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  panel.append(options, status);
  return { button, panel, options, status };
}
const mediaRatingUi = createRatingUi('media', 'detail-action', 'Avaliar na EVOTV');
$('#trailer-media').insertAdjacentElement('afterend', mediaRatingUi.button);
$('.media-detail-actions').insertAdjacentElement('afterend', mediaRatingUi.panel);
const seriesRatingUi = createRatingUi('series', 'series-detail-button secondary', 'Avaliar série na EVOTV');
$('#suggestions-series').insertAdjacentElement('afterend', seriesRatingUi.button);
$('#series-plot').insertAdjacentElement('afterend', seriesRatingUi.panel);
const seriesActionsMenu = $('.series-detail-actions');
const seriesActionsMenuToggle = $('#series-actions-menu-toggle');
seriesActionsMenu.id = 'series-actions-menu';
seriesActionsMenu.setAttribute('aria-label', 'Opções da série');
seriesActionsMenu.hidden = true;
$('.series-menu-anchor').append(seriesActionsMenu);
const mediaBackdropImage = document.createElement('img');
mediaBackdropImage.id = 'media-backdrop'; mediaBackdropImage.className = 'media-backdrop';
mediaBackdropImage.alt = ''; mediaBackdropImage.setAttribute('aria-hidden', 'true'); mediaBackdropImage.hidden = true;
$('#media-modal .media-layout').prepend(mediaBackdropImage);
const seriesBackdropImage = document.createElement('img');
seriesBackdropImage.id = 'series-backdrop'; seriesBackdropImage.className = 'series-backdrop';
seriesBackdropImage.alt = ''; seriesBackdropImage.setAttribute('aria-hidden', 'true'); seriesBackdropImage.hidden = true;
$('#series-dialog .series-header').prepend(seriesBackdropImage);
const elements = {
  loginScreen: $('#login-screen'), profileScreen: $('#profile-screen'), appScreen: $('#app-screen'),
  loginVersion: $('#login-version'),
  profileLoadingOverlay: $('#profile-loading-overlay'),
  loginLogoButton: $('#login-logo-button'), contactsDialog: $('#contacts-dialog'), contactsStatus: $('#contacts-status'), contactLinks: $('#contact-links'),
  commercialContact: $('#commercial-contact'), commercialNumber: $('#commercial-number'), supportContact: $('#support-contact'), supportNumber: $('#support-number'),
  loginForm: $('#login-form'), username: $('#username'), password: $('#password'), passwordVisibility: $('#password-visibility'), rememberLogin: $('#remember-login'),
  loginButton: $('#login-button'), loginError: $('#login-error'), profileGrid: $('#profile-grid'),
  profileUser: $('#profile-user'), profileError: $('#profile-error'), profilePinDialog: $('#profile-pin-dialog'),
  profilePinForm: $('#profile-pin-form'), profilePin: $('#profile-pin'), profilePinTitle: $('#profile-pin-title'),
  profilePinError: $('#profile-pin-error'), rememberProfilePin: $('#remember-profile-pin'), profileSettingsDialog: $('#profile-settings-dialog'),
  profileSettingsList: $('#profile-settings-list'), profileSettingsError: $('#profile-settings-error'),
  parentalDialog: $('#parental-dialog'), parentalTitle: $('#parental-title'), parentalDescription: $('#parental-description'),
  parentalForm: $('#parental-form'), parentalCurrentField: $('#parental-current-field'), parentalPinLabel: $('#parental-pin-label'),
  parentalPin: $('#parental-pin'), parentalOptions: $('#parental-options'), parentalProfiles: $('#parental-profiles'),
  parentalNewPinLabel: $('#parental-new-pin-label'), parentalNewPin: $('#parental-new-pin'),
  parentalError: $('#parental-error'), parentalSubmit: $('#parental-submit'),
  profileSettingsButton: $('#profile-settings'), parentalSettingsButton: $('#parental-settings'),
  accountMenuToggle: $('#account-menu-toggle'), accountMenuPanel: $('#account-menu-panel'),
  profilePhotoButton: $('#profile-photo-button'), profilePhotoInput: $('#profile-photo-input'),
  accountAvatarPhoto: $('#account-avatar-photo'), accountAvatarFallback: $('.account-avatar-fallback'),
  accountMenuPhoto: $('#account-menu-photo'), accountMenuPhotoFallback: $('.account-menu-photo-fallback'),
  accountMenuProfileName: $('#account-menu-profile-name'), accountMenuType: $('#account-menu-type'), sidebarProfileName: $('#sidebar-profile-name'), paymentSystem: $('#payment-system'),
  paymentDialog: $('#payment-dialog'), paymentBrandLogo: $('#payment-brand-logo'), paymentStatus: $('#payment-status'),
  paymentSummary: $('#payment-summary'), paymentLogin: $('#payment-login'), paymentCustomerName: $('#payment-customer-name'),
  paymentProfiles: $('#payment-profiles'), paymentPlan: $('#payment-plan'), paymentValue: $('#payment-value'),
  paymentBillingDay: $('#payment-billing-day'), paymentDueDate: $('#payment-due-date'), paymentChargeStatus: $('#payment-charge-status'),
  paymentCheckout: $('#payment-checkout'), paymentQr: $('#payment-qr'), paymentPixCode: $('#payment-pix-code'),
  paymentCopy: $('#payment-copy'), paymentInvoice: $('#payment-invoice'), paymentError: $('#payment-error'),
  paymentGenerate: $('#payment-generate'), paymentRefresh: $('#payment-refresh'), paymentReopenProfile: $('#payment-reopen-profile'),
  switchProfile: $('#switch-profile'), logout: $('#logout-button'), accountType: $('#account-type'),
  adultNav: $('#adult-nav'), adultTypes: $('#adult-types'), adultChannelsNav: $('#adult-channels-nav'), adultSeriesNav: $('#adult-series-nav'), adultMoviesNav: $('#adult-movies-nav'),
  extrasNav: $('#extras-nav'), extraTypes: $('#extra-types'), mininovelasNav: $('#vertical-mininovelas-nav'), extraSeriesNav: $('#series-extra-nav'), extraMoviesNav: $('#movies-extra-nav'),
  homeNav: $('#home-nav'), channelsNav: $('#channels-nav'), moviesNav: $('#movies-nav'), seriesNav: $('#series-nav'), showsNav: $('#shows-nav'), heading: $('#catalog-heading'),
  notice: $('#app-notice'), search: $('#catalog-search'), searchLabel: $('.pc-search-box'), category: $('#category-filter'), categoryStrip: $('#category-strip'),
  grid: $('#catalog-grid'), status: $('#app-status'), sentinel: $('#load-sentinel'),
  seriesDialog: $('#series-dialog'), seriesCover: $('#series-cover'), seriesTitle: $('#series-title'), seriesMetrics: $('#series-metrics'),
  seriesPlot: $('#series-plot'), seriesBackdrop: seriesBackdropImage, seriesLoading: $('#series-loading'), seasonTabs: $('#season-tabs'), episodeList: $('#episode-list'),
  rateSeries: seriesRatingUi.button, seriesRatingPanel: seriesRatingUi.panel, seriesRatingOptions: seriesRatingUi.options, seriesRatingStatus: seriesRatingUi.status,
  liveChoiceList: $('#live-choice-list'),
  showParts: null,
  closeSeries: $('#close-series'), favoriteSeries: $('#favorite-series'), favoriteEpisodesFilter: $('#favorite-episodes-filter'), seriesTrailer: $('#series-trailer'),
  modal: $('#media-modal'), modalTitle: $('#media-title'), modalMeta: $('#media-meta'), mediaMetrics: $('#media-metrics'),
  suggestionsDialog: $('#home-suggestions-dialog'), suggestionsTitle: $('#home-suggestions-title'),
  suggestionsEyebrow: $('.home-suggestions-heading .eyebrow'),
  suggestionsFor: $('#home-suggestions-for'), suggestionsStatus: $('#home-suggestions-status'),
  suggestionsCarousel: $('.home-suggestions-carousel'), suggestionsTrack: $('#home-suggestions-track'),
  suggestionsPrev: $('#home-suggestions-prev'), suggestionsNext: $('#home-suggestions-next'),
  suggestionsClose: $('#home-suggestions-close'),
  modalImage: $('#media-image'), modalBackdrop: mediaBackdropImage, modalSynopsis: $('#media-synopsis'), video: $('#media-player'), trailerPlayer: $('#trailer-player'), extensionPlayer: extensionPlayerFrame, playerMessage: $('#player-message'),
  mediaKind: $('#media-kind'), playerSurface: $('.media-player-surface'), playerToolbar: $('#media-player-toolbar'),
  volumeButton: $('#media-volume-button'), volumeSlider: $('#media-volume'), maximizeScreen: $('#maximize-media-screen'),
  mediaActions: $('.media-detail-actions'), play: $('#play-media'), trailer: $('#trailer-media'), favoriteMovie: $('#favorite-movie'),
  suggestionsMedia: $('#suggestions-media'), suggestionsSeries: $('#suggestions-series'), openLiveScreen: $('#open-live-screen'), close: $('#close-modal'),
  rateMedia: mediaRatingUi.button, mediaRatingPanel: mediaRatingUi.panel, mediaRatingOptions: mediaRatingUi.options, mediaRatingStatus: mediaRatingUi.status,
  previousLiveChannel: $('#previous-live-channel'), nextLiveChannel: $('#next-live-channel'),
  miniLiveDock: $('#live-mini-dock'), viewButtons: $$('[data-view]'),
};
function closeSeriesActionsMenu(restoreFocus = false) {
  if (seriesActionsMenu.hidden) return;
  seriesActionsMenu.hidden = true;
  seriesActionsMenuToggle.setAttribute('aria-expanded', 'false');
  if (restoreFocus) seriesActionsMenuToggle.focus();
}
seriesActionsMenuToggle.addEventListener('click', () => {
  const open = seriesActionsMenu.hidden;
  seriesActionsMenu.hidden = !open;
  seriesActionsMenuToggle.setAttribute('aria-expanded', String(open));
  if (open) requestAnimationFrame(() => seriesActionsMenu.querySelector('button:not([hidden]):not(:disabled)')?.focus());
});
seriesActionsMenu.addEventListener('click', event => {
  if (event.target.closest?.('button')) closeSeriesActionsMenu();
});
document.addEventListener('pointerdown', event => {
  if (!seriesActionsMenu.hidden && !seriesActionsMenu.contains(event.target)
    && !seriesActionsMenuToggle.contains(event.target)) closeSeriesActionsMenu();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !seriesActionsMenu.hidden) {
    event.preventDefault(); event.stopPropagation(); closeSeriesActionsMenu(true);
  }
});
elements.seriesDialog.addEventListener('close', () => closeSeriesActionsMenu());
const tmdbDetailsDialog = document.createElement('dialog');
tmdbDetailsDialog.id = 'tmdb-details-dialog';
tmdbDetailsDialog.className = 'tmdb-details-dialog';
tmdbDetailsDialog.setAttribute('aria-labelledby', 'tmdb-details-title');
tmdbDetailsDialog.innerHTML = `<button class="tmdb-details-close" type="button" aria-label="Fechar detalhes">×</button><main class="tmdb-details-scroll"><div class="tmdb-details-hero"><img class="tmdb-details-backdrop" alt=""><div class="tmdb-details-hero-shade"></div><div class="tmdb-details-heading"><img class="tmdb-details-poster" alt=""><div><p class="eyebrow">DETALHES</p><h2 id="tmdb-details-title"></h2><p class="tmdb-details-tagline"></p><div class="tmdb-details-certification" hidden></div></div></div></div><div class="tmdb-details-content"><p class="tmdb-details-status" role="status" aria-live="polite"></p><section class="tmdb-details-overview"></section><section class="tmdb-details-facts"></section><div class="tmdb-details-sections"></div><p class="tmdb-details-attribution">Dados e imagens fornecidos pelo TMDB.</p></div></main>`;
document.body.append(tmdbDetailsDialog);
const tmdbDetailsUi = {
  close: tmdbDetailsDialog.querySelector('.tmdb-details-close'),
  title: tmdbDetailsDialog.querySelector('#tmdb-details-title'),
  backdrop: tmdbDetailsDialog.querySelector('.tmdb-details-backdrop'),
  poster: tmdbDetailsDialog.querySelector('.tmdb-details-poster'),
  tagline: tmdbDetailsDialog.querySelector('.tmdb-details-tagline'),
  certification: tmdbDetailsDialog.querySelector('.tmdb-details-certification'),
  status: tmdbDetailsDialog.querySelector('.tmdb-details-status'),
  overview: tmdbDetailsDialog.querySelector('.tmdb-details-overview'),
  facts: tmdbDetailsDialog.querySelector('.tmdb-details-facts'),
  sections: tmdbDetailsDialog.querySelector('.tmdb-details-sections'),
};
const tmdbDetailsCache = new Map();
const tmdbDetailsPending = new Map();
let tmdbDetailsRequest = 0;
for (const [parent, target, label] of [
  [elements.mediaActions, elements.modal, 'MÍDIA'],
  [elements.seriesPlot, elements.seriesDialog, 'SÉRIE'],
]) {
  if (!parent || !target) continue;
  const actionRow = parent === elements.mediaActions
    ? parent : elements.seriesDialog.querySelector('.series-detail-actions');
  if (!actionRow) continue;
  const button = document.createElement('button');
  button.type = 'button'; button.className = 'tmdb-details-open-button'; button.textContent = '+ Detalhes';
  button.setAttribute('aria-label', `Abrir detalhes TMDB de ${label.toLocaleLowerCase('pt-BR')}`);
  button.hidden = true;
  actionRow.prepend(button);
  button.addEventListener('click', () => {
    const item = parent === elements.mediaActions ? state.selected : state.activeSeries;
    if (item) void openTmdbDetails({ ...item, kind: parent === elements.mediaActions ? 'movie' : 'series' });
  });
  if (parent === elements.mediaActions) elements.tmdbDetailsMediaButton = button;
  else elements.tmdbDetailsSeriesButton = button;
}
const mediaActionsOriginalParent = elements.mediaActions.parentNode;
const mediaActionsOriginalNext = elements.mediaActions.nextSibling;
const mediaTitleRow = document.createElement('div');
mediaTitleRow.className = 'media-title-row';
const mediaMenuAnchor = document.createElement('div');
mediaMenuAnchor.className = 'media-menu-anchor';
const mediaMenuToggle = document.createElement('button');
mediaMenuToggle.id = 'media-actions-menu-toggle';
mediaMenuToggle.className = 'media-menu-toggle';
mediaMenuToggle.type = 'button';
mediaMenuToggle.textContent = '⋮';
mediaMenuToggle.setAttribute('aria-label', 'Opções do filme');
mediaMenuToggle.setAttribute('aria-haspopup', 'menu');
mediaMenuToggle.setAttribute('aria-expanded', 'false');
mediaMenuToggle.setAttribute('aria-controls', 'media-actions-menu');
mediaMenuToggle.hidden = true;
elements.modalTitle.replaceWith(mediaTitleRow);
mediaTitleRow.append(elements.modalTitle, mediaMenuAnchor);
mediaMenuAnchor.append(mediaMenuToggle);
elements.mediaActions.id = 'media-actions-menu';
elements.mediaActions.setAttribute('aria-label', 'Opções do filme');
elements.mediaActions.setAttribute('role', 'menu');
elements.mediaActions.hidden = true;
const moviePlaybackAction = document.createElement('div');
moviePlaybackAction.className = 'movie-playback-action';
moviePlaybackAction.hidden = true;
const mediaPlayPlaceholder = document.createComment('movie playback action');
elements.play.replaceWith(mediaPlayPlaceholder);
moviePlaybackAction.append(elements.play);
elements.modalSynopsis.insertAdjacentElement('afterend', moviePlaybackAction);
function closeMovieActionsMenu(restoreFocus = false) {
  if (elements.mediaActions.hidden) return;
  elements.mediaActions.hidden = true;
  mediaMenuToggle.setAttribute('aria-expanded', 'false');
  if (restoreFocus) mediaMenuToggle.focus();
}
function setMediaActionLayout(isMovie) {
  closeMovieActionsMenu();
  if (isMovie) {
    mediaMenuAnchor.append(elements.mediaActions);
    elements.mediaActions.classList.add('movie-actions-menu');
    elements.mediaActions.hidden = true;
    mediaMenuToggle.hidden = false;
    moviePlaybackAction.hidden = false;
    moviePlaybackAction.append(elements.play);
    elements.play.hidden = false;
  } else {
    mediaActionsOriginalParent.insertBefore(elements.mediaActions, mediaActionsOriginalNext);
    elements.mediaActions.classList.remove('movie-actions-menu');
    elements.mediaActions.hidden = false;
    mediaMenuToggle.hidden = true;
    moviePlaybackAction.hidden = true;
    elements.mediaActions.insertBefore(elements.play, elements.trailer);
  }
}
mediaMenuToggle.addEventListener('click', () => {
  const open = elements.mediaActions.hidden;
  elements.mediaActions.hidden = !open;
  mediaMenuToggle.setAttribute('aria-expanded', String(open));
  if (open) requestAnimationFrame(() => elements.mediaActions.querySelector('button:not([hidden]):not(:disabled)')?.focus());
});
elements.mediaActions.addEventListener('click', event => {
  if (event.target.closest?.('button')) closeMovieActionsMenu();
});
document.addEventListener('pointerdown', event => {
  if (!elements.mediaActions.hidden && !elements.mediaActions.contains(event.target)
    && !mediaMenuToggle.contains(event.target)) closeMovieActionsMenu();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !elements.mediaActions.hidden && !mediaMenuToggle.hidden) {
    event.preventDefault(); event.stopPropagation(); closeMovieActionsMenu(true);
  }
});
tmdbDetailsUi.close.addEventListener('click', () => tmdbDetailsDialog.close());
elements.modalImage.addEventListener('error', () => {
  const fallback = state.selected?.kind === 'show' ? './assets/fallback-shows.png' : './assets/media-placeholder.svg';
  if (elements.modalImage.src !== new URL(fallback, location.href).href) elements.modalImage.src = fallback;
});
const seriesControls = document.createElement('div');
seriesControls.className = 'series-player-controls';
seriesControls.hidden = true;
seriesControls.innerHTML = `<input class="series-player-seek" type="range" min="0" max="1000" value="0" aria-label="Posição do episódio"><div class="series-player-controls-row"><button class="series-player-play" type="button" aria-label="Reproduzir" title="Reproduzir"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="play-symbol" d="M7 4v16l13-8L7 4Z"/><path class="pause-symbol" d="M6 4h4v16H6zm8 0h4v16h-4z"/></svg></button><span class="series-player-time">0:00 / 0:00</span><span class="series-player-spacer"></span><span class="series-player-episode-buttons"></span><button class="series-player-mute" type="button" aria-label="Silenciar" title="Silenciar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 4V5L7 9H3Z"/><path class="sound-symbol" d="M15 8a5 5 0 0 1 0 8m2-11a9 9 0 0 1 0 14"/><path class="muted-symbol" d="m16 9 5 6m0-6-5 6"/></svg></button><input class="series-player-volume" type="range" min="0" max="1" step="0.05" value="1" aria-label="Volume do episódio"><button class="series-player-fullscreen" type="button" aria-label="Tela cheia" title="Tela cheia"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5"/></svg></button></div>`;
elements.playerSurface.append(seriesControls);
elements.seriesControls = seriesControls;
elements.seriesSeek = seriesControls.querySelector('.series-player-seek');
elements.seriesPlay = seriesControls.querySelector('.series-player-play');
elements.seriesTime = seriesControls.querySelector('.series-player-time');
elements.seriesMute = seriesControls.querySelector('.series-player-mute');
elements.seriesVolume = seriesControls.querySelector('.series-player-volume');
elements.seriesFullscreen = seriesControls.querySelector('.series-player-fullscreen');
for (const [direction, label, path] of [
  ['previous', 'Episódio anterior', 'M5 5h2v14H5V5Zm0 7 10-7v14L5 12Z'],
  ['next', 'Próximo episódio', 'M17 5h2v14h-2V5Zm2 7L9 5v14l10-7Z'],
]) {
  const button = document.createElement('button');
  button.type = 'button'; button.className = 'series-player-episode-button';
  button.title = label; button.setAttribute('aria-label', label); button.hidden = true;
  button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
  seriesControls.querySelector('.series-player-episode-buttons').append(button);
  elements[direction === 'previous' ? 'previousEpisode' : 'nextEpisode'] = button;
}
const playerActionButtons = seriesControls.querySelector('.series-player-episode-buttons');
elements.previousLiveChannel.classList.add('series-player-live-previous');
elements.previousLiveChannel.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5h2v14H5V5Zm0 7 10-7v14L5 12Z"/></svg>';
elements.nextLiveChannel.classList.add('series-player-live-next');
elements.nextLiveChannel.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 5h2v14h-2V5Zm2 7L9 5v14l10-7Z"/></svg>';
playerActionButtons.append(elements.previousLiveChannel, elements.nextLiveChannel);
seriesControls.querySelector('.series-player-controls-row').insertBefore(elements.openLiveScreen, elements.seriesFullscreen);
elements.loginVersion.textContent = `Versão: ${APP_PWA_VERSION}`;

function showScreen(name) {
  elements.loginScreen.hidden = name !== 'login';
  elements.profileScreen.hidden = name !== 'profiles';
  elements.appScreen.hidden = name !== 'app';
}

async function validatePublishedAppVersion(auth) {
  const published = await api.appVersion(auth);
  let cacheMatches = false;
  try {
    if ('serviceWorker' in navigator) await navigator.serviceWorker.ready;
    cacheMatches = 'caches' in window && await caches.has(APP_PWA_CACHE_ID);
  } catch { cacheMatches = false; }
  const publishedVersionCode = String(published.appPwaVersionCode || '').toLowerCase();
  if (published.appPwa !== APP_PWA_VERSION || publishedVersionCode !== APP_PWA_VERSION_CODE || !cacheMatches) {
    await clearRememberedAuth().catch(() => {});
    throw new Error(APP_VERSION_MISMATCH_MESSAGE);
  }
  const requiredExtensionVersion = String(published.appPwaExtensionVersion || '').trim();
  if (!/^\d+\.\d+$/.test(requiredExtensionVersion)) {
    await clearRememberedAuth().catch(() => {});
    throw new Error('PWA_EXTENSION_VERSION_UNAVAILABLE');
  }
  const bridge = await linkBridgeStatus();
  if (!bridge.runtimeAvailable) {
    await clearRememberedAuth().catch(() => {});
    throw new Error(APPLE_MOBILE_DEVICE ? 'PWA_IOS_APP_REQUIRED' : 'PWA_EXTENSION_REQUIRED');
  }
  if (bridge.extensionVersion !== requiredExtensionVersion) {
    await clearRememberedAuth().catch(() => {});
    throw new Error('PWA_EXTENSION_UPDATE_REQUIRED');
  }
}

function setAccountMenuOpen(open, restoreFocus = false) {
  elements.accountMenuPanel.hidden = !open;
  elements.accountMenuToggle.setAttribute('aria-expanded', String(open));
  if (open) positionAccountMenuPanel();
  if (restoreFocus) elements.accountMenuToggle.focus();
}

function positionAccountMenuPanel() {
  const trigger = elements.accountMenuToggle.getBoundingClientRect();
  const menu = elements.accountMenuPanel.getBoundingClientRect();
  const gutter = 8;
  const left = Math.max(gutter, Math.min(trigger.left, window.innerWidth - menu.width - gutter));
  let top = trigger.top - menu.height - gutter;
  if (top < gutter) top = trigger.bottom + gutter;
  top = Math.max(gutter, Math.min(top, window.innerHeight - menu.height - gutter));
  elements.accountMenuPanel.style.left = `${left}px`;
  elements.accountMenuPanel.style.top = `${top}px`;
  elements.accountMenuPanel.style.right = 'auto';
}

function readableError(error) {
  const code = String(error?.message || error);
  if (code === 'EXTENSION_CONTEXT_INVALID') return 'A extensao foi recarregada, mas esta aba ainda usa a ponte antiga. Feche todas as janelas do PWA e abra o EVOTV novamente.';
  if (code === 'PWA_EXTENSION_REQUIRED') return 'A extensão EVOTV Link Bridge é obrigatória para acessar este PWA. Instale ou recarregue a extensão e tente novamente.';
  if (code === 'PWA_IOS_APP_REQUIRED') return 'No iPhone, a reprodução protegida exige o aplicativo EVOTV instalado pelo AltStore.';
  if (code === 'PWA_EXTENSION_UPDATE_REQUIRED') return 'A extensão EVOTV Link Bridge instalada não corresponde à versão exigida. Atualize a extensão e tente novamente.';
  if (code === 'PWA_EXTENSION_VERSION_UNAVAILABLE') return 'A versão obrigatória da extensão não foi configurada corretamente no Firebase.';
  if (code === 'PLAYER_ASSET_UNAVAILABLE') return 'A pasta local da extensão EVOTV foi movida ou não está mais acessível. Remova a extensão antiga, carregue novamente a pasta extension no disco E e reabra o PWA.';
  if (code === 'PROVIDER_CREDENTIALS_REQUIRED') return 'A ponte automática ainda não foi ativada. Entre novamente e selecione um perfil no PWA.';
  if (code === 'PROVIDER_CREDENTIALS_EXPIRED') return 'A autorização automática da ponte expirou. Selecione o perfil novamente.';
  if (['PLAYBACK_GRANT_INVALID', 'PLAYBACK_KEY_INVALID', 'PLAYBACK_KEY_MISSING', 'PLAYBACK_GRANT_MISSING'].includes(code)) return 'A extensão não conseguiu validar a autorização automática. Recarregue a extensão e selecione o perfil novamente.';
  if (code === 'LINK_BRIDGE_TIMEOUT') return 'A extensao EVOTV Link Bridge nao respondeu. Recarregue a extensao e atualize esta pagina.';
  if (code.startsWith('LOCATION_UNAVAILABLE_HTTP_')) return 'A extensao acessou o provedor, mas nao recebeu um endereco para esta midia.';
  if (code.startsWith('LINK_BRIDGE_') || code === 'MEDIA_RELAY_FAILED') return 'A ponte obteve o link, mas o relay HTTPS nao conseguiu preparar a reproducao.';
  if (['LIVE_STREAM_NOT_CONFIGURED', 'LIVE_PROVIDER_NOT_CONFIGURED', 'LIVE_LINK_MAP_UNAVAILABLE', 'LIVE_CHANNEL_LINK_MISSING'].includes(code)) return 'Canal em Manuten\u00e7\u00e3o - Tente acessar outro canal correspondente fora de Manuten\u00e7\u00e3o.';
  if (code === 'LIVE_TOKEN_UNAVAILABLE') {
    const status = Number(error?.providerStatus || 0);
    return status
      ? `O servidor de canais n\u00e3o forneceu o token atual (HTTP ${status}). Tente novamente em alguns segundos.`
      : 'O servidor de canais n\u00e3o respondeu ao backend durante a obten\u00e7\u00e3o do token.';
  }
  if (code === 'MOVIE_TOKEN_UNAVAILABLE') {
    const status = Number(error?.providerStatus || 0);
    return status
      ? `O servidor de filmes não forneceu o token atual (HTTP ${status}). Tente novamente em alguns segundos.`
      : 'O servidor de filmes não respondeu ao backend durante a obtenção do token.';
  }
  if (code === 'MOVIE_ROUTE_CHANGED') return 'A rota deste filme mudou e precisa ser atualizada no catálogo.';
  if (code === 'SERVICE_NOT_CONFIGURED') return 'O backend do app ainda não concluiu a configuração de mídia.';
  return String(error?.message || error || 'Não foi possível concluir a operação.').replace(/\bIPTV\b/gi, 'TV');
}

let ratingRequestSequence = 0;
let seriesEvotvMetricsRequest = 0;

function ratingView(kind) {
  return kind === 'series'
    ? { button: elements.rateSeries, panel: elements.seriesRatingPanel, options: elements.seriesRatingOptions, status: elements.seriesRatingStatus }
    : { button: elements.rateMedia, panel: elements.mediaRatingPanel, options: elements.mediaRatingOptions, status: elements.mediaRatingStatus };
}

function ratingMedia(kind) {
  const item = kind === 'series' ? state.activeSeries : state.selected;
  const id = String(kind === 'series'
    ? (item?.series_id ?? '')
    : (item?.stream_id ?? item?.vod_id ?? item?.id ?? ''));
  const extraSeries = kind === 'series' && item?.evo_extra_series === true && item.sourceProvider === 'pixeldrain';
  if (!item || !['movie', 'series'].includes(kind)
    || !(extraSeries ? /^tmdb-\d{1,20}$/.test(id) : /^\d{1,20}$/.test(id))) return null;
  return {
    kind,
    id,
    title: String(item.name || item.title || (kind === 'series' ? 'Série' : 'Filme')).slice(0, 160),
    poster: firstHomeImage(item.cover, item.stream_icon, item.poster).slice(0, 512),
  };
}

function resetRatingUi(kind, showButton = false) {
  const view = ratingView(kind);
  view.panel.dataset.requestId = '';
  view.panel.hidden = true;
  view.options.replaceChildren();
  view.status.textContent = '';
  view.button.disabled = false;
  view.button.hidden = !showButton;
  view.button.setAttribute('aria-expanded', 'false');
}

function ratingTrophyIcon(selected = false) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('rating-trophy-icon');
  const paths = [
    ['M7 3h10v4a5 5 0 0 1-10 0V3Z', selected ? '#f5bd45' : 'none'],
    ['M7 5H4v2a4 4 0 0 0 4 4M17 5h3v2a4 4 0 0 1-4 4', 'none'],
    ['M12 12v6M8 21h8M9 18h6', 'none'],
  ];
  for (const [data, fill] of paths) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', data); path.setAttribute('fill', fill);
    path.setAttribute('stroke', selected ? '#f5bd45' : '#7f8793');
    path.setAttribute('stroke-width', '1.7'); path.setAttribute('stroke-linecap', 'round'); path.setAttribute('stroke-linejoin', 'round');
    svg.append(path);
  }
  return svg;
}

function sourceRatingValue(item = {}) {
  for (const source of [item, item.info, item.series_data, item.movie_data]) {
    if (!source || typeof source !== 'object') continue;
    for (const value of [source.tmdbRating, source.sourceRating, source.vote_average, source.rating,
      Number(source.rating_5based) * 2]) {
      const rating = Number(typeof value === 'string' ? value.replace(',', '.') : value);
      if (Number.isFinite(rating) && rating > 0 && rating <= 10) return rating;
    }
  }
  return 0;
}

function metricChip(label, className = '') {
  const chip = document.createElement('span');
  if (className) chip.className = className;
  chip.textContent = label;
  return chip;
}

function certificationBadge(value) {
  const certification = String(value || '').trim().toUpperCase();
  const badge = metricChip(certification, 'metric-certification');
  badge.dataset.certification = certification;
  badge.setAttribute('role', 'img');
  badge.setAttribute('aria-label', `Classificação indicativa ${certification}`);
  badge.title = `Classificação indicativa ${certification}`;
  return badge;
}

function createMediaMetrics(item = {}, data = {}) {
  const metrics = [];
  const certification = String(item.tmdbCertification || item.certification || '').trim();
  if (certification) metrics.push(certificationBadge(certification));
  const sourceRating = sourceRatingValue(item);
  if (sourceRating) metrics.push(metricChip(`Nota Pública ★ ${sourceRating.toLocaleString('pt-BR', {
    minimumFractionDigits: 1, maximumFractionDigits: 1,
  })}/10`, 'metric-tmdb'));
  const votes = Math.max(0, Number(data.ratingVotes ?? item.ratingVotes) || 0);
  const stars = Math.max(0, Number(data.ratingStars ?? item.ratingStars) || 0);
  const average = votes ? stars / votes : 0;
  const filled = votes ? Math.max(1, Math.min(5,
    Number(data.ratingTrophies ?? item.ratingTrophies) || Math.ceil(average))) : 0;
  const plays = Math.max(0, Math.floor(Number(data.plays ?? item.plays) || 0));
  const ratingTooltip = `Quantidade de avaliações EVOTV: ${votes.toLocaleString('pt-BR')} · Quantidade de reproduções: ${plays.toLocaleString('pt-BR')}`;
  const evotv = metricChip('Avaliação EVOTV', 'metric-evotv');
  evotv.title = ratingTooltip;
  evotv.setAttribute('aria-label', `Avaliação EVOTV. ${ratingTooltip}`);
  const trophies = document.createElement('span'); trophies.className = 'metric-trophies';
  trophies.title = ratingTooltip;
  trophies.setAttribute('aria-label', ratingTooltip);
  for (let index = 1; index <= 5; index += 1) trophies.append(ratingTrophyIcon(index <= filled));
  evotv.append(trophies);
  metrics.push(evotv);
  if ((item.kind === 'series' || item.series_id != null)
    && (Number(item.mappedEpisodeCount) > 0 || item.episodeCountLoaded)) {
    const episodes = Math.max(0, Math.floor(Number(item.mappedEpisodeCount) || 0));
    metrics.push(metricChip(`${episodes.toLocaleString('pt-BR')} ${episodes === 1 ? 'Episódio' : 'Episódios'}`, 'metric-episodes'));
  }
  return metrics;
}

function tmdbCatalogId(item = {}) {
  const raw = String(item.homeId || item.series_id || item.stream_id || item.vod_id || item.id || '').trim();
  return /^\d{1,20}$/.test(raw) || /^(?:tmdb-[1-9]\d{0,9}|tmdb-movie-[1-9]\d{0,9})$/.test(raw) ? raw : '';
}

function tmdbSourceId(item = {}) {
  const raw = String(item.tmdb_id || item.tmdbId || item.info?.tmdb_id || item.series_data?.tmdb_id || '').trim();
  return /^[1-9]\d{0,9}$/.test(raw) ? raw : '';
}

function tmdbSafeImage(value, size = 'w500') {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const url = raw.startsWith('/') ? new URL(`https://image.tmdb.org/t/p/${size}${raw}`) : new URL(raw);
    return url.protocol === 'https:' && url.hostname === 'image.tmdb.org' ? url.href : '';
  } catch { return ''; }
}

function tmdbHeading(title) {
  const heading = document.createElement('h3'); heading.textContent = title; return heading;
}

function tmdbListSection(title, values) {
  const items = (Array.isArray(values) ? values : []).filter(Boolean);
  if (!items.length) return null;
  const section = document.createElement('section'); section.className = 'tmdb-details-section';
  section.append(tmdbHeading(title));
  const list = document.createElement('div'); list.className = 'tmdb-details-chip-list';
  for (const value of items) {
    const chip = document.createElement('span'); chip.textContent = typeof value === 'string' ? value : String(value.name || '').trim();
    if (chip.textContent) list.append(chip);
  }
  section.append(list); return section;
}

function tmdbPersonSection(title, people) {
  const list = (Array.isArray(people) ? people : []).filter(person => String(person?.name || '').trim());
  if (!list.length) return null;
  const section = document.createElement('section'); section.className = 'tmdb-details-section';
  section.append(tmdbHeading(title));
  const cards = document.createElement('div'); cards.className = 'tmdb-person-grid';
  for (const person of list) {
    const card = document.createElement('article'); card.className = 'tmdb-person-card';
    const image = document.createElement('img'); image.loading = 'lazy'; image.alt = '';
    image.src = tmdbSafeImage(person.profileUrl, 'w185') || './assets/media-placeholder.svg';
    image.addEventListener('error', () => { image.src = './assets/media-placeholder.svg'; }, { once: true });
    const name = document.createElement('strong'); name.textContent = person.name;
    const role = document.createElement('span'); role.textContent = String(person.character || person.job || person.department || '').trim();
    card.append(image, name); if (role.textContent) card.append(role); cards.append(card);
  }
  section.append(cards); return section;
}

function tmdbRecommendationSection(items) {
  const list = (Array.isArray(items) ? items : []).filter(item => String(item?.title || '').trim());
  if (!list.length) return null;
  const section = document.createElement('section'); section.className = 'tmdb-details-section';
  section.append(tmdbHeading('Indicações do TMDB'));
  const cards = document.createElement('div'); cards.className = 'tmdb-recommendation-grid';
  for (const item of list) {
    const card = document.createElement('article'); card.className = 'tmdb-recommendation-card';
    const image = document.createElement('img'); image.loading = 'lazy'; image.alt = '';
    image.src = tmdbSafeImage(item.posterUrl, 'w342') || './assets/media-placeholder.svg';
    image.addEventListener('error', () => { image.src = './assets/media-placeholder.svg'; }, { once: true });
    const title = document.createElement('strong'); title.textContent = item.title;
    const meta = document.createElement('span');
    meta.textContent = [item.year, item.voteAverage ? `TMDB ${Number(item.voteAverage).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}/10` : ''].filter(Boolean).join(' · ');
    card.append(image, title); if (meta.textContent) card.append(meta); cards.append(card);
  }
  section.append(cards); return section;
}

function renderTmdbDetails(item, data) {
  tmdbDetailsUi.title.textContent = String(data.title || item.name || item.title || 'Detalhes');
  tmdbDetailsUi.tagline.textContent = String(data.tagline || '');
  const backdropUrl = tmdbSafeImage(data.backdropUrl, 'original');
  if (backdropUrl) tmdbDetailsUi.backdrop.src = backdropUrl;
  else tmdbDetailsUi.backdrop.removeAttribute('src');
  tmdbDetailsUi.backdrop.hidden = !backdropUrl;
  tmdbDetailsUi.poster.src = tmdbSafeImage(data.posterUrl, 'w500') || './assets/media-placeholder.svg';
  tmdbDetailsUi.poster.addEventListener('error', () => { tmdbDetailsUi.poster.src = './assets/media-placeholder.svg'; }, { once: true });
  tmdbDetailsUi.certification.replaceChildren();
  const certification = String(data.certification || '').trim();
  tmdbDetailsUi.certification.hidden = !certification;
  if (certification) tmdbDetailsUi.certification.append(certificationBadge(certification));
  tmdbDetailsUi.status.textContent = '';
  tmdbDetailsUi.overview.replaceChildren();
  if (String(data.overview || '').trim()) {
    tmdbDetailsUi.overview.append(tmdbHeading('Sinopse'));
    const text = document.createElement('p'); text.textContent = data.overview; tmdbDetailsUi.overview.append(text);
  }
  const facts = [data.releaseDate ? `Estreia ${data.releaseDate}` : '', data.runtimeMinutes ? `${data.runtimeMinutes} min` : '',
    ...(Array.isArray(data.genres) ? data.genres : []), data.status,
    data.voteAverage ? `TMDB ${Number(data.voteAverage).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}/10` : '',
    data.numberOfSeasons ? `${data.numberOfSeasons} temporadas` : '', data.numberOfEpisodes ? `Total de episódios: ${data.numberOfEpisodes}` : ''].filter(Boolean);
  tmdbDetailsUi.facts.replaceChildren();
  for (const fact of facts) { const chip = document.createElement('span'); chip.textContent = fact; tmdbDetailsUi.facts.append(chip); }
  const sections = [];
  if (Array.isArray(data.directors) && data.directors.length) {
    const director = document.createElement('section'); director.className = 'tmdb-details-section'; director.append(tmdbHeading(data.directors.length === 1 ? 'Direção' : 'Diretores'));
    const text = document.createElement('p'); text.textContent = data.directors.map(person => person.name).filter(Boolean).join(', '); director.append(text); sections.push(director);
  }
  sections.push(tmdbPersonSection('Elenco', (data.cast || []).slice(0, 36)));
  sections.push(tmdbPersonSection('Equipe e criação', (data.crew || []).slice(0, 30)));
  const production = [data.budget ? `Orçamento: ${data.budget}` : '', data.revenue ? `Bilheteria: ${data.revenue}` : '',
    ...(data.productionCompanies || []).map(company => company.name), ...(data.productionCountries || []).map(country => country.name),
    ...(data.networks || []).map(network => network.name), ...(data.createdBy || []).map(person => `Criada por ${person.name}`),
    data.homepage ? 'Site oficial' : ''].filter(Boolean);
  sections.push(tmdbListSection('Produção e outros dados', production));
  sections.push(tmdbRecommendationSection(data.recommendations));
  tmdbDetailsUi.sections.replaceChildren(...sections.filter(Boolean));
}

async function fetchTmdbDetailsFor(item) {
  const kind = item?.kind === 'series' ? 'series' : item?.kind === 'movie' ? 'movie' : '';
  const id = tmdbCatalogId(item);
  if (!kind || !id || !state.session) throw new Error('Os detalhes não estão disponíveis para este conteúdo.');
  const key = `${kind}:${id}`;
  if (tmdbDetailsCache.has(key)) return tmdbDetailsCache.get(key);
  if (tmdbDetailsPending.has(key)) return tmdbDetailsPending.get(key);
  const request = api.homeTmdbDetails(state.auth, state.session, kind, id, tmdbSourceId(item))
    .then(details => {
      tmdbDetailsCache.set(key, details);
      while (tmdbDetailsCache.size > 120) tmdbDetailsCache.delete(tmdbDetailsCache.keys().next().value);
      return details;
    })
    .finally(() => tmdbDetailsPending.delete(key));
  tmdbDetailsPending.set(key, request);
  return request;
}

async function hydrateTmdbCertification(item) {
  try {
    const details = await fetchTmdbDetailsFor(item);
    if (!details.certification) return;
    item.tmdbCertification = details.certification;
    if (state.activeSection === 'home' && state.homeSelection
      && tmdbCatalogId(item) === tmdbCatalogId(state.homeSelection)) {
      state.homeSelection.tmdbCertification = details.certification;
      renderHomeSelection();
    }
    if (item.kind === 'movie' && state.selected && tmdbCatalogId(item) === tmdbCatalogId(state.selected) && elements.modal.open) {
      state.selected.tmdbCertification = item.tmdbCertification; renderMovieMetrics(state.selected);
    }
    if (item.kind === 'series' && state.activeSeries && tmdbCatalogId(item) === tmdbCatalogId(state.activeSeries) && elements.seriesDialog.open) {
      state.activeSeries.tmdbCertification = item.tmdbCertification; renderSeriesMetrics(state.activeSeries);
    }
  } catch { /* A sinopse continua disponÃ­vel quando o TMDB nÃ£o responde. */ }
}

async function openTmdbDetails(item) {
  if (!item) return;
  const request = ++tmdbDetailsRequest;
  tmdbDetailsUi.title.textContent = String(item.name || item.title || 'Detalhes');
  tmdbDetailsUi.tagline.textContent = '';
  tmdbDetailsUi.status.textContent = 'Carregando detalhes…';
  tmdbDetailsUi.overview.replaceChildren(); tmdbDetailsUi.facts.replaceChildren(); tmdbDetailsUi.sections.replaceChildren();
  if (!tmdbDetailsDialog.open) tmdbDetailsDialog.showModal();
  try {
    const details = await fetchTmdbDetailsFor(item);
    if (request !== tmdbDetailsRequest || !tmdbDetailsDialog.open) return;
    item.tmdbCertification = String(details.certification || '');
    renderTmdbDetails(item, details);
    if (item.kind === 'movie' && state.selected && tmdbCatalogId(item) === tmdbCatalogId(state.selected)) {
      state.selected.tmdbCertification = item.tmdbCertification; renderMovieMetrics(state.selected);
    }
    if (item.kind === 'series' && state.activeSeries && tmdbCatalogId(item) === tmdbCatalogId(state.activeSeries)) {
      state.activeSeries.tmdbCertification = item.tmdbCertification; renderSeriesMetrics(state.activeSeries);
    }
  } catch (error) {
    if (request === tmdbDetailsRequest && tmdbDetailsDialog.open) tmdbDetailsUi.status.textContent = error.message || 'Não foi possível carregar os detalhes.';
  }
}

function renderSeriesMetrics(series = state.activeSeries) {
  elements.seriesMetrics.replaceChildren(...createMediaMetrics(series, series?.evoRatingData));
  elements.seriesMetrics.hidden = !series;
}

function renderSeriesEvotvMetrics(data = {}) {
  if (!state.activeSeries) return;
  state.activeSeries.evoRatingData = data;
  renderSeriesMetrics(state.activeSeries);
}

function renderMovieMetrics(item = state.selected) {
  const isMovie = item?.kind === 'movie';
  elements.mediaMetrics.replaceChildren(...(isMovie ? createMediaMetrics(item, item.evoRatingData) : []));
  elements.mediaMetrics.hidden = !isMovie;
}

async function refreshMovieMetrics(item) {
  const media = ratingMedia('movie');
  if (!media || !state.session) return;
  try {
    const data = await loadHomeRating(media);
    if (elements.modal.open && state.selected === item) {
      item.evoRatingData = data;
      renderMovieMetrics(item);
    }
  } catch { /* Os detalhes do filme continuam disponíveis. */ }
}

async function refreshSeriesEvotvMetrics(series) {
  const media = ratingMedia('series');
  if (!media || !state.session) return;
  const request = ++seriesEvotvMetricsRequest;
  try {
    const data = await loadHomeRating(media);
    if (request === seriesEvotvMetricsRequest && state.activeSeries === series && elements.seriesDialog.open) renderSeriesEvotvMetrics(data);
  } catch { /* A avaliação externa e os detalhes da série continuam disponíveis. */ }
}

function renderRatingOptions(kind, selectedRating) {
  const view = ratingView(kind);
  view.options.replaceChildren(...Array.from({ length: 5 }, (_unused, index) => {
    const rating = index + 1;
    const button = document.createElement('button');
    button.type = 'button'; button.className = `rating-choice${rating <= selectedRating ? ' selected' : ''}`;
    button.dataset.rating = String(rating); button.title = `Avaliar na EVOTV com ${rating} ${rating === 1 ? 'taça' : 'taças'}`;
    button.setAttribute('aria-label', button.title); button.setAttribute('aria-pressed', String(rating === selectedRating));
    button.append(ratingTrophyIcon(rating <= selectedRating));
    button.addEventListener('click', () => { void saveRating(kind, rating); });
    return button;
  }));
}

function formatRatingSummary(votes, average) {
  const count = Math.max(0, Number(votes) || 0);
  if (!count) return 'Esta mídia ainda não recebeu avaliações na EVOTV.';
  return `Avaliação EVOTV: média de ${(Number(average) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} taças.`;
}

async function loadHomeRatingFromData(media) {
  const data = await api.homeData(state.auth, state.session);
  const keys = media.kind === 'series' ? ['series', 'topRatedSeries'] : ['movies', 'topRatedMovies'];
  const entries = keys.flatMap(key => Array.isArray(data?.[key]) ? data[key] : []);
  const item = entries.find(entry => String(entry.id) === media.id);
  const ratingVotes = Number(item?.ratingVotes) || 0;
  const ratingStars = Number(item?.ratingStars) || 0;
  return { myRating: Number(item?.myRating) || 0, ratingVotes, ratingStars,
    ratingTrophies: Number(item?.ratingTrophies) || 0, plays: item ? Number(item.plays) || 0 : undefined,
    ratingAverage: ratingVotes ? ratingStars / ratingVotes : 0 };
}

async function loadHomeRating(media) {
  try {
    return await api.homeRating(state.auth, state.session, media.kind, media.id);
  } catch (error) {
    const missingRoute = Number(error?.status) === 404 || error?.code === 'ROUTE_NOT_FOUND'
      || /rota não encontrada/i.test(String(error?.message || ''));
    if (!missingRoute) throw error;
    return loadHomeRatingFromData(media);
  }
}

async function toggleRating(kind) {
  const view = ratingView(kind);
  const media = ratingMedia(kind);
  if (!media || !state.session) return;
  if (!view.panel.hidden) {
    view.panel.dataset.requestId = '';
    view.panel.hidden = true; view.button.setAttribute('aria-expanded', 'false');
    return;
  }
  const requestId = String(++ratingRequestSequence);
  view.panel.dataset.requestId = requestId; view.panel.hidden = false;
  view.button.disabled = true; view.button.setAttribute('aria-expanded', 'true');
  view.options.replaceChildren(); view.status.textContent = 'Carregando avaliações na EVOTV...';
  try {
    const result = await loadHomeRating(media);
    if (view.panel.dataset.requestId !== requestId || ratingMedia(kind)?.id !== media.id) return;
    const selected = Number(result?.myRating) || 0;
    const votes = Number(result?.ratingVotes) || 0;
    const average = Number(result?.ratingAverage) || 0;
    renderRatingOptions(kind, selected);
    if (kind === 'series') { seriesEvotvMetricsRequest += 1; renderSeriesEvotvMetrics(result); }
    else if (state.selected?.kind === 'movie') { state.selected.evoRatingData = result; renderMovieMetrics(state.selected); }
    view.status.textContent = `${formatRatingSummary(votes, average)}${selected ? ` Sua avaliação EVOTV: ${selected} ${selected === 1 ? 'taça' : 'taças'}.` : ''}`;
    view.options.querySelector('button')?.focus({ preventScroll: true });
  } catch (error) {
    if (view.panel.dataset.requestId === requestId) view.status.textContent = readableError(error);
  } finally {
    if (view.panel.dataset.requestId === requestId) view.button.disabled = false;
  }
}

function updateHomeRating(media, entry) {
  if (!state.homeData || !media) return;
  for (const row of homeRows()) for (const item of row.items) {
    if (item.kind !== media.kind || String(item.homeId || item.id) !== String(media.id)) continue;
    for (const field of ['ratingVotes', 'ratingStars', 'ratingTrophies', 'ratingScore']) {
      if (entry[field] != null) item[field] = Number(entry[field]) || 0;
    }
  }
  if (state.activeSection === 'home') renderHomeSelection();
}

async function saveRating(kind, rating) {
  const view = ratingView(kind);
  const media = ratingMedia(kind);
  if (!media || view.panel.hidden || !state.session) return;
  const requestId = String(++ratingRequestSequence);
  view.panel.dataset.requestId = requestId;
  view.options.querySelectorAll('button').forEach(button => { button.disabled = true; });
  view.button.disabled = true; view.status.textContent = 'Salvando sua avaliação na EVOTV...';
  try {
    const result = await api.voteHome(state.auth, state.session, media.kind, media.id, rating, media);
    if (view.panel.dataset.requestId !== requestId || ratingMedia(kind)?.id !== media.id) return;
    const entry = result?.entry || {};
    const selected = Number(result?.myRating) || rating;
    const votes = Number(entry.ratingVotes) || 0;
    const average = Number(entry.ratingAverage) || (votes ? (Number(entry.ratingStars) || 0) / votes : 0);
    renderRatingOptions(kind, selected);
    if (kind === 'series') { seriesEvotvMetricsRequest += 1; renderSeriesEvotvMetrics(entry); }
    else if (state.selected?.kind === 'movie') { state.selected.evoRatingData = entry; renderMovieMetrics(state.selected); }
    view.status.textContent = `${formatRatingSummary(votes, average)} Sua avaliação EVOTV: ${selected} ${selected === 1 ? 'taça' : 'taças'}.`;
    updateHomeRating(media, entry);
  } catch (error) {
    if (view.panel.dataset.requestId === requestId) view.status.textContent = readableError(error);
  } finally {
    if (view.panel.dataset.requestId === requestId) {
      view.button.disabled = false;
      view.options.querySelectorAll('button').forEach(button => { button.disabled = false; });
    }
  }
}

function setBusy(value) {
  state.busy = value;
  elements.loginButton.disabled = value;
  elements.profileGrid.querySelectorAll('button').forEach(button => { button.disabled = value; });
}

function showProfileLoading() { elements.profileLoadingOverlay.hidden = false; }
function hideProfileLoading() { elements.profileLoadingOverlay.hidden = true; }

async function waitForProfileLoadingPaint() {
  await new Promise(resolve => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)));
}

function notice(message) {
  window.clearTimeout(state.noticeTimer);
  elements.notice.textContent = message;
  elements.notice.hidden = false;
  state.noticeTimer = window.setTimeout(() => { elements.notice.hidden = true; }, 7000);
}

async function persistAuthOnDevice() {
  if (!state.rememberDevice || !state.auth) return;
  try { await saveRememberedAuth(state.auth); }
  catch { notice('Este navegador não disponibilizou o cofre protegido. O acesso será pedido novamente ao reabrir.'); }
}

async function forgetDevice(login = state.auth?.login || elements.username.value) {
  await clearRememberedAuth().catch(() => {});
  await clearRememberedCredentials().catch(() => {});
  await clearProfilePins(login).catch(() => {});
  try { localStorage.removeItem(SAVED_LOGIN_KEY); } catch { /* opcional */ }
}

const profileName = (profile) => state.account?.profileNames?.[profile - 1]?.trim() || `Perfil ${profile}`;
const validParentalPin = (value) => /^\d{4,8}$/.test(value);
const isAdultCategory = (category) => /(^|\s)(adultos?|hentai|18)(\s|$)/.test(normalized(category?.category_name));
const isShowChannel = (item) => /^\s*\[\s*show\s*\]/i.test(String(item.name || ''));
const isReleaseCategory = (category) => normalized(category?.category_name).replace(/[^a-z0-9]+/g, ' ').trim() === 'filmes lancamentos 2026';

function accountFingerprint(value) {
  let hash = 2166136261;
  for (const character of String(value || '').trim().toLowerCase()) {
    hash ^= character.codePointAt(0); hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

async function loadPublicContacts() {
  if (publicContactsCache) return publicContactsCache;
  if (publicContactsRequest) return publicContactsRequest;
  publicContactsRequest = (async () => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 12_000);
    try {
      const url = `https://firestore.googleapis.com/v1/projects/multimideas-evotv/databases/(default)/documents/public/contatos?key=${FIREBASE_API_KEY}`;
      const response = await fetch(url, { headers: { accept: 'application/json' }, signal: controller.signal });
      if (!response.ok) throw new Error('CONTACTS_UNAVAILABLE');
      const document = await response.json();
      const fields = document?.fields || {};
      publicContactsCache = {
        commercial: typeof fields.whatsapp_comercial?.stringValue === 'string' ? fields.whatsapp_comercial.stringValue.trim() : '',
        support: typeof fields.whatsapp_suporte?.stringValue === 'string' ? fields.whatsapp_suporte.stringValue.trim() : '',
      };
      return publicContactsCache;
    } finally {
      window.clearTimeout(timeout);
      publicContactsRequest = null;
    }
  })();
  return publicContactsRequest;
}

function whatsappUrl(rawNumber) {
  const value = String(rawNumber || '').trim();
  let digits = value.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) digits = digits.slice(2);
  else if (!value.startsWith('+') && digits.length <= 11) digits = `55${digits}`;
  return `https://wa.me/${digits}`;
}

function formatBrazilianPhone(rawNumber) {
  let digits = String(rawNumber || '').replace(/\D/g, '');
  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) digits = digits.slice(2);
  if (digits.length === 11) return `(${digits.slice(0, 2)})${digits.slice(2, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `(${digits.slice(0, 2)})${digits.slice(2, 6)}-${digits.slice(6)}`;
  return String(rawNumber || '').trim();
}

function setContactLink(link, numberElement, rawNumber) {
  const number = String(rawNumber || '').trim();
  const url = whatsappUrl(number);
  link.hidden = !number || !url;
  if (link.hidden) return;
  link.href = url;
  numberElement.textContent = formatBrazilianPhone(number);
}

async function openContactsDialog() {
  if (!elements.contactsDialog.open) elements.contactsDialog.showModal();
  elements.contactsStatus.textContent = 'Carregando contatos…';
  elements.contactsStatus.hidden = false;
  elements.contactLinks.hidden = true;
  try {
    const contacts = await loadPublicContacts();
    setContactLink(elements.commercialContact, elements.commercialNumber, contacts.commercial);
    setContactLink(elements.supportContact, elements.supportNumber, contacts.support);
    const hasContacts = Boolean(contacts.commercial || contacts.support);
    elements.contactLinks.hidden = !hasContacts;
    elements.contactsStatus.textContent = hasContacts ? '' : 'Os contatos ainda não estão disponíveis.';
    elements.contactsStatus.hidden = hasContacts;
  } catch {
    elements.contactsStatus.textContent = 'Não foi possível carregar os contatos agora.';
    elements.contactsStatus.hidden = false;
  }
}

function profileAvatarStorageKey(profile = state.session?.profile) {
  const account = state.auth?.login;
  const profileNumber = Number(profile);
  if (!account || !Number.isInteger(profileNumber) || profileNumber < 1 || profileNumber > 20) return '';
  return `evotv:profile-avatar:v1:${accountFingerprint(account)}:${profileNumber}`;
}

function safeProfileAvatar(value) {
  const candidate = String(value || '');
  try {
    const url = new URL(candidate);
    if (url.protocol === 'https:' && url.hostname === 'i.ibb.co') return url.href;
  } catch { /* permite verificar o formato local abaixo */ }
  return candidate.length <= 700_000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(candidate)
    ? candidate : '';
}

function profileAvatarDisplayUrl(value) {
  const avatar = safeProfileAvatar(value);
  return avatar.startsWith('https://i.ibb.co/')
    ? `https://wsrv.nl/?url=${encodeURIComponent(avatar)}&output=jpg`
    : avatar;
}

function profileAvatarFor(profile) {
  const profileNumber = Number(profile);
  if (!Number.isInteger(profileNumber) || profileNumber < 1) return '';
  if (Number(state.session?.profile) === profileNumber) {
    const activeAvatar = safeProfileAvatar(state.session?.avatarUrl);
    if (activeAvatar) return activeAvatar;
  }
  const accountAvatar = safeProfileAvatar(state.account?.profileAvatars?.[profileNumber - 1]);
  if (accountAvatar) return accountAvatar;
  return localProfileAvatar(profileNumber);
}

function localProfileAvatar(profile) {
  const profileNumber = Number(profile);
  if (!Number.isInteger(profileNumber) || profileNumber < 1) return '';
  const key = profileAvatarStorageKey(profileNumber);
  try { return safeProfileAvatar(key ? localStorage.getItem(key) : ''); } catch { return ''; }
}

function saveLocalProfileAvatar(profile, dataUrl) {
  const key = profileAvatarStorageKey(profile);
  const avatar = safeProfileAvatar(dataUrl);
  if (!key || !avatar.startsWith('data:image/jpeg;base64,')) return;
  try { localStorage.setItem(key, avatar); } catch { /* armazenamento local opcional */ }
}

function renderProfileAvatar(dataUrl = '') {
  for (const [photo, fallback] of [
    [elements.accountAvatarPhoto, elements.accountAvatarFallback],
    [elements.accountMenuPhoto, elements.accountMenuPhotoFallback],
  ]) {
    const hasPhoto = Boolean(dataUrl);
    const wrapper = photo.parentElement;
    wrapper.classList.toggle('has-photo', hasPhoto);
    photo.alt = hasPhoto ? 'Foto de ' + profileName(state.session?.profile) : '';
    if (dataUrl) photo.src = profileAvatarDisplayUrl(dataUrl);
    else photo.removeAttribute('src');
    photo.hidden = !hasPhoto;
    fallback.hidden = hasPhoto;
    photo.onerror = () => {
      const directAvatar = safeProfileAvatar(dataUrl);
      if (directAvatar.startsWith('https://i.ibb.co/') && photo.src !== directAvatar) {
        photo.src = directAvatar;
        return;
      }
      const localAvatar = localProfileAvatar(state.session?.profile);
      if (localAvatar && photo.src !== localAvatar) {
        photo.src = localAvatar;
        return;
      }
      photo.hidden = true;
      fallback.hidden = false;
      wrapper.classList.remove('has-photo');
    };
  }
}

async function makeProfileAvatarDataUrl(file) {
  if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) {
    throw new Error('Escolha uma imagem JPG, PNG ou WEBP de até 8 MB.');
  }
  const bitmap = await createImageBitmap(file);
  try {
    const size = 256;
    const scale = Math.max(size / bitmap.width, size / bitmap.height);
    const width = bitmap.width * scale;
    const height = bitmap.height * scale;
    const canvas = document.createElement('canvas');
    canvas.width = size; canvas.height = size;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Não foi possível preparar a foto.');
    context.drawImage(bitmap, (size - width) / 2, (size - height) / 2, width, height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .84));
    if (!blob) throw new Error('Não foi possível preparar a foto.');
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Não foi possível ler a foto.'));
      reader.readAsDataURL(blob);
    });
  } finally { bitmap.close(); }
}

function favoriteStorageKey() {
  const profile = Number(state.session?.profile || 0);
  return state.auth?.login && profile ? `evo:content-favorites:v1:${accountFingerprint(state.auth.login)}:profile:${profile}` : '';
}

const LOCAL_CONTENT_FAVORITE = /^(?:\d{1,20}|(?:adult-)?(?:movie|series):[a-z0-9._-]{1,128}|(?:adult-)?episode:[a-z0-9._-]{1,160}|movie-extra:[a-z0-9._-]{1,128})$/i;
let favoriteSyncQueue = Promise.resolve();

function favoriteDirtyKey() {
  const profile = Number(state.session?.profile || 0);
  return state.auth?.login && profile ? `evo:profile-favorites-dirty:v1:${accountFingerprint(state.auth.login)}:profile:${profile}` : '';
}

function favoriteMigrationKey() {
  return favoriteDirtyKey().replace('favorites-dirty', 'favorites-migrated');
}

function favoriteMigrated() {
  try { return JSON.parse(localStorage.getItem(favoriteMigrationKey())) || {}; } catch { return {}; }
}

function setFavoriteMigrated(group) {
  const key = favoriteMigrationKey();
  if (!key) return;
  const value = favoriteMigrated();
  value[group] = true;
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* opcional */ }
}

function favoriteDirty() {
  try { return JSON.parse(localStorage.getItem(favoriteDirtyKey())) || {}; } catch { return {}; }
}

function setFavoriteDirty(group, dirty) {
  const key = favoriteDirtyKey();
  if (!key) return;
  const current = favoriteDirty();
  current[group] = dirty;
  try { localStorage.setItem(key, JSON.stringify(current)); } catch { /* armazenamento opcional */ }
}

function cloudContentFavorites() {
  return [...state.favorites].map(value => /^\d{1,20}$/.test(value) ? `movie:${value}`
    : value.startsWith('movie-extra:') ? `movie:${value.slice(12)}` : value)
    .filter(value => /^(?:adult-)?(?:movie|series|episode):[a-z0-9._-]{1,128}$/i.test(value)).slice(0, 1000);
}

function localContentFavorites(values) {
  return new Set((Array.isArray(values) ? values : []).map(String).map(value => {
    if (value.startsWith('movie:')) {
      const id = value.slice(6);
      return /^\d{1,20}$/.test(id) ? id : `movie-extra:${id}`;
    }
    return value;
  }).filter(value => LOCAL_CONTENT_FAVORITE.test(value)).slice(0, 1000));
}

function cloudChannelFavorites() {
  return [...(state.liveFavorites || []), ...(state.adultLiveFavorites || []).map(id => `adult:${id}`)].slice(0, 256);
}

function applyCloudChannelFavorites(values) {
  const channels = Array.isArray(values) ? values.map(String) : [];
  state.liveFavorites = cleanLiveFavoriteIds(channels.filter(id => !id.startsWith('adult:')));
  state.adultLiveFavorites = cleanLiveFavoriteIds(channels.filter(id => id.startsWith('adult:')).map(id => id.slice(6))).filter(id => /^\d{1,20}$/.test(id));
  state.liveFavoriteKeysById.clear();
  for (const adult of [false, true]) {
    const key = liveFavoritesStorageKey(adult);
    const items = adult ? state.adultLiveFavorites : state.liveFavorites;
    if (key) try { localStorage.setItem(key, JSON.stringify({ version: 1, items })); } catch { /* opcional */ }
  }
}

function queueFavoriteUpload() {
  const auth = state.auth, session = state.session, key = favoriteDirtyKey();
  if (!auth || !session || !key) return;
  favoriteSyncQueue = favoriteSyncQueue.catch(() => {}).then(async () => {
    if (state.auth !== auth || state.session !== session || favoriteDirtyKey() !== key) return;
    const dirty = favoriteDirty();
    const payload = {};
    if (dirty.content) payload.content = cloudContentFavorites();
    if (dirty.channels && (state.liveFavorites !== null || state.adultLiveFavorites !== null)) payload.channels = cloudChannelFavorites();
    if (!Object.keys(payload).length) return;
    try {
      await api.saveProfileFavorites(auth, session, payload);
      if (state.auth !== auth || state.session !== session || favoriteDirtyKey() !== key) return;
      if (payload.content && payload.content.length === state.favorites.size
        && JSON.stringify(payload.content) === JSON.stringify(cloudContentFavorites())) {
        setFavoriteDirty('content', false); setFavoriteMigrated('content');
      }
      if (payload.channels && JSON.stringify(payload.channels) === JSON.stringify(cloudChannelFavorites())) {
        setFavoriteDirty('channels', false); setFavoriteMigrated('channels');
      }
    } catch { /* favoritos locais aguardam a próxima sincronização */ }
  });
}

async function syncProfileFavorites() {
  const auth = state.auth, session = state.session;
  if (!auth || !session) return;
  let cloud;
  try { cloud = await api.profileFavorites(auth, session); } catch { return; }
  if (state.auth !== auth || state.session !== session) return;
  const dirty = favoriteDirty(), migrated = favoriteMigrated();
  if (!migrated.content && state.favorites.size) {
    state.favorites = new Set([...localContentFavorites(cloud.content), ...state.favorites]);
    setFavoriteDirty('content', true);
  } else if (cloud.contentInitialized && !dirty.content) {
    state.favorites = localContentFavorites(cloud.content);
    const key = favoriteStorageKey();
    if (key) try { localStorage.setItem(key, JSON.stringify({ version: 1, items: [...state.favorites] })); } catch { /* opcional */ }
    setFavoriteMigrated('content');
  } else if (!cloud.contentInitialized) setFavoriteDirty('content', true);
  if (!migrated.channels && ((state.liveFavorites || []).length || (state.adultLiveFavorites || []).length)) {
    applyCloudChannelFavorites([...(Array.isArray(cloud.channels) ? cloud.channels : []), ...cloudChannelFavorites()]);
    setFavoriteDirty('channels', true);
  } else if (cloud.channelsInitialized && !dirty.channels) {
    applyCloudChannelFavorites(cloud.channels);
    setFavoriteMigrated('channels');
  } else if (!cloud.channelsInitialized && (state.liveFavorites !== null || state.adultLiveFavorites !== null)) {
    setFavoriteDirty('channels', true);
  }
  queueFavoriteUpload();
}

function loadFavorites() {
  state.favorites = new Set();
  const key = favoriteStorageKey();
  if (!key) return;
  try {
    const parsed = JSON.parse(localStorage.getItem(key));
    if (parsed?.version === 1 && Array.isArray(parsed.items)) {
      state.favorites = new Set(parsed.items.map(String).filter(value => LOCAL_CONTENT_FAVORITE.test(value)).slice(0, 1000));
    }
  } catch { /* favoritos são opcionais */ }
}

function saveFavorites() {
  const key = favoriteStorageKey();
  if (!key) return;
  try { localStorage.setItem(key, JSON.stringify({ version: 1, items: [...state.favorites] })); } catch { /* opcional */ }
  setFavoriteDirty('content', true);
  queueFavoriteUpload();
}

function toggleFavorite(item) {
  const id = contentFavoriteKey(item);
  if (!LOCAL_CONTENT_FAVORITE.test(id)) return;
  if (state.favorites.has(id)) state.favorites.delete(id); else state.favorites.add(id);
  saveFavorites();
  if (elements.category.value === FAVORITES_CATEGORY
    || (state.activeSection === 'extras' && elements.category.value === EXTRA_FAVORITES_CATEGORY)
    || (state.activeSection === 'shows' && elements.category.value === SHOW_FAVORITES_CATEGORY)) applyFilters();
  else renderGrid();
}

function contentFavoriteKey(item) {
  const episode = item?.favoriteKind === 'episode' || item?.episode_id != null;
  if (episode) return episodeFavoriteKey(item);
  if (item?.evo_extra_movie) return `movie-extra:${item.series_id}`;
  if (item?.kind === 'series') return `${state.adultView ? 'adult-' : ''}series:${item.series_id}`;
  const id = String(item?.stream_id || '');
  return state.adultView && /^\d{1,20}$/.test(id) ? `adult-movie:${id}` : id;
}

function liveFavoritesStorageKey(adult = state.adultView) {
  const profile = Number(state.session?.profile || 0);
  if (!state.auth?.login || !profile) return '';
  const scope = adult ? 'adult-channel-favorites' : 'channel-favorites';
  return `evo:${scope}:v1:${accountFingerprint(state.auth.login)}:profile:${profile}`;
}

function cleanLiveFavoriteIds(items) {
  return [...new Set((Array.isArray(items) ? items : []).map(String)
    .filter(id => id.length <= 160 && /^(?:[a-z0-9:+! _-]+|\d{1,20})$/i.test(id)))].slice(0, 256);
}

function liveFavoriteKey(item) {
  const id = String(item?.stream_id || '');
  if (state.adultView) return id;
  return String(item?.evo_favorite_key || state.liveFavoriteKeysById.get(id) || id);
}

function selectedLiveFavorites() {
  return state.adultView ? state.adultLiveFavorites : state.liveFavorites;
}

function setSelectedLiveFavorites(items) {
  const list = cleanLiveFavoriteIds(items);
  if (state.adultView) state.adultLiveFavorites = list;
  else state.liveFavorites = list;
  const key = liveFavoritesStorageKey();
  if (key) try { localStorage.setItem(key, JSON.stringify({ version: 1, items: list })); } catch { /* optional */ }
  setFavoriteDirty('channels', true);
  queueFavoriteUpload();
  return list;
}

function loadLiveFavorites() {
  state.liveFavoriteKeysById.clear();
  for (const adult of [false, true]) {
    const key = liveFavoritesStorageKey(adult);
    let value = null;
    try {
      const parsed = key ? JSON.parse(localStorage.getItem(key)) : null;
      if (parsed?.version === 1 && Array.isArray(parsed.items)) value = cleanLiveFavoriteIds(parsed.items);
    } catch { /* favoritos sÃ£o opcionais */ }
    if (adult) state.adultLiveFavorites = value;
    else state.liveFavorites = value;
  }
}

function toggleLiveFavorite(item) {
  const id = liveFavoriteKey(item);
  if (!id || !cleanLiveFavoriteIds([id]).length) return;
  const items = [...(selectedLiveFavorites() || [])];
  const index = items.indexOf(id);
  if (index >= 0) items.splice(index, 1);
  else items.push(id);
  setSelectedLiveFavorites(items);
  if (state.activeSection === 'live' && elements.category.value === LIVE_FAVORITES_CATEGORY) applyFilters();
  else renderGrid();
}

function moveLiveFavorite(id, offset) {
  const items = [...(selectedLiveFavorites() || [])];
  const visible = state.filtered.findIndex(item => liveFavoriteKey(item) === String(id));
  const neighbor = visible + Math.sign(Number(offset) || 0);
  if (visible < 0 || neighbor < 0 || neighbor >= state.filtered.length) return;
  const otherId = liveFavoriteKey(state.filtered[neighbor]);
  const from = items.indexOf(String(id));
  const to = items.indexOf(otherId);
  if (from < 0 || to < 0) return;
  [items[from], items[to]] = [items[to], items[from]];
  setSelectedLiveFavorites(items);
  [state.filtered[visible], state.filtered[neighbor]] = [state.filtered[neighbor], state.filtered[visible]];
  const cards = [...elements.grid.querySelectorAll('.catalog-card')];
  const firstCard = cards[visible];
  const secondCard = cards[neighbor];
  if (!firstCard || !secondCard) return;
  if (visible < neighbor) elements.grid.insertBefore(secondCard, firstCard);
  else elements.grid.insertBefore(firstCard, secondCard);
}

function episodeFavoriteId(episode = {}) {
  const id = String(episode.episode_id ?? episode.id ?? episode.stream_id ?? '').trim();
  return /^[a-z0-9._-]{1,160}$/i.test(id) ? id : '';
}

function episodeFavoriteKey(episode = {}) {
  const id = episodeFavoriteId(episode);
  return id ? `${state.adultView ? 'adult-' : ''}episode:${id}` : '';
}

function isEpisodeFavorite(episode) {
  const key = episodeFavoriteKey(episode);
  return Boolean(key && state.favorites.has(key));
}

function decodedMediaText(value) {
  let text = String(value || '').trim();
  for (let pass = 0; pass < 2 && /%[0-9a-f]{2}/i.test(text); pass += 1) {
    try {
      const decoded = decodeURIComponent(text);
      if (decoded === text) break;
      text = decoded;
    } catch { break; }
  }
  if (/[ÃÂ]|â(?:€|€™|€œ|€œ|€“|€”)/.test(text) && [...text].every(character => character.charCodeAt(0) <= 255)) {
    try {
      const bytes = Uint8Array.from([...text], character => character.charCodeAt(0));
      const repaired = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (repaired) text = repaired;
    } catch { /* o texto já pode estar correto */ }
  }
  return text;
}

const MEDIA_TEXT_FIELDS = /^(?:name|title|plot|description|overview|episode_title|release_name)$/i;
function normalizeMediaPayload(value, key = '') {
  if (typeof value === 'string') return MEDIA_TEXT_FIELDS.test(key) ? decodedMediaText(value) : value;
  if (Array.isArray(value)) return value.map(item => normalizeMediaPayload(item));
  if (!value || typeof value !== 'object') return value;
  for (const [field, item] of Object.entries(value)) value[field] = normalizeMediaPayload(item, field);
  return value;
}

function synopsisText(item = {}) {
  const raw = decodedMediaText(item.plot || item.description || item.overview || item.info?.plot || item.info?.description
    || item.movie_data?.plot || item.movie_data?.description || '');
  if (!raw) return '';
  const template = document.createElement('template');
  template.innerHTML = raw
    .replace(/<\s*br\s*\/?\s*>|<\s*\/(?:p|div|li|h[1-6]|section|article)\s*>/gi, '\n');
  return (template.content.textContent || '').replace(/[\t\f\v ]+/g, ' ')
    .replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function synopsisFrom(item = {}) {
  return synopsisText(item) || seriesSynopsisFallback(item.name || item.title) || 'Sinopse não informada neste catálogo.';
}

function trailerFrom(item = {}) {
  const value = String(item.youtube_trailer || item.trailer || item.trailer_url || item.youtubeTrailer
    || item.info?.youtube_trailer || item.info?.trailer || item.movie_data?.youtube_trailer || '').trim();
  if (/^[a-zA-Z0-9_-]{6,20}$/.test(value)) return `https://www.youtube.com/watch?v=${encodeURIComponent(value)}`;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') throw new Error('TRAILER_INVALID');
    if (['youtu.be', 'www.youtu.be'].includes(url.hostname)) {
      const id = url.pathname.split('/').filter(Boolean)[0] || '';
      if (/^[a-zA-Z0-9_-]{6,20}$/.test(id)) return `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
    } else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'www.youtube-nocookie.com'].includes(url.hostname)) {
      const id = url.searchParams.get('v')
        || (/^\/(?:embed|shorts|live)\/([^/]+)/.exec(url.pathname)?.[1] || '');
      if (/^[a-zA-Z0-9_-]{6,20}$/.test(id)) return `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
    }
  } catch { /* sem ID de vídeo não há link direto confiável */ }
  return '';
}

function setTrailerAvailability(button, url, availableTitle = 'Abrir trailer no YouTube') {
  const available = Boolean(url);
  button.dataset.url = available ? url : '';
  button.disabled = false;
  button.setAttribute('aria-disabled', String(!available));
  button.classList.toggle('has-trailer', available);
  button.classList.toggle('is-unavailable', !available);
  button.title = available ? availableTitle : 'Trailer Indisponível';
}

function safeImage(value) {
  if (Array.isArray(value)) {
    for (const candidate of value) {
      const image = safeImage(candidate);
      if (image) return image;
    }
    return '';
  }
  let text = String(value || '').trim();
  if (!text) return '';
  if (text.startsWith('[') && text.endsWith(']')) {
    try { return safeImage(JSON.parse(text)); } catch { return ''; }
  }
  text = text.replace(/^https:\/{3,}/i, 'https://');
  try {
    const url = new URL(text, location.href);
    if (url.hostname === 'akamai.sscdn.co'
      && url.pathname === '/uploadfile/letras/albuns_high/58714_20170718080021.jpg') return '';
    return url.protocol === 'https:' ? url.href : '';
  } catch { return ''; }
}

function seriesArtworkAlias(title) {
  const clean = decodedMediaText(title).trim().replace(/\s*[([](?:19|20)\d{2}[)\]]\s*$/, '').trim();
  if (/^\(a\)\s*mar$/i.test(clean)) return 'sea-of-love';
  const plain = clean.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return plain === 'reformas incriveis' ? 'elbow-room' : '';
}

function seriesSynopsisFallback(title) {
  return seriesArtworkAlias(title) === 'elbow-room'
    ? 'Chip Wade ajuda famílias que amam suas casas e bairros, mas ao longo dos anos deixaram de atender às suas necessidades. Levando em conta os desejos da família, Chip e sua equipe repaginam todo o lar.'
    : '';
}

function assignImageSource(image, value) {
  const source = safeImage(value);
  if (!source) return false;
  try { new URL(source); } catch { return false; }
  image.src = source;
  return true;
}

function clearModalBackdrop() {
  elements.modalBackdrop.hidden = true;
  elements.modalBackdrop.removeAttribute('src');
}

function mediaCandidates(item) {
  if (item.kind === 'live') return /^\d{1,20}$/.test(String(item.stream_id || '')) ? [`live:${item.stream_id}`] : [];
  if (item.kind === 'show') return /^\d{1,20}$/.test(String(item.stream_id || '')) ? [`show:${item.stream_id}`] : [];
  if (item.evo_extra_episode) return /^[a-z0-9-]{3,160}$/i.test(String(item.id || '')) ? [`extra:${item.id}`] : [];
  const id = String(item.stream_id ?? item.vod_id ?? item.id ?? '');
  if (!/^\d{1,20}$/.test(id)) return [];
  if (item.kind === 'series') {
    const seriesId = String(item.series_id || '');
    return /^\d{1,20}$/.test(seriesId) ? [`series:${seriesId}:${id}`] : [];
  }
  return item.kind === 'movie' || (!item.kind && state.activeSection === 'movies') ? [`movie:${id}`] : [];
}

function renderCategoryFilters() {
  if (state.activeSection === 'extras') {
    const categories = [
      { category_id: EXTRA_FAVORITES_CATEGORY, category_name: 'Favoritos' },
      ...(state.extraCatalog?.categories || []).filter(category => category.submenuId === state.extraPreferredCategory).map(category => ({
        category_id: String(category.id),
        category_name: `${category.name} (${Math.max(0, Number(category.total) || 0)})`,
      })),
    ];
    elements.category.replaceChildren(...categories.map(category => {
      const option = document.createElement('option'); option.value = category.category_id; option.textContent = category.category_name; return option;
    }));
    elements.category.value = categories[1]?.category_id || categories[0]?.category_id || '';
    elements.categoryStrip.replaceChildren(...categories.map(category => {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'pc-category-button';
      button.dataset.category = category.category_id; button.textContent = category.category_name;
      button.addEventListener('click', () => { elements.category.value = button.dataset.category; applyFilters(); });
      return button;
    }));
    return;
  }
  if (state.activeSection === 'games') {
    elements.category.replaceChildren(); elements.categoryStrip.replaceChildren();
    return;
  }
  if (state.activeSection === 'live') {
    if (!state.liveCatalog) return;
    const source = state.liveCatalog.categories.filter(category =>
      String(category.category_id) === LIVE_MAINTENANCE_CATEGORY
      || isAdultCategory(category) === state.adultView);
    const categories = [
      { category_id: LIVE_FAVORITES_CATEGORY, category_name: 'Canais Favoritos' },
      { category_id: ALL_CATEGORY, category_name: state.adultView ? 'Todos os canais adultos' : 'Todos os canais' },
      ...source,
    ];
    const previous = elements.category.value;
    elements.category.replaceChildren(...categories.map(category => {
      const option = document.createElement('option'); option.value = String(category.category_id); option.textContent = category.category_name; return option;
    }));
    elements.category.value = categories.some(category => String(category.category_id) === previous)
      ? previous : state.adultView ? ALL_CATEGORY : LIVE_FAVORITES_CATEGORY;
    if (selectedLiveFavorites() === null) elements.category.value = LIVE_FAVORITES_CATEGORY;
    elements.categoryStrip.replaceChildren(...categories.map(category => {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'pc-category-button';
      button.dataset.category = String(category.category_id); button.textContent = category.category_name;
      button.addEventListener('click', () => { elements.category.value = button.dataset.category; applyFilters(); });
      return button;
    }));
    return;
  }
  if (state.activeSection === 'shows') {
    if (!state.showCatalog) return;
    const categories = [
      ...state.showCatalog.categories.filter(category => isAdultCategory(category) === state.adultView),
      { category_id: SHOW_FAVORITES_CATEGORY, category_name: 'Shows Favoritos' },
    ];
    const previous = elements.category.value;
    elements.category.replaceChildren(...categories.map(category => {
      const option = document.createElement('option');
      option.value = String(category.evo_show_category_key || category.category_id);
      option.textContent = category.category_name || 'Shows';
      return option;
    }));
    elements.category.value = categories.some(category => String(category.evo_show_category_key || category.category_id) === previous)
      ? previous : String(categories[0]?.evo_show_category_key || categories[0]?.category_id || '');
    elements.categoryStrip.replaceChildren(...categories.map(category => {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'pc-category-button';
      button.dataset.category = String(category.evo_show_category_key || category.category_id);
      button.textContent = category.category_name || 'Shows';
      button.addEventListener('click', () => { elements.category.value = button.dataset.category; applyFilters(); });
      return button;
    }));
    return;
  }
  if (state.activeSection === 'series') {
    if (!state.seriesCatalog) return;
    const source = state.seriesCatalog.categories.filter(category => isAdultCategory(category) === state.adultView);
    const adultExtras = state.adultView
      ? (state.adultExtraCatalog?.categories || []).map(category => ({
        category_id: String(category.id),
        category_name: `${category.name} (${Math.max(0, Number(category.total) || 0)})`,
      }))
      : [];
    const categories = [
      ...(!state.adultView ? [{ category_id: SERIES_HIGHLIGHTS_CATEGORY, category_name: 'Destaques' }] : []),
      { category_id: RECENT_CATEGORY, category_name: 'Recém Adicionadas' },
      { category_id: ALL_CATEGORY, category_name: state.adultView ? 'Todas as séries adultas' : 'Todas as séries' },
      { category_id: FAVORITES_CATEGORY, category_name: state.adultView ? 'Favoritas adultas' : 'Favoritas' },
      ...adultExtras,
      ...source,
    ];
    elements.category.replaceChildren(...categories.map(category => {
      const option = document.createElement('option'); option.value = String(category.category_id); option.textContent = category.category_name; return option;
    }));
    elements.category.value = state.adultView ? RECENT_CATEGORY : SERIES_HIGHLIGHTS_CATEGORY;
    elements.categoryStrip.replaceChildren(...categories.map(category => {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'pc-category-button';
      button.dataset.category = String(category.category_id); button.textContent = category.category_name;
      button.addEventListener('click', () => { elements.category.value = button.dataset.category; applyFilters(); });
      return button;
    }));
    return;
  }
  if (!state.catalog) return;
  const sourceCategories = state.categories.filter(category => isAdultCategory(category) === state.adultView);
  const categories = state.adultView
    ? [{ category_id: FAVORITES_CATEGORY, category_name: 'Favoritos Adultos' }, { category_id: RECENT_CATEGORY, category_name: 'Recém Adicionados' }, { category_id: ALL_CATEGORY, category_name: 'Todos' }, ...sourceCategories]
    : [
      { category_id: MOVIE_RELEASES_CATEGORY, category_name: 'Filmes | Lançamentos 2026' },
      { category_id: RECENT_CATEGORY, category_name: 'Recém Adicionados' },
      { category_id: FAVORITES_CATEGORY, category_name: 'Favoritos' },
      { category_id: ALL_CATEGORY, category_name: 'Todos' },
      ...sourceCategories.filter(category => !isReleaseCategory(category)),
    ];
  elements.category.replaceChildren();
  elements.category.append(...categories.map((category) => {
    const option = document.createElement('option'); option.value = String(category.category_id || '');
    option.textContent = category.category_name || 'Sem nome'; return option;
  }));
  elements.category.value = state.adultView ? RECENT_CATEGORY : MOVIE_RELEASES_CATEGORY;
  elements.categoryStrip.replaceChildren(...categories.map((category) => {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'pc-category-button';
    button.dataset.category = String(category.category_id || ''); button.textContent = category.category_name || 'Sem nome';
    button.addEventListener('click', () => { elements.category.value = button.dataset.category; applyFilters(); });
    return button;
  }));
}

function applyFilters() {
  if (!state.session || (state.activeSection === 'movies' && !state.catalog)
    || (state.activeSection === 'series' && !state.seriesCatalog)
    || (state.activeSection === 'shows' && !state.showCatalog)
    || (['extras', 'games'].includes(state.activeSection) && !state.extraCatalog)
    || (state.activeSection === 'live' && !state.liveCatalog)) return;
  const generation = ++state.page.generation;
  state.page.offset = 0; state.page.hasMore = false; state.page.loading = false;
  state.filtered = [];
  elements.grid.replaceChildren();
  elements.status.textContent = ''; elements.status.parentElement.hidden = true; elements.status.classList.remove('error');
  const category = elements.category.value;
  elements.categoryStrip.querySelectorAll('[data-category]').forEach(button => button.classList.toggle('active', button.dataset.category === category));
  renderGrid();
  void loadCatalogPage(generation, true);
}

function renderGrid() {
  if (state.activeSection === 'games') {
    renderGamesCatalog(state.filtered);
    elements.sentinel.hidden = true;
    return;
  }
  elements.grid.classList.remove('game-mode');
  const items = state.filtered;
  elements.grid.classList.toggle('list-view', state.view === 'list');
  elements.grid.replaceChildren(...items.map((item) => {
    const card = document.createElement('article'); card.className = 'catalog-card'; card.tabIndex = 0; card.setAttribute('role', 'button');
    card.classList.toggle('is-maintenance', item.maintenance === true);
    card.setAttribute('aria-label', `Abrir ${item.name || (item.kind === 'series' ? 'série' : 'filme')}`); card.addEventListener('click', () => openItem(item));
    card.addEventListener('keydown', (event) => {
      if (event.target === card && ['Enter', ' '].includes(event.key)) { event.preventDefault(); openItem(item); }
    });
    const poster = document.createElement('span'); poster.className = `catalog-poster${item.kind === 'live' ? ' channel-poster' : ''}`;
    const image = document.createElement('img'); image.loading = 'lazy'; image.decoding = 'async'; image.alt = '';
    if (!assignImageSource(image, item.stream_icon)) {
      image.src = item.kind === 'show' || item.evo_show_kind ? './assets/fallback-shows.png' : './assets/media-placeholder.svg';
    }
    image.addEventListener('error', () => {
      image.src = item.kind === 'show' || item.evo_show_kind ? './assets/fallback-shows.png' : './assets/media-placeholder.svg';
    }, { once: true });
    const play = document.createElement('span'); play.className = 'poster-play'; poster.append(image, play);
    if (item.maintenance === true) {
      const badge = document.createElement('span'); badge.className = 'content-maintenance-badge';
      badge.textContent = 'EM MANUTENÇÃO'; poster.append(badge);
    }
    const copy = document.createElement('span'); copy.className = 'catalog-card-copy';
    const title = document.createElement('strong'); title.textContent = item.name || 'Sem título';
    const titleRow = document.createElement('span'); titleRow.className = 'catalog-title-row';
    const actions = document.createElement('span'); actions.className = 'catalog-title-actions';
    const favorite = document.createElement('button'); favorite.type = 'button'; favorite.className = 'content-favorite-toggle';
    const favoriteId = item.kind === 'live' ? liveFavoriteKey(item) : contentFavoriteKey(item);
    const channelFavorites = item.kind === 'live' ? selectedLiveFavorites() || [] : null;
    const active = item.kind === 'live' ? channelFavorites.includes(favoriteId) : state.favorites.has(favoriteId);
    favorite.classList.toggle('active', active);
    favorite.textContent = active ? '★' : '☆'; favorite.title = active ? 'Desfavoritar' : 'Favoritar';
    favorite.setAttribute('aria-label', `${favorite.title}: ${item.name || 'filme'}`); favorite.setAttribute('aria-pressed', String(active));
    favorite.addEventListener('click', (event) => {
      event.stopPropagation();
      if (item.kind === 'live') toggleLiveFavorite(item); else toggleFavorite(item);
    });
    if (!['game', 'movie', 'series'].includes(item.kind)) actions.append(favorite);
    if (item.kind === 'live' && elements.category.value === LIVE_FAVORITES_CATEGORY) {
      for (const [offset, label, glyph] of [[-1, 'Mover canal para a esquerda', '←'], [1, 'Mover canal para a direita', '→']]) {
        const move = document.createElement('button'); move.type = 'button'; move.className = 'channel-favorite-move';
        move.textContent = glyph; move.title = label; move.setAttribute('aria-label', `${label}: ${item.name || 'canal'}`);
        move.addEventListener('click', event => { event.stopPropagation(); moveLiveFavorite(favoriteId, offset); });
        actions.append(move);
      }
    }
    titleRow.append(title);
    if (actions.childElementCount) titleRow.append(actions);
    copy.append(titleRow);
    if (!['movie', 'series'].includes(item.kind)) {
      const meta = document.createElement('small');
      meta.textContent = item.category_name || (item.kind === 'live' ? 'Canal' : 'Show');
      copy.append(meta);
    }
    card.append(poster, copy); return card;
  }));
  elements.sentinel.hidden = !state.page.hasMore;
}

async function loadCatalogPage(generation = state.page.generation, firstPage = false) {
  if (state.page.loading || (!firstPage && !state.page.hasMore)) return;
  const section = state.activeSection;
  const auth = state.auth;
  const offset = firstPage ? 0 : state.page.offset;
  const params = {
    offset, limit: PAGE_SIZE, query: elements.search.value.trim(), category: elements.category.value,
    adult: state.adultView, favoriteIds: state.favorites, liveFavoriteIds: selectedLiveFavorites(),
  };
  state.page.loading = true; renderGrid();
  try {
    let page;
    const adultExtraCategory = section === 'series' && state.adultView
      && (state.adultExtraCatalog?.categories || []).some(item => String(item.id) === params.category);
    const allAdultSeries = section === 'series' && state.adultView && params.category === ALL_CATEGORY;
    if (adultExtraCategory) page = await extraCatalogPage(params, 'adult-extras');
    else if (section === 'series' && !state.adultView && params.category === SERIES_HIGHLIGHTS_CATEGORY) {
      page = await api.seriesTmdbHighlights(auth, state.session, params);
    }
    else if (section === 'shows') {
      page = showsCatalogPage(params);
    }
    else if (section === 'extras' || section === 'games') page = await extraCatalogPage(params, section);
    else {
      const idToken = await api.currentToken(auth);
      page = section === 'series' ? await (allAdultSeries
        ? adultSeriesAllPage(idToken, params)
        : seriesCatalogPage(idToken, params))
        : section === 'live' ? await liveCatalogPage(idToken, params)
          : await movieCatalogPage(idToken, params);
    }
    if (generation !== state.page.generation || section !== state.activeSection || auth !== state.auth) return;
    if (section === 'series') {
      page.items = page.items.map(item => {
        const seaOfLove = seriesArtworkAlias(item.name) === 'sea-of-love';
        return { ...item, kind: 'series', stream_id: String(item.series_id),
          cover: seaOfLove ? '' : item.cover || '', stream_icon: seaOfLove ? '' : item.cover || '',
          mappedEpisodeCount: Number(item.mappedEpisodeCount || 0) };
      });
    } else if (section === 'live') {
      page.items = page.items.map(item => ({ ...item, kind: 'live', stream_id: String(item.stream_id) }));
    } else if (section === 'movies') {
      page.items = page.items.map(item => ({
        ...item, kind: 'movie', stream_id: String(item.stream_id ?? item.vod_id ?? item.id ?? ''),
      }));
    } else if (section === 'shows') {
      page.items = page.items.map(item => ({ ...item, kind: 'show', stream_id: String(item.stream_id) }));
    }
    if (section === 'series' || section === 'movies') {
      const idField = section === 'series' ? 'series_id' : 'stream_id';
      const existingIds = new Set(state.filtered.map(item => String(item[idField] || '')));
      state.filtered.push(...page.items.filter(item => !existingIds.has(String(item[idField] || ''))));
    } else state.filtered.push(...page.items);
    if (section === 'series') void hydrateSeriesCatalogArtwork(page.items, generation, auth, state.session);
    state.page.offset = offset + page.items.length;
    state.page.hasMore = Boolean(page.hasMore);
    const emptyHighlights = firstPage && section === 'series'
      && params.category === SERIES_HIGHLIGHTS_CATEGORY && !page.items.length;
    elements.status.textContent = emptyHighlights ? 'Nenhum Destaque disponível no momento.' : '';
    elements.status.parentElement.hidden = !emptyHighlights;
    elements.status.classList.remove('error');
  } catch (error) {
    if (generation !== state.page.generation || section !== state.activeSection || auth !== state.auth) return;
    elements.status.textContent = section === 'series' && params.category === SERIES_HIGHLIGHTS_CATEGORY
      ? `Não foi possível carregar Destaques (${readableError(error)}).`
      : `Nao foi possivel carregar conteudos (${readableError(error)}).`;
    elements.status.parentElement.hidden = false; elements.status.classList.add('error');
    if (firstPage) state.page.hasMore = false;
  } finally {
    if (generation === state.page.generation && section === state.activeSection && auth === state.auth) {
      state.page.loading = false;
      renderGrid();
      if (state.page.hasMore) loadOnScroll();
    }
  }
}

async function hydrateSeriesCatalogArtwork(items, generation, auth, session) {
  const targets = items.filter(item => seriesArtworkAlias(item.name) && /^\d{1,20}$/.test(String(item.series_id || '')));
  if (!targets.length) return;
  const results = await Promise.allSettled(targets.map(async item => {
    const artwork = await api.homeSeriesArtwork(auth, session, item.series_id);
    if (generation !== state.page.generation || state.activeSection !== 'series' || state.auth !== auth || state.session !== session) return false;
    if (artwork.synopsis) {
      item.tmdbSynopsis = synopsisText({ overview: artwork.synopsis });
      item.plot = item.tmdbSynopsis || item.plot;
    }
    const poster = artwork.posterUrl || (seriesArtworkAlias(item.name) === 'elbow-room' ? artwork.imageUrl : '');
    if (poster) {
      item.tmdbPosterUrl = poster;
      item.cover = poster;
      item.stream_icon = poster;
    }
    if (artwork.imageUrl) item.tmdbBackdropUrl = artwork.imageUrl;
    if (state.activeSeries === item && elements.seriesDialog.open) {
      if (artwork.synopsis) elements.seriesPlot.textContent = item.plot;
      if (poster) { assignImageSource(elements.seriesCover, poster); elements.seriesCover.classList.remove('hidden'); }
      if (artwork.imageUrl && assignImageSource(elements.seriesBackdrop, artwork.imageUrl)) elements.seriesBackdrop.hidden = false;
    }
    return Boolean(poster || artwork.imageUrl);
  }));
  if (generation === state.page.generation && state.activeSection === 'series' && state.auth === auth
    && state.session === session && results.some(result => result.status === 'fulfilled' && result.value)) renderGrid();
}

async function extraCatalogPage(params, section) {
  if (section === 'extras' || section === 'adult-extras') {
    const favoritePrefix = section === 'adult-extras' ? 'adult-series:'
      : state.extraPreferredCategory === 'filmes-extra' ? 'movie-extra:' : 'series:';
    const favorites = params.category === EXTRA_FAVORITES_CATEGORY
      ? [...state.favorites].filter(value => value.startsWith(favoritePrefix)
        && /^[a-z0-9][a-z0-9-]{1,126}[a-z0-9]$/.test(value.slice(favoritePrefix.length)))
        .map(value => value.slice(favoritePrefix.length))
      : null;
    const catalog = await api.extraCatalog(state.auth, state.session, {
      category: params.category,
      ...(section === 'extras' ? { submenu: state.extraPreferredCategory } : {}),
      page: Math.floor(params.offset / params.limit) + 1,
      limit: params.limit,
      query: params.query,
      adult: section === 'adult-extras',
      ...(favorites ? { ids: favorites } : {}),
    });
    const series = (Array.isArray(catalog.series) ? catalog.series : []).map(item => ({
      ...item,
      kind: item.contentKind === 'movie' ? 'movie' : 'series',
      evo_extra_series: item.contentKind !== 'movie',
      evo_extra_movie: item.contentKind === 'movie',
      evo_extra_episode: item.contentKind === 'movie',
      category_id: String(item.categoryId || item.category_id || ''),
      series_id: String(item.id || ''),
      id: item.contentKind === 'movie' ? String(item.mediaId || '') : String(item.id || ''),
      stream_id: item.contentKind === 'movie' ? String(item.mediaId || '') : String(item.id || ''),
      container_extension: item.contentKind === 'movie' ? 'mp4' : '',
      stream_icon: item.imageUrl || '',
      cover: item.imageUrl || '',
      tmdbBackdropUrl: item.backdropUrl || '',
      backdrop_path: item.backdropUrl || '',
      plot: item.synopsis || '',
      category_name: String(item.extraCategory || item.streamingName || item.contentType || ''),
      mappedEpisodeCount: Number(item.totalEpisodes || 0),
    }));
    if (Array.isArray(catalog.categories)) {
      const target = section === 'adult-extras' ? 'adultExtraCatalog' : 'extraCatalog';
      state[target] = {
        ...(state[target] || {}),
        categories: catalog.categories.map(category => ({
          id: String(category.id || category.category_id || ''),
          name: String(category.name || category.category_name || ''),
          total: Math.max(0, Number(category.total) || 0),
          submenuId: String(category.submenuId || ''),
        })).filter(category => category.id && category.name),
        ...(section === 'extras' ? { games: state.extraCatalog?.games || EXTRA_GAMES_FALLBACK } : {}),
      };
    }
    return {
      items: series,
      total: Number(catalog.total) || 0,
      offset: params.offset,
      limit: params.limit,
      hasMore: catalog.hasMore === true,
    };
  }
  const catalogItems = (state.extraCatalog?.games || []).map(game => ({
    ...game,
    kind: 'game',
    name: game.title,
    stream_icon: `./assets/${game.imageFile || ''}`,
    category_name: 'Games',
  }));
  const query = normalized(params.query);
  const filtered = catalogItems.filter(item => !query || normalized(`${item.name} ${item.description || ''}`).includes(query));
  const items = filtered.slice(params.offset, params.offset + params.limit);
  return { items, total: filtered.length, offset: params.offset, limit: params.limit, hasMore: params.offset + items.length < filtered.length };
}

async function adultSeriesAllPage(idToken, params) {
  const hotshort = await extraCatalogPage({
    ...params,
    category: 'hotshort',
    offset: 0,
    limit: 60,
  }, 'adult-extras');
  const hotshortCount = hotshort.items.length;
  const providerLimit = Math.max(1, params.limit - hotshortCount);
  const providerOffset = Math.max(0, params.offset - hotshortCount);
  const provider = await seriesCatalogPage(idToken, {
    ...params,
    category: ALL_CATEGORY,
    offset: providerOffset,
    limit: providerLimit,
  });
  const items = params.offset === 0
    ? [...hotshort.items, ...provider.items]
    : provider.items;
  return {
    ...provider,
    items,
    total: (Number(provider.total) || 0) + (Number(hotshort.total) || 0),
    offset: params.offset,
    limit: params.limit,
    hasMore: provider.hasMore === true,
  };
}

function renderGamesCatalog(games) {
  elements.grid.classList.add('game-mode');
  const list = document.createElement('section');
  list.className = 'game-launch-list';
  list.setAttribute('aria-label', 'Games disponíveis');
  for (const game of games) {
    const card = document.createElement('article');
    card.className = 'game-launch-card';
    card.dataset.gameId = String(game.id || '');
    card.tabIndex = 0;
    const art = document.createElement('div'); art.className = 'game-launch-art';
    const image = document.createElement('img');
    image.className = 'game-launch-image'; image.alt = game.title || ''; image.loading = 'lazy'; image.decoding = 'async';
    image.src = safeImage(`./assets/${String(game.imageFile || '').replace(/[^a-z0-9._-]/gi, '')}`) || './assets/media-placeholder.svg';
    image.addEventListener('error', () => { image.src = './assets/media-placeholder.svg'; }, { once: true });
    art.append(image);
    const copy = document.createElement('div'); copy.className = 'game-launch-copy';
    const kicker = document.createElement('span'); kicker.className = 'game-launch-kicker'; kicker.textContent = 'GAMES';
    const title = document.createElement('h2'); title.textContent = game.title || 'Game';
    const description = document.createElement('p'); description.textContent = game.description || game.status || '';
    const music = document.createElement('span'); music.className = 'game-music-hint'; music.dataset.gameMusicLabel = '';
    const button = document.createElement('button'); button.type = 'button'; button.className = 'primary-action game-launch-button'; button.textContent = 'JOGAR AGORA';
    button.addEventListener('click', event => { event.stopPropagation(); openItem(game); });
    copy.append(kicker, title, description, music, button);
    card.append(art, copy);
    card.addEventListener('click', event => { if (!event.target.closest('button')) void toggleGameMusic(game); });
    card.addEventListener('keydown', event => {
      if (event.target !== card || !['Enter', ' '].includes(event.key)) return;
      event.preventDefault(); void toggleGameMusic(game);
    });
    list.append(card);
  }
  elements.grid.replaceChildren(list);
  syncGameMusicCards(games);
}

function syncGameMusicCards(games = state.extraCatalog?.games || []) {
  for (const card of elements.grid.querySelectorAll('.game-launch-card')) {
    const game = games.find(item => String(item.id) === card.dataset.gameId);
    if (!game) continue;
    const playing = game.id === activeGameMusicId && !gameMusicAudio.paused;
    card.classList.toggle('is-music-playing', playing);
    const label = card.querySelector('[data-game-music-label]');
    if (label) label.textContent = `${playing ? '♫ TOCANDO' : '♫ CLIQUE NO CARD PARA TOCAR'} ${game.musicTitle || 'Música do game'}${game.musicArtist ? ` — ${game.musicArtist}` : ''}`;
  }
}

function stopGameMusic() {
  gameMusicAudio.pause();
  gameMusicAudio.currentTime = 0;
  activeGameMusicId = '';
  syncGameMusicCards();
}

async function toggleGameMusic(game) {
  if (!game?.musicFile || !/^(?:get-low\.mp3|temos-a-forca\.m4a)$/.test(game.musicFile)) return;
  if (activeGameMusicId === game.id && !gameMusicAudio.paused) {
    gameMusicAudio.pause();
    syncGameMusicCards();
    elements.status.textContent = `Música pausada: ${game.musicTitle || 'tema do game'}.`;
    elements.status.parentElement.hidden = false;
    return;
  }
  if (activeGameMusicId !== game.id) {
    gameMusicAudio.pause();
    gameMusicAudio.src = `./assets/${game.musicFile}`;
    gameMusicAudio.load();
    activeGameMusicId = game.id;
  }
  try {
    await gameMusicAudio.play();
    syncGameMusicCards();
    elements.status.textContent = `Tocando “${game.musicTitle || 'tema do game'}”${game.musicArtist ? ` — ${game.musicArtist}` : ''}. Clique novamente no card para pausar.`;
    elements.status.parentElement.hidden = false;
  } catch {
    activeGameMusicId = '';
    syncGameMusicCards();
    elements.status.textContent = `Não foi possível tocar “${game.musicTitle || 'tema do game'}”.`;
    elements.status.parentElement.hidden = false;
  }
}

async function openEmbeddedGame(game) {
  const allowedHosts = { nfsu2: new Set(['nfsu2.xyz', 'nfsu-2.online']), bt3: new Set(['dragonballbt3.online']) };
  let target;
  try { target = new URL(String(game?.targetUrl || '')); } catch { notice('O endereço deste game não é válido.'); return; }
  if (target.protocol !== 'https:' || !allowedHosts[game?.id]?.has(target.hostname) || target.port || target.search || target.username || target.password) {
    notice('O endereço deste game não é válido.');
    return;
  }
  if (game.id === 'bt3' && !window.crossOriginIsolated) {
    notice('O navegador não habilitou o isolamento necessário. Reabra o PWA no Chrome ou Edge atualizado.');
    return;
  }
  if (activeGameFrame) await closeEmbeddedGame(false);
  stopGameMusic();
  const panel = document.createElement('section');
  panel.className = 'embedded-game-panel';
  panel.setAttribute('aria-label', game.title || 'Game');
  const toolbar = document.createElement('header'); toolbar.className = 'embedded-game-toolbar';
  const title = document.createElement('strong'); title.className = 'embedded-game-title'; title.textContent = game.title || 'Game';
  const actions = document.createElement('div'); actions.className = 'embedded-game-actions';
  const fullscreen = document.createElement('button'); fullscreen.type = 'button'; fullscreen.className = 'embedded-game-control'; fullscreen.textContent = '⛶ Tela cheia';
  const close = document.createElement('button'); close.type = 'button'; close.className = 'embedded-game-control'; close.textContent = '× Fechar';
  actions.append(fullscreen, close); toolbar.append(title, actions);
  const viewport = document.createElement('div'); viewport.className = 'embedded-game-viewport';
  const loading = document.createElement('div'); loading.className = 'embedded-game-loading';
  const loadingTitle = document.createElement('strong'); loadingTitle.textContent = 'Preparando o game...';
  const loadingDetail = document.createElement('span'); loadingDetail.textContent = 'A primeira abertura pode demorar enquanto os arquivos são carregados.';
  loading.append(loadingTitle, loadingDetail);
  const frame = document.createElement('iframe');
  frame.className = 'embedded-game-frame'; frame.title = game.title || 'Game';
  frame.allow = 'autoplay; fullscreen; gamepad; keyboard-map; screen-wake-lock; cross-origin-isolated https://evotv-media-relay.evotechubdev.workers.dev; clipboard-read; clipboard-write; accelerometer; gyroscope; xr-spatial-tracking';
  frame.referrerPolicy = 'strict-origin-when-cross-origin'; frame.loading = 'eager';
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-pointer-lock allow-downloads allow-modals');
  frame.addEventListener('load', () => { loading.hidden = true; }, { once: true });
  const proxiedTarget = new URL(`/game/${game.id}/`, MEDIA_PROXY_ORIGIN);
  if (game.id === 'nfsu2') proxiedTarget.hash = 'play';
  frame.src = proxiedTarget.href;
  viewport.append(loading, frame); panel.append(toolbar, viewport);
  elements.grid.classList.add('game-mode');
  elements.grid.replaceChildren(panel);
  activeGameFrame = { panel, frame, game };
  fullscreen.addEventListener('click', () => { void toggleGameFullscreen(); });
  close.addEventListener('click', () => { void closeEmbeddedGame(true); });
  panel.addEventListener('pointermove', () => panel.classList.add('controls-visible'));
  panel.addEventListener('pointerleave', () => panel.classList.remove('controls-visible'));
  panel.addEventListener('keydown', event => { if (event.key === 'Escape') void closeEmbeddedGame(true); });
  panel.classList.add('controls-visible');
  window.setTimeout(() => { if (activeGameFrame?.panel === panel) panel.classList.remove('controls-visible'); }, 2800);
  if (panel.requestFullscreen) void panel.requestFullscreen().catch(() => {});
}

async function toggleGameFullscreen() {
  const panel = activeGameFrame?.panel;
  if (!panel) return;
  try {
    if (document.fullscreenElement === panel) await document.exitFullscreen();
    else await panel.requestFullscreen();
  } catch { /* fullscreen pode estar bloqueado pelo navegador */ }
}

async function closeEmbeddedGame(restoreCatalog = false) {
  const active = activeGameFrame;
  const panel = active?.panel;
  if (!active) return;
  activeGameFrame = null;
  active.frame.src = 'about:blank';
  panel.remove();
  if (document.fullscreenElement === panel) await document.exitFullscreen().catch(() => {});
  if (restoreCatalog && state.activeSection === 'games') renderGrid();
}

window.addEventListener('message', event => {
  const active = activeGameFrame;
  if (!active || event.origin !== MEDIA_PROXY_ORIGIN || event.source !== active.frame.contentWindow) return;
  if (event.data?.type === 'evotv-game-ended' && event.data.game === active.game.id) {
    void closeEmbeddedGame(true);
  }
});

function seriesCatalogPage(idToken, params) {
  return fetchCatalogPage('/api/catalog/series/page', idToken, params);
}

function movieCatalogPage(idToken, params) {
  return fetchCatalogPage('/api/catalog/movies/page', idToken, params);
}

function prefetchProviderMovieSeries(auth, session) {
  if (!auth || !session) return Promise.resolve();
  clearSeriesCatalogCache();
  const refresh = (async () => {
    const idToken = await api.currentToken(auth);
    const params = {
      offset: 0, limit: 1, query: '', category: ALL_CATEGORY,
      adult: false, favoriteIds: state.favorites, refresh: true,
    };
    const [movies, series] = await Promise.allSettled([
      movieCatalogPage(idToken, params),
      seriesCatalogPage(idToken, params),
    ]);
    if (state.auth !== auth || state.session !== session) return;
    if (movies.status === 'fulfilled') {
      state.catalog = { adult: false, patterns: movies.value.patterns || [] };
      state.categories = Array.isArray(movies.value.categories) ? [...movies.value.categories] : [];
    }
    if (series.status === 'fulfilled') {
      state.seriesCatalog = { adult: false, categories: series.value.categories || [], segments: [], patterns: [] };
    }
  })();
  const tracked = refresh.catch(() => {}).finally(() => {
    if (state.catalogWarmup === tracked) state.catalogWarmup = null;
  });
  state.catalogWarmup = tracked;
  return tracked;
}

function liveCatalogPage(idToken, params) {
  return fetchCatalogPage('/api/catalog/live/page', idToken, params);
}

function showsCatalog(idToken) {
  return fetchCatalog('/api/catalog/shows', idToken);
}

function showsCatalogPage(params) {
  const categories = state.showCatalog.categories.filter(category => isAdultCategory(category) === params.adult);
  const allowed = new Set(categories.map(category => String(category.evo_show_category_key || category.category_id)));
  const query = normalized(params.query);
  const filtered = state.showCatalog.items.filter(item => {
    const key = String(item.evo_show_category_key || item.category_id || '');
    const inFavorites = state.favorites.has(String(item.stream_id || ''));
    const categoryMatch = params.category === SHOW_FAVORITES_CATEGORY
      ? inFavorites : params.category === ALL_CATEGORY || key === params.category;
    return allowed.has(key) && categoryMatch
      && (!query || normalized(item.name).includes(query));
  });
  const items = filtered.slice(params.offset, params.offset + params.limit);
  return { items, categories, offset: params.offset, limit: params.limit, hasMore: params.offset + items.length < filtered.length };
}

async function fetchCatalogPage(path, idToken, params) {
  const section = path.includes('/series/') ? 'series' : path.includes('/live/') ? 'channels' : 'movies';
  const categoriesPromise = params.offset === 0 || params.category === MOVIE_RELEASES_CATEGORY
    ? fetchProviderCategories(idToken, section, params.adult) : null;
  const categories = categoriesPromise ? await categoriesPromise : [];
  const body = {
    section,
    category: params.category,
    page: Math.floor(params.offset / params.limit) + 1,
    limit: params.limit,
    query: params.query,
    adult: params.adult === true,
  };
  if (params.category === RECENT_CATEGORY) {
    body.category = ALL_CATEGORY;
    body.sort = 'recent';
  } else if (params.category === MOVIE_RELEASES_CATEGORY) {
    body.category = ALL_CATEGORY;
    const releases = categories.filter(category => normalized(category.category_name).replace(/[^a-z0-9]+/g, ' ').trim() === 'filmes lancamentos 2026')
      .map(category => String(category.category_id));
    body.categories = releases.length ? releases : ['evo_missing_release_category'];
  } else if (params.category === FAVORITES_CATEGORY) {
    body.category = FAVORITES_CATEGORY;
    const prefix = section === 'series' ? `${params.adult ? 'adult-' : ''}series:` : params.adult ? 'adult-movie:' : '';
    body.favorites = [...(params.favoriteIds || [])]
      .map(String)
      .filter(value => prefix ? value.startsWith(prefix) && /^\d{1,20}$/.test(value.slice(prefix.length)) : /^\d{1,20}$/.test(value))
      .map(value => prefix ? value.slice(prefix.length) : value);
  } else if (section === 'channels' && params.category === LIVE_FAVORITES_CATEGORY && Array.isArray(params.liveFavoriteIds)) {
    body.favorites = cleanLiveFavoriteIds(params.liveFavoriteIds);
  }
  const data = await postBackendJson('/api/catalog', idToken, body);
  if (!Array.isArray(data.items)) throw new Error('Resposta de pagina do catalogo invalida.');
  if (section === 'channels' && params.category === LIVE_FAVORITES_CATEGORY && !params.adult) {
    for (const item of data.items) {
      const id = String(item.stream_id || '');
      const key = String(item.evo_favorite_key || '');
      if (id && key) state.liveFavoriteKeysById.set(id, key);
    }
  }
  return {
    ...data,
    categories: categories.length ? categories : data.categories || [],
    offset: params.offset,
    liveFavoriteIds: section === 'channels' && params.category === LIVE_FAVORITES_CATEGORY
      ? data.items.map(item => String(item.evo_favorite_key || item.stream_id)) : undefined,
  };
}

async function fetchCatalog(path, idToken) {
  if (path !== '/api/catalog/shows') throw new Error('Catalogo desconhecido.');
  const items = [];
  let page = 1;
  let result;
  do {
    result = await postBackendJson('/api/catalog', idToken, {
      section: 'shows', category: 'all', page, limit: 60, query: '', adult: false,
    });
    if (!Array.isArray(result.items) || !Array.isArray(result.categories)) throw new Error('Resposta do catalogo de shows invalida.');
    items.push(...result.items);
    page += 1;
  } while (result.hasMore && page <= 200);
  return { ...result, items, page: 1, total: items.length, hasMore: false };
}

function backendRequestHeaders(idToken) {
  return {
    authorization: `Bearer ${idToken}`,
    accept: 'application/json',
    'content-type': 'application/json',
    'x-evo-platform': 'web',
    'x-evo-version': APP_PWA_VERSION,
    'x-evo-version-code': APP_PWA_VERSION_CODE,
    'x-evo-session': state.session?.sessionToken || '',
    'x-evo-profile': String(state.session?.profile || ''),
  };
}

async function postBackendJson(path, idToken, body, signal) {
  const response = await fetch(`${MEDIA_BACKEND_URL}${path}`, {
    method: 'POST',
    headers: backendRequestHeaders(idToken),
    body: JSON.stringify(body),
    credentials: 'omit', cache: 'no-store', signal,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const failure = new Error(String(data?.error || `Falha no servidor (${response.status}).`));
    failure.code = String(data?.code || '');
    failure.status = response.status;
    throw failure;
  }
  return normalizeMediaPayload(data);
}

async function fetchProviderCategories(idToken, section, adult) {
  const actions = {
    channels: 'get_live_categories', movies: 'get_vod_categories', series: 'get_series_categories',
  };
  const data = await postBackendJson('/api/tv', idToken, { action: actions[section], extra: {}, adult: adult === true });
  return Array.isArray(data) ? data : [];
}

async function fetchMovieDetails(movieId, signal) {
  if (!/^\d{1,20}$/.test(String(movieId || ''))) throw new Error('Filme inválido.');
  const idToken = await api.currentToken(state.auth);
  const data = await postBackendJson('/api/tv', idToken, {
    action: 'get_vod_info', extra: { vod_id: String(movieId) }, adult: state.adultView === true,
  }, signal);
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Resposta de detalhes do filme inválida.');
  const info = data.info && typeof data.info === 'object' ? data.info : {};
  const movie = data.movie_data && typeof data.movie_data === 'object' ? data.movie_data : {};
  return { ...movie, ...info, stream_id: String(movie.stream_id || movieId) };
}

async function hydrateMovieDetails(item) {
  try {
    const initialPoster = firstHomeImage(item.stream_icon, item.movie_image, item.cover_big, item.cover, item.poster);
    const details = await fetchMovieDetails(item.stream_id);
    Object.assign(item, details, { kind: 'movie' });
    void hydrateTmdbCertification(item);
    const resolvedPoster = firstHomeImage(details.stream_icon, details.movie_image, details.cover_big, details.cover, initialPoster);
    if (resolvedPoster) item.stream_icon = resolvedPoster;
    if (!elements.modal.open || state.selected !== item) return;
    elements.modalTitle.textContent = item.name || 'Sem título';
    elements.modalSynopsis.textContent = synopsisFrom(item);
    renderMovieMetrics(item);
    let featureImage = firstHomeImage(details.backdrop_path, details.backdrop);
    if (!featureImage) {
      featureImage = await api.homeFeatureArtwork(state.auth, state.session, 'movie', item.stream_id).catch(() => '');
      if (!elements.modal.open || state.selected !== item) return;
    }
    const posterImage = resolvedPoster;
    if (posterImage) assignImageSource(elements.modalImage, posterImage);
    if (featureImage && featureImage !== posterImage && assignImageSource(elements.modalBackdrop, featureImage)) {
      elements.modalBackdrop.hidden = false;
    }
    const trailer = trailerFrom(item);
    setTrailerAvailability(elements.trailer, trailer);
  } catch {
    if (!elements.modal.open || state.selected !== item) return;
    elements.modalSynopsis.textContent = synopsisFrom(item);
    elements.trailer.title = 'Trailer não informado';
  }
}

async function hydrateShowDetails(item) {
  const featureImage = firstHomeImage(item.backdrop_path, item.backdrop, item.featureImageUrl, item.home_feature_image_url);
  const posterImage = firstHomeImage(item.stream_icon, item.cover, item.poster);
  if (!elements.modal.open || state.selected !== item) return;
  if (posterImage) assignImageSource(elements.modalImage, posterImage);
  if (featureImage && featureImage !== posterImage && assignImageSource(elements.modalBackdrop, featureImage)) elements.modalBackdrop.hidden = false;
}

function syncMovieActions(item = state.selected) {
  const isMovie = item?.kind === 'movie';
  const favoriteId = contentFavoriteKey(item);
  const favorite = isMovie && state.favorites.has(favoriteId);
  const suggestionId = String(item?.homeId || item?.stream_id || '');
  elements.favoriteMovie.hidden = !isMovie;
  elements.suggestionsMedia.hidden = !isMovie || Boolean(item?.evo_extra_movie) || !/^\d{1,20}$/.test(suggestionId);
  elements.favoriteMovie.textContent = favorite ? '★ Favoritado' : '☆ Favoritar';
  elements.favoriteMovie.setAttribute('aria-pressed', String(favorite));
  elements.favoriteMovie.setAttribute('aria-label', favorite ? 'Desfavoritar filme' : 'Favoritar filme');
}

function openItem(item) {
  if (!state.session) return;
  if (item.kind === 'game') {
    void openEmbeddedGame(item);
    return;
  }
  if (item.kind === 'live') { openLiveChannel(item); return; }
  if (item.kind === 'series') { void openSeries(item); return; }
  stopPlayback(); state.selected = item; state.liveChannelNavigation = null; state.liveNavigationPending = false; syncLiveChannelNavigation();
  setMediaActionLayout(item.kind === 'movie');
  resetRatingUi('media', item.kind === 'movie' && !item.evo_extra_movie && Boolean(ratingMedia('movie')));
  state.candidateIndex = 0; state.moviePlaybackRetries = 0; state.selectedShowPartIndex = 0;
  elements.video.classList.remove('live-controls-no-seek');
  elements.video.disablePictureInPicture = true;
  state.activeSeries = null; state.activeSeriesEpisodes = []; state.seriesSeason = ''; state.favoriteEpisodesOnly = false;
  elements.mediaKind.textContent = item.kind === 'show' ? 'SHOW' : 'FILME';
  elements.modalTitle.textContent = item.name || 'Sem título';
  elements.play.textContent = 'Reproduzir';
  elements.play.disabled = item.maintenance === true;
  elements.modalMeta.textContent = item.category_name || (item.kind === 'show' ? 'Shows' : 'Filme');
  renderMovieMetrics(item);
  syncMovieActions(item);
  elements.modalSynopsis.hidden = false;
  elements.modalSynopsis.textContent = item.kind === 'movie' && !synopsisText(item)
    ? 'Carregando sinopse...' : synopsisFrom(item);
  if (!elements.showParts) {
    elements.showParts = document.createElement('div');
    elements.showParts.id = 'show-parts';
    elements.showParts.className = 'show-parts';
    elements.modalSynopsis.insertAdjacentElement('afterend', elements.showParts);
  }
  elements.showParts.replaceChildren();
  const parts = Array.isArray(item.parts) ? item.parts : [];
  elements.showParts.hidden = parts.length === 0;
  if (parts.length > 1) {
    const next = document.createElement('button');
    next.type = 'button'; next.className = 'show-next-part'; next.textContent = 'Próxima faixa →';
    next.addEventListener('click', () => playCustomShowPart(Math.min((state.selectedShowPartIndex || 0) + 1, parts.length - 1)));
    elements.showParts.append(next);
  }
  parts.forEach((part, index) => {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'show-part-button'; button.dataset.partIndex = String(index);
    const number = document.createElement('span'); number.className = 'show-part-number'; number.textContent = `FAIXA ${index + 1}`;
    const title = document.createElement('strong'); title.textContent = part.title;
    button.append(number, title);
    button.addEventListener('click', () => playCustomShowPart(index));
    elements.showParts.append(button);
  });
  elements.modalImage.src = safeImage(item.stream_icon)
    || (item.kind === 'show' ? './assets/fallback-shows.png' : './assets/media-placeholder.svg');
  clearModalBackdrop();
  const initialFeatureImage = firstHomeImage(item.backdrop_path, item.backdrop, item.featureImageUrl, item.home_feature_image_url);
  if (initialFeatureImage && initialFeatureImage !== safeImage(item.stream_icon)
    && assignImageSource(elements.modalBackdrop, initialFeatureImage)) elements.modalBackdrop.hidden = false;
  elements.playerMessage.textContent = item.maintenance ? 'Conteúdo em manutenção. Reprodução indisponível.' : '';
  elements.playerMessage.classList.toggle('visually-hidden', !item.maintenance);
  const hasTrailer = item.kind !== 'show' && Boolean(trailerFrom(item));
  const trailerUrl = hasTrailer ? trailerFrom(item) : '';
  elements.trailer.hidden = item.kind === 'show';
  setTrailerAvailability(elements.trailer, trailerUrl);
  elements.video.removeAttribute('src'); elements.video.load(); elements.video.hidden = true; elements.play.hidden = false;
  elements.video.preload = item.kind === 'movie' ? 'auto' : 'metadata';
  elements.trailerPlayer.removeAttribute('src'); elements.trailerPlayer.hidden = true;
  elements.video.controls = true;
  elements.play.textContent = item.maintenance ? 'Em manutenção' : parts.length ? 'Reproduzir faixa 1' : 'Reproduzir';
  elements.modal.showModal();
  elements.tmdbDetailsMediaButton.hidden = item.kind !== 'movie' || !tmdbCatalogId(item);
  if (item.kind === 'movie') {
    if (!item.evo_extra_movie) void hydrateMovieDetails(item);
    void refreshMovieMetrics(item);
    void hydrateTmdbCertification(item);
  }
  else if (item.kind === 'show') void hydrateShowDetails(item);
}

async function playCustomShowPart(index) {
  const item = state.selected;
  const part = item?.parts?.[index];
  const showId = String(item?.stream_id || '');
  const partId = String(part?.id || '');
  if (item?.kind !== 'show' || !part || !/^S\d{5,20}$/i.test(showId)
    || !new RegExp(`^${showId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-\\d{1,4}$`, 'i').test(partId)) return;
  stopPlayback();
  const attempt = state.playbackAttempt;
  state.selectedShowPartIndex = index;
  elements.showParts.querySelectorAll('[data-part-index]').forEach(button => {
    button.classList.toggle('active', Number(button.dataset.partIndex) === index);
  });
  elements.mediaKind.textContent = `SHOW FAIXA ${index + 1}/${item.parts.length}`;
  elements.modalMeta.textContent = part.title;
  elements.playerMessage.textContent = '';
  elements.playerMessage.classList.add('visually-hidden');
  elements.trailerPlayer.title = `${item.name} — ${part.title}`;
  elements.trailerPlayer.removeAttribute('src');
  elements.trailerPlayer.hidden = true;
  elements.video.hidden = true;
  elements.play.hidden = true;
  elements.playerToolbar.hidden = true;
  elements.trailer.hidden = true;
  const controller = new AbortController();
  state.ticketController = controller;
  const timer = window.setTimeout(() => controller.abort(), TICKET_TIMEOUT_MS);
  try {
    const playbackUrl = await mediaTicket(`show:${showId}:${partId}`, controller.signal);
    if (attempt !== state.playbackAttempt || state.selected !== item) return;
    state.ticketController = null;
    state.screenPlaybackUrl = playbackUrl;
    elements.video.crossOrigin = 'anonymous';
    elements.video.hidden = false;
    configureNativePlayerControls('show');
    const hls = window.Hls;
    if (hls?.isSupported?.()) {
      const player = new hls({ enableWorker: false, lowLatencyMode: false });
      state.hlsPlayer = player;
      player.attachMedia(elements.video);
      player.on(hls.Events.MEDIA_ATTACHED, () => player.loadSource(playbackUrl));
      player.on(hls.Events.MANIFEST_PARSED, () => {
        if (attempt === state.playbackAttempt) void playShowVideo(attempt);
      });
      player.on(hls.Events.ERROR, (_event, data) => {
        if (attempt !== state.playbackAttempt || !data?.fatal) return;
        elements.playerMessage.textContent = 'A faixa encontrou um erro ao carregar a midia HLS.';
        elements.playerMessage.classList.remove('visually-hidden');
        elements.play.hidden = false;
      });
    } else if (elements.video.canPlayType('application/vnd.apple.mpegurl')) {
      elements.video.src = playbackUrl;
      elements.video.load();
      void playShowVideo(attempt);
    } else throw new Error('SHOW_HLS_UNSUPPORTED');
  } catch (error) {
    if (attempt !== state.playbackAttempt) return;
    state.ticketController = null;
    elements.video.hidden = true;
    elements.playerToolbar.hidden = true;
    elements.play.hidden = false;
    const aborted = error instanceof DOMException && error.name === 'AbortError';
    elements.playerMessage.textContent = aborted
      ? 'O servico demorou para preparar esta faixa. Tente novamente.'
      : `Nao foi possivel preparar esta faixa (${readableError(error)}).`;
    elements.playerMessage.classList.remove('visually-hidden');
  } finally { window.clearTimeout(timer); }
}

function liveChannelNavigationFor(item) {
  if (state.activeSection !== 'live') return null;
  const streamId = String(item?.stream_id || '');
  const index = state.filtered.findIndex(candidate => candidate === item
    || (streamId && String(candidate.stream_id || '') === streamId));
  return index < 0 ? null : {
    index,
    category: String(elements.category.value),
    generation: state.page.generation,
  };
}

function syncLiveChannelNavigation() {
  const live = state.selected?.kind === 'live';
  const navigation = state.liveChannelNavigation;
  const valid = Boolean(live && navigation
    && navigation.generation === state.page.generation
    && navigation.category === String(elements.category.value)
    && navigation.index >= 0);
  elements.previousLiveChannel.hidden = !live;
  elements.nextLiveChannel.hidden = !live;
  const previousEnabled = !state.liveNavigationPending && valid && navigation.index > 0;
  const nextEnabled = !state.liveNavigationPending && valid
    && (navigation.index + 1 < state.filtered.length || state.page.hasMore);
  elements.previousLiveChannel.disabled = !previousEnabled;
  elements.nextLiveChannel.disabled = !nextEnabled;
  if (live && state.extensionProgressToken && !elements.extensionPlayer.hidden) {
    elements.extensionPlayer.contentWindow?.postMessage({
      type: 'evotv-player-channel-navigation', token: state.extensionProgressToken, previousEnabled, nextEnabled,
    }, '*');
  }
}

async function changeLiveChannel(direction) {
  if (state.liveNavigationPending || state.selected?.kind !== 'live') return;
  let navigation = state.liveChannelNavigation;
  if (!navigation || navigation.generation !== state.page.generation
    || navigation.category !== String(elements.category.value)) {
    navigation = liveChannelNavigationFor(state.selected);
    state.liveChannelNavigation = navigation;
  }
  if (!navigation) return;

  const generation = navigation.generation;
  const stillInCategory = () => state.activeSection === 'live'
    && state.page.generation === generation
    && String(elements.category.value) === navigation.category
    && state.selected?.kind === 'live';
  let targetIndex = navigation.index + direction;
  if (targetIndex < 0) return;

  state.liveNavigationPending = true;
  syncLiveChannelNavigation();
  try {
    while (targetIndex >= state.filtered.length && state.page.hasMore && stillInCategory()) {
      if (state.page.loading) {
        await new Promise(resolve => window.setTimeout(resolve, 50));
        continue;
      }
      const previousLength = state.filtered.length;
      await loadCatalogPage(generation, false);
      if (state.filtered.length === previousLength) break;
    }
    if (!stillInCategory() || targetIndex >= state.filtered.length) return;
    const next = state.filtered[targetIndex];
    if (next?.kind !== 'live') return;
    const nextNavigation = { ...navigation, index: targetIndex };
    state.liveChannelNavigation = nextNavigation;
    openLiveChannel(next, nextNavigation);
  } finally {
    state.liveNavigationPending = false;
    syncLiveChannelNavigation();
  }
}

function openLiveChannel(item, navigation = null) {
  if (state.selected?.kind === 'live' && document.pictureInPictureElement === elements.video) {
    detachLivePlaybackToDock();
  } else {
    stopPlayback();
  }
  if (elements.seriesDialog.open) closeSeriesDetails();
  setMediaActionLayout(false);
  elements.mediaActions.hidden = false;
  state.selected = { ...item, kind: 'live' };
  resetRatingUi('media');
  state.candidateIndex = 0;
  const requestedNavigation = navigation
    && navigation.generation === state.page.generation
    && navigation.category === String(elements.category.value)
    ? navigation : liveChannelNavigationFor(item);
  state.liveChannelNavigation = requestedNavigation;
  elements.play.hidden = true;
  syncLiveChannelNavigation();
  elements.openLiveScreen.hidden = false;
  elements.mediaKind.textContent = 'CANAL AO VIVO';
  elements.modalTitle.textContent = item.name || 'Canal';
  renderMovieMetrics(null); syncMovieActions(null);
  elements.modalMeta.textContent = item.category_name || 'Televisão ao vivo';
  elements.modalSynopsis.textContent = '';
  elements.modalSynopsis.hidden = true;
  elements.modalImage.src = safeImage(item.stream_icon) || './assets/media-placeholder.svg';
  clearModalBackdrop();
  elements.playerMessage.textContent = '';
  elements.trailer.dataset.url = '';
  elements.trailer.hidden = true;
  elements.trailer.disabled = true;
  elements.trailer.classList.remove('has-trailer');
  elements.liveChoiceList.replaceChildren();
  const choices = Array.isArray(item.evo_live_choices) ? item.evo_live_choices : [];
  if (choices.length > 1) {
    elements.modalSynopsis.hidden = false;
    elements.modalSynopsis.textContent = 'Escolha o canal que deseja assistir.';
    elements.liveChoiceList.hidden = false;
    elements.play.hidden = true;
    choices.forEach((choice, index) => {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'live-choice-button';
      const title = document.createElement('strong'); title.textContent = choice.name || `Canal ${index + 1}`;
      const detail = document.createElement('small'); detail.textContent = liveQualityNames(choice.evo_live_variants) || 'Qualidade padrão';
      button.append(title, detail);
      button.addEventListener('click', () => openLiveChannel(choice, state.liveChannelNavigation));
      elements.liveChoiceList.append(button);
    });
    elements.video.hidden = true;
    if (!elements.modal.open) elements.modal.showModal();
    return;
  }
  elements.liveChoiceList.hidden = true;
  elements.video.removeAttribute('src');
  elements.video.load();
  elements.video.controls = true;
  elements.video.classList.add('live-controls-no-seek');
  elements.video.disablePictureInPicture = true;
  elements.video.hidden = false;
  elements.play.hidden = true;
  if (!elements.modal.open) elements.modal.showModal();
  void tryCandidate();
}

function liveQualityNames(variants = []) {
  const labels = ['Padrão', 'SD', 'HD', 'FHD', '4K', '8K'];
  return [...new Set(variants.map(item => labels[Number(item.quality)] || 'Padrão'))].join(' ');
}

function syncSeriesFavoriteControls() {
  const series = state.activeSeries;
  const seriesFavorite = Boolean(series && state.favorites.has(`${state.adultView ? 'adult-' : ''}series:${series.series_id}`));
  const seriesId = String(series?.homeId || series?.series_id || series?.id || '');
  const canSuggest = /^\d{1,20}$/.test(seriesId) || (series?.evo_extra_series === true && /^tmdb-\d{1,20}$/.test(seriesId));
  elements.suggestionsSeries.hidden = !series || !canSuggest;
  elements.favoriteSeries.textContent = seriesFavorite ? '★ Série favoritada' : '☆ Favoritar série';
  elements.favoriteSeries.classList.toggle('active', seriesFavorite);
  elements.favoriteSeries.setAttribute('aria-pressed', String(seriesFavorite));
  elements.favoriteEpisodesFilter.classList.toggle('active', state.favoriteEpisodesOnly);
  elements.favoriteEpisodesFilter.setAttribute('aria-pressed', String(state.favoriteEpisodesOnly));
}

function updateSeriesTrailerButton(...sources) {
  const url = sources.map(source => trailerFrom(source)).find(Boolean) || '';
  setTrailerAvailability(elements.seriesTrailer, url, 'Assistir ao trailer da série');
  elements.seriesTrailer.classList.toggle('trailer-available', Boolean(url));
}

function episodeArtworkKey(episode = {}) {
  const season = Number(episode.season);
  const number = Number(episode.episode_num);
  return Number.isInteger(season) && season >= 0 && Number.isInteger(number) && number > 0
    ? `${season}:${number}` : '';
}

function episodeImageFrom(episode = {}) {
  return firstHomeImage(
    episode.evoEpisodeImage,
    ...(episode.episodeProviderImageFailed || episode.episodeForceTmdbArtwork ? [] : [
      episode.info?.movie_image,
      episode.movie_image,
      episode.info?.still_path,
      episode.still_path,
      episode.thumbnail,
      episode.imageUrl,
    ]),
  );
}

async function hydrateEpisodeArtwork(series, episodes) {
  const seriesId = String(series?.series_id || '');
  if (!/^\d{1,20}$/.test(seriesId)) return;
  const missing = episodes.filter(episode => !episodeImageFrom(episode) && !episode.episodeArtworkRequested);
  const requested = missing.map(episode => {
    const key = episodeArtworkKey(episode);
    if (!key) return null;
    const [season, number] = key.split(':').map(Number);
    episode.episodeArtworkRequested = true;
    return { season, episode: number };
  }).filter(Boolean);
  if (!requested.length) return;
  try {
    const imageUrls = await api.seriesEpisodeArtwork(state.auth, state.session, seriesId, requested);
    for (const episode of missing) {
      const imageUrl = imageUrls[episodeArtworkKey(episode)];
      if (imageUrl) episode.evoEpisodeImage = imageUrl;
    }
    if (elements.seriesDialog.open && state.activeSeries === series
      && missing.some(episode => state.activeSeriesEpisodes.includes(episode))) {
      renderEpisodes(state.seriesSeason);
    }
  } catch { /* a capa geral da série permanece como fallback visual */ }
}

async function openSeries(series) {
  if (!state.session || (!state.seriesCatalog && !series.evo_extra_series && !series.evo_home_series)) return;
  closeSeriesActionsMenu();
  stopPlayback();
  elements.video.controls = true;
  elements.video.classList.remove('live-controls-no-seek');
  elements.video.disablePictureInPicture = true;
  state.selected = null;
  state.activeSeries = series;
  resetRatingUi('series', Boolean(ratingMedia('series')));
  state.activeSeriesEpisodes = [];
  state.seriesSeason = '';
  state.favoriteEpisodesOnly = false;
  series.name = decodedMediaText(series.name || series.title);
  elements.seriesTitle.textContent = series.name || 'Série';
  renderSeriesMetrics(series);
  elements.seriesCover.src = safeImage(series.cover) || './assets/media-placeholder.svg';
  elements.seriesCover.classList.toggle('hidden', !safeImage(series.cover));
  elements.seriesBackdrop.hidden = true; elements.seriesBackdrop.removeAttribute('src');
  elements.seriesPlot.textContent = synopsisFrom(series);
  elements.seriesLoading.hidden = false;
  elements.seriesLoading.textContent = 'Carregando temporadas...';
  elements.seasonTabs.replaceChildren();
  elements.episodeList.replaceChildren();
  syncSeriesFavoriteControls();
  updateSeriesTrailerButton(series);
  elements.seriesDialog.showModal();
  void refreshSeriesEvotvMetrics(series);
  elements.tmdbDetailsSeriesButton.hidden = !tmdbCatalogId({ ...series, kind: 'series' });

  try {
    const episodes = await loadSeriesEpisodes(series);
    if (!elements.seriesDialog.open || state.activeSeries !== series) return;
    if (series.maintenance === true) episodes.forEach(episode => { episode.maintenance = true; });
    const artworkAlias = seriesArtworkAlias(series.name);
    episodes.forEach(episode => {
      normalizeMediaPayload(episode);
      episode.episodeForceTmdbArtwork = artworkAlias === 'sea-of-love';
      const episodeId = episodeFavoriteId(episode);
      if (episodeId) episode.episode_id = episodeId;
    });
    const seriesInfo = normalizeMediaPayload(episodes.evoSeriesInfo || {});
    const seriesData = normalizeMediaPayload(episodes.evoSeriesData || {});
    series.tmdb_id = series.tmdb_id || seriesInfo.tmdb_id || seriesInfo.tmdbId || seriesData.tmdb_id || seriesData.tmdbId || '';
    void hydrateTmdbCertification({ ...series, kind: 'series' });
    const seriesName = String(seriesInfo.name || seriesInfo.title || seriesData.name || series.name || '').trim();
    const seriesPoster = artworkAlias === 'sea-of-love' ? firstHomeImage(series.tmdbPosterUrl)
      : firstHomeImage(series.tmdbPosterUrl, seriesInfo.cover_big, seriesInfo.cover, seriesData.cover_big, seriesData.cover, series.cover);
    const seriesFeature = firstHomeImage(
      seriesInfo.backdrop_path, seriesInfo.backdrop,
      seriesData.backdrop_path, seriesData.backdrop,
    );
    if (seriesName && !artworkAlias) { series.name = seriesName; elements.seriesTitle.textContent = seriesName; }
    series.sourceRating = series.evo_extra_series ? sourceRatingValue(series)
      : sourceRatingValue(seriesInfo) || sourceRatingValue(seriesData) || sourceRatingValue(series);
    series.premiere = seriesInfo.releasedate || seriesInfo.releaseDate || seriesInfo.release_date
      || seriesData.releasedate || seriesData.releaseDate || seriesData.release_date || series.premiere;
    if (seriesPoster) { series.cover = seriesPoster; assignImageSource(elements.seriesCover, seriesPoster); elements.seriesCover.classList.remove('hidden'); }
    const seriesSynopsis = series.tmdbSynopsis || synopsisText(seriesInfo) || synopsisText(seriesData) || synopsisFrom(series);
    if (seriesSynopsis) { series.plot = seriesSynopsis; elements.seriesPlot.textContent = seriesSynopsis; }
    updateSeriesTrailerButton(seriesInfo, seriesData, series);
    if (seriesFeature && seriesFeature !== seriesPoster && assignImageSource(elements.seriesBackdrop, seriesFeature)) elements.seriesBackdrop.hidden = false;
    state.activeSeriesEpisodes = episodes;
    series.mappedEpisodeCount = episodes.length;
    series.episodeCountLoaded = true;
    renderSeriesMetrics(series);
    renderSeriesDetails();
    void hydrateEpisodeArtwork(series, episodes);
    return episodes;
  } catch (error) {
    if (!elements.seriesDialog.open || state.activeSeries !== series) return;
    elements.seriesLoading.hidden = false;
    elements.seriesLoading.textContent = `Não foi possível carregar os episódios (${readableError(error)}).`;
  }
}

async function loadSeriesEpisodes(series) {
  if (series.evo_extra_series) {
    const result = await api.extraSeriesEpisodes(state.auth, state.session, series.series_id);
    return result.episodes.map(episode => ({
      ...episode, episode_id: episode.id, title: episode.name, episode_num: episode.number,
      season: episode.season || '1', series_id: series.series_id, container_extension: episode.extension || 'm3u8',
      evo_extra_episode: true,
      evo_vertical_extra: series.sourceProvider !== 'pixeldrain',
    }));
  }
  const idToken = await api.currentToken(state.auth);
  return episodesForSeries(state.seriesCatalog, series, idToken, state.session, state.adultView);
}

function renderSeriesDetails() {
  const episodeSeason = episode => String(episode.season ?? '').trim() || '1';
  const seasons = [...new Set(state.activeSeriesEpisodes.map(episodeSeason))]
    .sort((left, right) => (Number(left) || 0) - (Number(right) || 0) || left.localeCompare(right, 'pt-BR'));
  if (!seasons.length) {
    elements.seriesLoading.hidden = false;
    elements.seriesLoading.textContent = 'Nenhum episódio disponível para esta série.';
    elements.seasonTabs.replaceChildren();
    elements.episodeList.replaceChildren();
    return;
  }

  elements.seriesLoading.hidden = true;
  const selectedSeason = seasons.includes(state.seriesSeason) ? state.seriesSeason : seasons[0];
  elements.seasonTabs.replaceChildren(...seasons.map((season) => {
    const episodeCount = state.activeSeriesEpisodes.filter(episode => episodeSeason(episode) === season).length;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `season-button${season === selectedSeason ? ' active' : ''}`;
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', String(season === selectedSeason));
    button.textContent = Number(season) === 0
      ? `Especiais (${episodeCount.toLocaleString('pt-BR')}E)`
      : `Temporada ${season} (${episodeCount.toLocaleString('pt-BR')}E)`;
    button.addEventListener('click', () => {
      elements.seasonTabs.querySelectorAll('.season-button').forEach(tab => {
        const active = tab === button;
        tab.classList.toggle('active', active);
        tab.setAttribute('aria-selected', String(active));
      });
      renderEpisodes(season);
    });
    return button;
  }));
  state.seriesSeason = selectedSeason;
  renderEpisodes(selectedSeason);
}

function renderEpisodes(season = state.seriesSeason) {
  state.seriesSeason = String(season || '1');
  const episodes = state.activeSeriesEpisodes
    .filter(episode => String(episode.season || '1') === state.seriesSeason)
    .sort((left, right) => (Number(left.episode_num) || 0) - (Number(right.episode_num) || 0)
      || String(left.title || '').localeCompare(String(right.title || ''), 'pt-BR'))
    .filter(episode => !state.favoriteEpisodesOnly || isEpisodeFavorite(episode));

  elements.episodeList.replaceChildren(...episodes.map((episode, index) => {
    const number = String(episode.episode_num || index + 1);
    const row = document.createElement('div');
    row.className = `episode-row${episode.maintenance ? ' is-maintenance' : ''}`;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'episode-button';
    button.disabled = episode.maintenance === true;
    const thumbnail = document.createElement('span');
    thumbnail.className = 'episode-thumbnail';
    const image = document.createElement('img');
    image.alt = '';
    image.loading = 'lazy';
    image.decoding = 'async';
    const episodeImage = episodeImageFrom(episode);
    const fallbackImage = firstHomeImage(state.activeSeries?.cover);
    const displayImage = episodeImage || fallbackImage;
    thumbnail.classList.toggle('is-fallback', !episodeImage);
    if (displayImage) assignImageSource(image, displayImage);
    else image.src = './assets/media-placeholder.svg';
    image.addEventListener('error', () => {
      if (episodeImage && episodeImage !== episode.evoEpisodeImage) {
        episode.episodeProviderImageFailed = true;
        void hydrateEpisodeArtwork(state.activeSeries, [episode]);
      }
      if (fallbackImage && image.src !== fallbackImage) {
        thumbnail.classList.add('is-fallback');
        image.src = fallbackImage;
      } else image.src = './assets/media-placeholder.svg';
    }, { once: true });
    const badge = document.createElement('span');
    badge.className = 'episode-number';
    badge.textContent = `E${number.padStart(2, '0')}`;
    thumbnail.append(image, badge);
    if (episode.maintenance) {
      const maintenanceBadge = document.createElement('span');
      maintenanceBadge.className = 'episode-maintenance-badge';
      maintenanceBadge.textContent = 'EM MANUTENÇÃO';
      thumbnail.append(maintenanceBadge);
    }
    const info = document.createElement('span');
    info.className = 'episode-info';
    const heading = document.createElement('strong');
    heading.textContent = episode.title || `Episódio ${number}`;
    const meta = document.createElement('small');
    const clockDuration = episodeDurationClock(episode);
    const metaHighlight = episode.maintenance ? 'Em manutenção' : clockDuration;
    meta.textContent = `Temporada ${state.seriesSeason}`;
    if (metaHighlight) {
      const highlight = document.createElement('span');
      highlight.className = 'episode-meta-emphasis';
      highlight.textContent = metaHighlight;
      meta.append(' ', highlight);
    }
    const description = document.createElement('span');
    description.className = 'episode-description';
    description.textContent = episode.maintenance ? 'Episódio em manutenção. Reprodução indisponível.'
      : synopsisText(episode);
    const play = document.createElement('span');
    play.className = episode.maintenance ? 'episode-play episode-unavailable' : 'episode-play';
    play.setAttribute('aria-hidden', 'true');
    if (episode.maintenance) play.innerHTML = '<svg viewBox="0 0 24 24"><path d="M7 10V7a5 5 0 0 1 10 0v3m-12 0h14v11H5V10Zm7 4v3"/></svg>';
    info.append(heading, meta);
    const mediaBadges = episodeDetailBadges(episode);
    if (mediaBadges.length) {
      const badges = document.createElement('span'); badges.className = 'episode-media-badges';
      badges.replaceChildren(...mediaBadges.map(({ text, kind }) => {
        const badge = document.createElement('span'); badge.textContent = text;
        badge.className = `episode-media-badge-${kind}`;
        return badge;
      }));
      info.append(badges);
    }
    if (description.textContent) info.append(description);
    button.append(thumbnail, info, play);
    button.setAttribute('aria-label', episode.maintenance
      ? `Temporada ${state.seriesSeason}, episódio ${number}: ${heading.textContent}, em manutenção`
      : `Reproduzir temporada ${state.seriesSeason}, episódio ${number}: ${heading.textContent}`);
    button.addEventListener('click', () => openSeriesEpisode(episode));

    const actions = document.createElement('span');
    actions.className = 'episode-actions';
    const favorite = document.createElement('button');
    favorite.type = 'button';
    favorite.className = 'episode-favorite-toggle';
    const active = isEpisodeFavorite(episode);
    favorite.textContent = active ? '★' : '☆';
    favorite.classList.toggle('active', active);
    favorite.setAttribute('aria-label', active ? 'Desfavoritar episódio' : 'Favoritar episódio');
    favorite.setAttribute('aria-pressed', String(active));
    favorite.addEventListener('click', () => {
      toggleFavorite({ ...episode, favoriteKind: 'episode', episode_id: episodeFavoriteId(episode) });
      syncSeriesFavoriteControls();
      renderEpisodes(state.seriesSeason);
    });
    actions.append(favorite);
    row.append(button, actions);
    return row;
  }));
  if (!episodes.length && state.favoriteEpisodesOnly) {
    const empty = document.createElement('p');
    empty.className = 'series-empty';
    empty.textContent = 'Nenhum episódio favoritado nesta temporada.';
    elements.episodeList.append(empty);
  }
}

function openSeriesEpisode(episode) {
  const series = state.activeSeries;
  if (!series || series.maintenance || episode.maintenance) return;
  const episodeTitle = episode.title || `Episódio ${episode.episode_num}`;
  if (elements.seriesDialog.open) elements.seriesDialog.close();
  stopPlayback(state.selected?.kind === 'series' && isPlayerFullscreen());
  state.selected = {
    ...episode,
    kind: 'series',
    name: series.name || episode.series_name || episodeTitle,
    cover: series.cover,
    plot: series.plot,
    seriesName: series.name || episode.series_name || 'Série',
    resumePosition: Math.max(0, Number(episode.position) || 0),
  };
  state.candidateIndex = 0;
  state.seriesSeason = String(episode.season || state.seriesSeason || '1');
  syncEpisodeNavigation();
  elements.video.controls = false;
  elements.video.classList.remove('live-controls-no-seek');
  elements.video.disablePictureInPicture = true;
  elements.mediaKind.textContent = 'SÉRIE';
  elements.modalTitle.textContent = state.selected.seriesName;
  renderMovieMetrics(null); syncMovieActions(null);
  elements.modalMeta.textContent = `Temporada ${episode.season} Episódio ${episode.episode_num}`;
  elements.modalSynopsis.hidden = false;
  elements.modalSynopsis.textContent = synopsisFrom(series);
  elements.modalImage.src = safeImage(series.cover) || './assets/media-placeholder.svg';
  elements.playerMessage.textContent = '';
  elements.mediaActions.hidden = true;
  elements.trailer.dataset.url = '';
  elements.trailer.hidden = true;
  elements.trailer.disabled = true;
  elements.trailer.classList.remove('has-trailer');
  elements.video.removeAttribute('src');
  elements.video.load();
  elements.video.hidden = true;
  elements.play.hidden = true;
  if (!elements.modal.open) elements.modal.showModal();
  void tryCandidate();
}

function orderedSeriesEpisodes() {
  return [...state.activeSeriesEpisodes].sort((left, right) => (Number(left.season) || 0) - (Number(right.season) || 0)
    || String(left.season || '').localeCompare(String(right.season || ''), 'pt-BR')
    || (Number(left.episode_num) || 0) - (Number(right.episode_num) || 0));
}

function syncEpisodeNavigation() {
  const visible = state.selected?.kind === 'series' && Boolean(state.activeSeries);
  const ordered = visible ? orderedSeriesEpisodes().filter(episode => !episode.maintenance) : [];
  const index = ordered.findIndex(episode => String(episode.stream_id || episode.id) === String(state.selected?.stream_id || state.selected?.id));
  elements.previousEpisode.hidden = !visible;
  elements.nextEpisode.hidden = !visible;
  elements.previousEpisode.disabled = index <= 0;
  elements.nextEpisode.disabled = index < 0 || index >= ordered.length - 1;
  if (state.extensionProgressToken && !elements.extensionPlayer.hidden) {
    elements.extensionPlayer.contentWindow?.postMessage({
      type: 'evotv-player-episode-navigation', token: state.extensionProgressToken,
      previousEnabled: visible && index > 0, nextEnabled: visible && index >= 0 && index < ordered.length - 1,
    }, '*');
  }
}

function seriesPlayerTime(seconds) {
  const value = Math.max(0, Math.floor(Number(seconds) || 0));
  const minutes = Math.floor(value / 60);
  const time = `${String(minutes % 60).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
  return minutes >= 60 ? `${Math.floor(minutes / 60)}:${time}` : `${minutes}:${String(value % 60).padStart(2, '0')}`;
}

function syncSeriesPlayerControls() {
  if (elements.seriesControls.hidden) return;
  const video = elements.video;
  const live = state.selected?.kind === 'live';
  const duration = Number.isFinite(video.duration) ? video.duration : 0;
  elements.seriesSeek.disabled = live || duration <= 0;
  elements.seriesSeek.value = duration > 0 ? String(Math.round(1000 * video.currentTime / duration)) : '0';
  elements.seriesTime.textContent = live ? 'AO VIVO' : `${seriesPlayerTime(video.currentTime)} / ${seriesPlayerTime(duration)}`;
  elements.seriesPlay.classList.toggle('is-playing', !video.paused);
  elements.seriesPlay.setAttribute('aria-label', video.paused ? 'Reproduzir' : 'Pausar');
  elements.seriesPlay.title = video.paused ? 'Reproduzir' : 'Pausar';
  elements.seriesControls.classList.toggle('is-paused', video.paused);
  elements.seriesMute.classList.toggle('is-muted', video.muted || video.volume === 0);
  elements.seriesMute.setAttribute('aria-label', video.muted || video.volume === 0 ? 'Ativar volume' : 'Silenciar');
  elements.seriesVolume.value = String(video.muted ? 0 : video.volume);
}
function configureNativePlayerControls(kind) {
  elements.playerToolbar.hidden = true;
  elements.seriesControls.hidden = false;
  elements.seriesSeek.hidden = kind === 'live';
  elements.openLiveScreen.hidden = kind !== 'live';
  elements.video.controls = false;
  syncEpisodeNavigation();
  syncLiveChannelNavigation();
  syncSeriesPlayerControls();
}

async function changeSeriesEpisode(offset, automatic = false) {
  const current = state.selected;
  const series = state.activeSeries;
  if (current?.kind !== 'series' || !series || !elements.modal.open) return;
  const attempt = state.playbackAttempt;
  let episodes = state.activeSeriesEpisodes;
  if (!episodes.length) {
    elements.playerMessage.textContent = 'Carregando episódios...';
    elements.playerMessage.classList.remove('visually-hidden');
    try { episodes = await loadSeriesEpisodes(series); }
    catch { episodes = []; }
  }
  if (state.selected !== current || state.activeSeries !== series || state.playbackAttempt !== attempt || !elements.modal.open) return;
  state.activeSeriesEpisodes = episodes;
  syncEpisodeNavigation();
  const ordered = orderedSeriesEpisodes().filter(episode => !episode.maintenance);
  const index = ordered.findIndex(episode => String(episode.stream_id || episode.id) === String(current.stream_id || current.id));
  if (index >= 0 && ordered[index + offset]) openSeriesEpisode(ordered[index + offset]);
  else if (automatic) {
    elements.playerMessage.textContent = index < 0 ? 'Não foi possível localizar o próximo episódio.' : 'Último episódio da série.';
    elements.playerMessage.classList.remove('visually-hidden');
  }
}

function playNextSeriesEpisode() { return changeSeriesEpisode(1, true); }

function closeSeriesDetails() {
  if (elements.seriesDialog.open) elements.seriesDialog.close();
  seriesEvotvMetricsRequest += 1;
  resetRatingUi('series');
  state.activeSeries = null;
  state.activeSeriesEpisodes = [];
  state.seriesSeason = '';
  state.favoriteEpisodesOnly = false;
  updateSeriesTrailerButton();
}

function stopPlayback(preserveFullscreen = false, preserveMovieSurface = false) {
  savePlaybackProgress(true);
  state.progressTracker = null;
  state.extensionProgressToken = '';
  state.playbackAttempt += 1; state.ticketController?.abort(); state.ticketController = null;
  state.screenPlaybackUrl = '';
  if (elements.playerToolbar) elements.playerToolbar.hidden = true;
  elements.seriesControls.hidden = true;
  if (!preserveFullscreen) {
    if (document.fullscreenElement && elements.playerSurface.contains(document.fullscreenElement)) {
      void document.exitFullscreen().catch(() => {});
    }
    elements.playerSurface.classList.remove('screen-maximized');
    syncPlayerFullscreenState();
  }
  elements.playerSurface.classList.remove('extension-playback-active');
  if (!preserveMovieSurface) elements.playerSurface.classList.remove('movie-preview-active');
  elements.playerSurface.classList.remove('live-navigation-available');
  elements.playerSurface.classList.remove('vertical-extra-screen');
  elements.playerSurface.classList.remove('native-series-player');
  elements.openLiveScreen.hidden = true;
  elements.maximizeScreen?.setAttribute('aria-pressed', 'false');
  elements.maximizeScreen?.setAttribute('aria-label', 'Maximizar ecrã');
  state.restoreModalAfterPictureInPicture = false;
  if (document.pictureInPictureElement === elements.video) {
    void document.exitPictureInPicture().catch(() => {});
  }
  if (state.mpegtsPlayer) {
    try { state.mpegtsPlayer.pause(); state.mpegtsPlayer.unload(); state.mpegtsPlayer.detachMediaElement(); state.mpegtsPlayer.destroy(); } catch { /* player already stopped */ }
    state.mpegtsPlayer = null;
  }
  if (state.hlsPlayer) {
    try { state.hlsPlayer.destroy(); } catch { /* player already stopped */ }
    state.hlsPlayer = null;
  }
  elements.video.pause(); elements.video.removeAttribute('src'); elements.video.load();
  elements.trailerPlayer.removeAttribute('src'); elements.trailerPlayer.hidden = true;
  elements.extensionPlayer.removeAttribute('src'); elements.extensionPlayer.hidden = true;
}

function progressMediaFor(item = state.selected) {
  if (!item || item.evo_extra_series) return null;
  const extraEpisode = item.evo_extra_episode === true && state.activeSeries?.evo_extra_series === true
    && state.activeSeries.sourceProvider === 'pixeldrain';
  if (item.evo_extra_episode && !extraEpisode) return null;
  const selectedKind = String(item.kind || '');
  const kind = selectedKind === 'series' ? 'series' : ['movie', 'show'].includes(selectedKind) ? 'movie' : '';
  if (!kind) return null;
  const mediaId = String(selectedKind === 'series'
    ? (item.stream_id ?? item.id ?? item.episode_id ?? '')
    : (item.stream_id ?? item.vod_id ?? item.id ?? ''));
  if (!(extraEpisode ? /^[a-z0-9-]{3,128}$/i.test(mediaId) : /^\d{1,20}$/.test(mediaId))) return null;
  const source = selectedKind === 'show' || item.evo_show_kind === 'movie' ? 'show' : kind;
  const homeId = kind === 'series' ? String(item.series_id || state.activeSeries?.series_id || mediaId) : mediaId;
  if (!(extraEpisode ? /^tmdb-\d{1,20}$/.test(homeId) : /^\d{1,20}$/.test(homeId))) return null;
  return {
    kind, mediaId, homeId,
    title: String(kind === 'series' ? (item.title || item.episodeTitle || item.name || '') : (item.name || item.title || '')).slice(0, 160),
    homeTitle: String(kind === 'series' ? (item.seriesName || state.activeSeries?.name || item.name || item.title || '') : (item.name || item.title || '')).slice(0, 160),
    poster: firstHomeImage(item.cover, item.stream_icon, item.poster, state.activeSeries?.cover).slice(0, 512),
    show: source === 'show',
    source,
  };
}

function ensureProgressTracker(item = state.selected) {
  const media = progressMediaFor(item);
  if (!media) { state.progressTracker = null; return null; }
  const key = playbackProgress.key(media);
  if (state.progressTracker?.key === key) return state.progressTracker;
  const resumePosition = Math.max(0, Number(item?.resumePosition) || 0);
  state.progressTracker = {
    key, media, position: 0, duration: 0, watchedMs: 0, watchTick: 0,
    lastProgressSave: 0, playCounted: false, resumePosition,
    resumeApplied: resumePosition <= 0,
  };
  return state.progressTracker;
}

function trackPlaybackProgress(update) {
  const tracker = state.progressTracker;
  if (!tracker || !tracker.resumeApplied) return;
  const position = Math.max(0, Number(update.time) || 0);
  const duration = Math.max(0, Number(update.duration) || tracker.duration || 0);
  tracker.position = position;
  tracker.duration = duration;
  const now = Date.now();
  if (update.state === 3) {
    if (tracker.watchTick) tracker.watchedMs += Math.max(0, Math.min(1000, now - tracker.watchTick));
    tracker.watchTick = now;
    if (!tracker.playCounted && tracker.watchedMs >= 3000) {
      tracker.playCounted = true;
      playbackProgress.played(tracker.media, position, duration);
    }
  } else tracker.watchTick = 0;
  if ((position > 0 || tracker.playCounted || update.state === 6)
    && (update.immediate || update.state === 6 || now - tracker.lastProgressSave >= 5000)) {
    tracker.lastProgressSave = now;
    playbackProgress.save(tracker.media, position, duration, { immediate: update.immediate === true || update.state === 6 });
  }
}

function savePlaybackProgress(immediate = false) {
  const tracker = state.progressTracker;
  if (!tracker || !tracker.resumeApplied) return;
  const extensionPlaying = Boolean(state.extensionProgressToken && !elements.extensionPlayer.hidden);
  const time = extensionPlaying ? tracker.position : Number(elements.video.currentTime || tracker.position || 0);
  const duration = extensionPlaying ? tracker.duration : Number(elements.video.duration || tracker.duration || 0);
  if (!(time > 0) && !tracker.playCounted) return;
  tracker.watchTick = 0;
  tracker.position = Math.max(0, time);
  tracker.duration = Math.max(0, duration);
  tracker.lastProgressSave = Date.now();
  playbackProgress.save(tracker.media, tracker.position, tracker.duration, { immediate });
  if (immediate) void playbackProgress.flushRemote();
}

function applyNativeResume() {
  const tracker = state.progressTracker;
  if (!tracker || tracker.resumeApplied) return;
  const duration = Number(elements.video.duration) || 0;
  try {
    elements.video.currentTime = duration > 0 ? Math.min(tracker.resumePosition, Math.max(0, duration - 1)) : tracker.resumePosition;
    tracker.position = Number(elements.video.currentTime) || tracker.resumePosition;
  } catch { tracker.position = tracker.resumePosition; }
  tracker.resumeApplied = true;
}

function handleExtensionProgressMessage(event) {
  const data = event.data;
  if (event.source !== elements.extensionPlayer.contentWindow
    || !state.extensionProgressToken || data?.token !== state.extensionProgressToken) return;
  if (data.type === 'evotv-player-ready') {
    syncEpisodeNavigation();
    syncLiveChannelNavigation();
    syncExtensionFullscreenState();
    return;
  }
  if (data.type === 'evotv-player-channel-step') {
    if (state.selected?.kind === 'live' && [-1, 1].includes(Number(data.direction))) void changeLiveChannel(Number(data.direction));
    return;
  }
  if (data.type === 'evotv-player-episode-step') {
    if (state.selected?.kind === 'series' && [-1, 1].includes(Number(data.direction))) void changeSeriesEpisode(Number(data.direction));
    return;
  }
  if (data.type === 'evotv-player-fullscreen-toggle') {
    void togglePlayerFullscreen();
    return;
  }
  if (data.type !== 'evotv-player-progress') return;
  if (data.event === 'loadedmetadata') {
    syncEpisodeNavigation();
    syncExtensionFullscreenState();
  }
  const tracker = ensureProgressTracker();
  if (!tracker) return;
  if (data.event === 'loadedmetadata' && !tracker.resumeApplied) {
    elements.extensionPlayer.contentWindow?.postMessage({
      type: 'evotv-player-seek', token: state.extensionProgressToken, position: tracker.resumePosition,
    }, '*');
    tracker.position = tracker.resumePosition;
    tracker.duration = Math.max(0, Number(data.duration) || 0);
    tracker.resumeApplied = true;
    return;
  }
  if (!tracker.resumeApplied) return;
  const states = { playing: 3, timeupdate: data.paused ? 2 : 3, pause: 2, ended: 6 };
  const playbackState = states[data.event];
  if (playbackState === undefined) return;
  trackPlaybackProgress({
    state: playbackState,
    time: data.time,
    duration: data.duration,
    immediate: data.event === 'ended',
  });
  if (data.event === 'ended' && state.selected?.kind === 'series') void playNextSeriesEpisode();
}

function bindMainVideoEvents(video) {
  const isCurrentVideo = (event) => event.currentTarget === elements.video;
  video.addEventListener('loadedmetadata', (event) => {
    if (!isCurrentVideo(event)) return;
    applyNativeResume();
    syncSeriesPlayerControls();
    trackPlaybackProgress({ state: video.paused ? 2 : 3, time: video.currentTime, duration: video.duration });
  });
  video.addEventListener('timeupdate', (event) => {
    if (!isCurrentVideo(event)) return;
    syncSeriesPlayerControls();
    trackPlaybackProgress({ state: video.paused ? 2 : 3, time: video.currentTime, duration: video.duration });
  });
  video.addEventListener('pause', (event) => {
    if (!isCurrentVideo(event)) return;
    syncSeriesPlayerControls();
    trackPlaybackProgress({ state: 2, time: video.currentTime, duration: video.duration });
  });
  video.addEventListener('ended', (event) => {
    if (!isCurrentVideo(event)) return;
    syncSeriesPlayerControls();
    trackPlaybackProgress({ state: 6, time: video.currentTime, duration: video.duration, immediate: true });
    if (state.selected?.kind === 'series') void playNextSeriesEpisode();
  });
  video.addEventListener('playing', (event) => {
    if (!isCurrentVideo(event)) return;
    syncSeriesPlayerControls();
    trackPlaybackProgress({ state: 3, time: video.currentTime, duration: video.duration });
    elements.playerMessage.textContent = '';
    elements.playerMessage.classList.add('visually-hidden');
    elements.play.hidden = true;
  });
  video.addEventListener('waiting', (event) => {
    if (!isCurrentVideo(event)) return;
    elements.playerMessage.textContent = '';
    elements.playerMessage.classList.add('visually-hidden');
  });
  video.addEventListener('stalled', (event) => {
    if (!isCurrentVideo(event) || state.selected?.kind !== 'live' || !state.mpegtsPlayer) return;
    elements.playerMessage.textContent = 'A transmissão parou de enviar dados. Verifique a conexão com o serviço de canais.';
    elements.playerMessage.classList.remove('visually-hidden');
  });
  video.addEventListener('error', (event) => {
    if (!isCurrentVideo(event)) return;
    if (state.selected?.evo_extra_episode && state.hlsPlayer) return;
    if (state.selected?.kind === 'live') {
      elements.playerMessage.textContent = 'A transmissão encontrou um erro. Tente trocar de canal e voltar para reconectar.';
      elements.playerMessage.classList.remove('visually-hidden');
      return;
    }
    if (state.selected?.kind === 'movie' && state.moviePlaybackRetries < 1) {
      state.moviePlaybackRetries += 1;
      elements.playerMessage.textContent = '';
      elements.playerMessage.classList.add('visually-hidden');
      window.setTimeout(() => {
        if (state.selected?.kind === 'movie') void tryCandidate();
      }, 750);
      return;
    }
    state.candidateIndex += 1;
    void tryCandidate();
  });
}

function stopOwnLiveScreen(id) {
  const entry = state.ownLiveScreens.get(id);
  if (!entry) return;
  entry.controller?.abort();
  if (entry.player) {
    try { entry.player.pause(); entry.player.unload(); entry.player.detachMediaElement(); entry.player.destroy(); } catch { /* player already stopped */ }
  }
  entry.video.pause(); entry.video.removeAttribute('src'); entry.video.load(); entry.frame.remove();
  state.ownLiveScreens.delete(id);
  elements.miniLiveDock.hidden = state.miniLivePlayers.size === 0 && state.ownLiveScreens.size === 0;
}

function stopAllOwnLiveScreens() {
  for (const id of state.ownLiveScreens.keys()) stopOwnLiveScreen(id);
}

function syncOwnScreenVolume(video, button, slider) {
  const muted = video.muted || video.volume === 0;
  button.setAttribute('aria-pressed', String(muted));
  button.setAttribute('aria-label', muted ? 'Ativar volume' : 'Silenciar');
  button.title = muted ? 'Ativar volume' : 'Silenciar';
  slider.value = String(muted ? 0 : video.volume);
}

function makeOwnScreenDraggable(frame, handle) {
  let drag = null;
  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || event.target.closest('button') || frame.classList.contains('own-live-screen-maximized')) return;
    const bounds = frame.getBoundingClientRect();
    frame.style.left = `${bounds.left}px`; frame.style.top = `${bounds.top}px`;
    frame.style.right = 'auto'; frame.style.bottom = 'auto';
    drag = { pointerId: event.pointerId, x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    handle.setPointerCapture(event.pointerId); event.preventDefault();
  });
  handle.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const maxLeft = Math.max(0, window.innerWidth - frame.offsetWidth);
    const maxTop = Math.max(0, window.innerHeight - frame.offsetHeight);
    frame.style.left = `${Math.max(0, Math.min(maxLeft, event.clientX - drag.x))}px`;
    frame.style.top = `${Math.max(0, Math.min(maxTop, event.clientY - drag.y))}px`;
  });
  const finish = (event) => {
    if (drag?.pointerId !== event.pointerId) return;
    drag = null;
    if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
  };
  handle.addEventListener('pointerup', finish); handle.addEventListener('pointercancel', finish);
}

function openLiveChannelFrame() {
  if (!state.selected || !state.session) return;
  const sourceSelection = state.selected;
  const sourcePlaybackAttempt = state.playbackAttempt;
  const sourceVideo = elements.video;
  const selected = { ...state.selected };
  const source = mediaCandidates(selected)[state.candidateIndex];
  if (!source) return;

  const id = ++state.nextOwnScreenId;
  const offset = Math.min((state.ownLiveScreens.size + state.miniLivePlayers.size) * 28, 140);
  const frame = document.createElement('section');
  frame.className = 'own-live-screen';
  frame.setAttribute('role', 'region');
  frame.setAttribute('aria-label', `Ecrã: ${selected.name || 'Canal ao vivo'}`);
  frame.style.right = `${16 + offset}px`; frame.style.bottom = `${16 + offset}px`;
  frame.style.width = `min(760px, calc(100vw - ${32 + offset}px))`;
  frame.style.zIndex = String(40 + id);

  const header = document.createElement('header'); header.className = 'own-live-screen-header';
  const logo = document.createElement('img'); logo.src = './assets/logo_evotv.png'; logo.alt = 'EVOTV';
  const title = document.createElement('strong'); title.textContent = selected.name || 'Canal ao vivo';
  const close = document.createElement('button'); close.className = 'own-live-screen-icon';
  close.type = 'button'; close.textContent = '×'; close.title = 'Fechar ecrã'; close.setAttribute('aria-label', 'Fechar ecrã');
  close.addEventListener('click', () => stopOwnLiveScreen(id));
  header.append(logo, title, close);

  const surface = document.createElement('div'); surface.className = 'own-live-screen-surface';
  const video = document.createElement('video'); video.className = 'own-live-screen-video';
  video.playsInline = true; video.controls = false; video.disablePictureInPicture = true;
  const status = document.createElement('p'); status.className = 'own-live-screen-status';
  status.textContent = 'Conectando ao canal…'; status.setAttribute('role', 'status');
  surface.append(video, status);

  const toolbar = document.createElement('footer'); toolbar.className = 'own-live-screen-toolbar';
  const volumeGroup = document.createElement('div'); volumeGroup.className = 'own-live-screen-volume';
  const volumeButton = document.createElement('button'); volumeButton.className = 'own-live-screen-icon';
  volumeButton.type = 'button'; volumeButton.setAttribute('aria-label', 'Silenciar'); volumeButton.title = 'Silenciar';
  volumeButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="own-volume-muted" d="M4 9v6h4l5 4V5L8 9H4zm12.5 3 3 3 1.5-1.5-3-3 3-3L19.5 6l-3 3-3-3L12 7.5l3 3-3 3 1.5 1.5 3-3z"/><path class="own-volume-on" d="M3 9v6h4l5 4V5L7 9H3zm12.5 3a3.5 3.5 0 0 0-2-3.16v6.31a3.5 3.5 0 0 0 2-3.15zm-2-8.46v2.06a7 7 0 0 1 0 12.8v2.06a9 9 0 0 0 0-16.92z"/></svg>';
  const volume = document.createElement('input'); volume.type = 'range'; volume.min = '0'; volume.max = '1'; volume.step = '0.02'; volume.value = '1';
  volume.setAttribute('aria-label', 'Volume do canal');
  volumeButton.addEventListener('click', () => {
    video.muted = !video.muted; if (!video.muted && video.volume === 0) video.volume = 0.6;
    syncOwnScreenVolume(video, volumeButton, volume);
  });
  volume.addEventListener('input', () => {
    video.volume = Number(volume.value); video.muted = video.volume === 0;
    syncOwnScreenVolume(video, volumeButton, volume);
  });
  video.addEventListener('volumechange', () => syncOwnScreenVolume(video, volumeButton, volume));
  volumeGroup.append(volumeButton, volume);

  const size = document.createElement('button'); size.className = 'own-live-screen-icon own-live-screen-size';
  size.type = 'button'; size.setAttribute('aria-label', 'Maximizar ecrã'); size.title = 'Maximizar ecrã';
  size.setAttribute('aria-pressed', 'false');
  size.innerHTML = '<svg class="own-maximize-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M4 9l6-6m10 6-6-6m6 12-6 6M4 15l6 6"/></svg><svg class="own-restore-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3H3v5m0-5 7 7M16 21h5v-5m0 5-7-7M21 8V3h-5m5 0-7 7M3 16v5h5m-5 0 7-7"/></svg>';
  size.addEventListener('click', () => {
    const bounds = frame.getBoundingClientRect();
    const maximized = frame.classList.toggle('own-live-screen-maximized');
    if (maximized) {
      frame.dataset.restoreLeft = String(bounds.left); frame.dataset.restoreTop = String(bounds.top);
      frame.dataset.restoreWidth = String(bounds.width); frame.dataset.restoreHeight = String(bounds.height);
    } else if (frame.dataset.restoreLeft) {
      frame.style.left = `${Math.max(0, Math.min(window.innerWidth - Number(frame.dataset.restoreWidth), Number(frame.dataset.restoreLeft)))}px`;
      frame.style.top = `${Math.max(0, Math.min(window.innerHeight - Number(frame.dataset.restoreHeight), Number(frame.dataset.restoreTop)))}px`;
      frame.style.right = 'auto'; frame.style.bottom = 'auto';
      frame.style.width = `${Number(frame.dataset.restoreWidth)}px`;
      frame.style.height = `${Number(frame.dataset.restoreHeight)}px`;
    }
    size.setAttribute('aria-pressed', String(maximized));
    size.setAttribute('aria-label', maximized ? 'Restaurar tamanho do ecrã' : 'Maximizar ecrã');
    size.title = maximized ? 'Restaurar tamanho do ecrã' : 'Maximizar ecrã';
  });
  toolbar.append(volumeGroup, size); frame.append(header, surface, toolbar);
  makeOwnScreenDraggable(frame, header);
  elements.miniLiveDock.append(frame); elements.miniLiveDock.hidden = false;
  syncOwnScreenVolume(video, volumeButton, volume);
  const entry = { frame, video, status, player: null, controller: new AbortController(), closedSource: false, volumeButton, volume };
  state.ownLiveScreens.set(id, entry);

  const closeSourceChannel = () => {
    if (entry.closedSource || state.selected !== sourceSelection
      || state.playbackAttempt !== sourcePlaybackAttempt || elements.video !== sourceVideo) return;
    entry.closedSource = true;
    if (document.pictureInPictureElement === sourceVideo) void document.exitPictureInPicture().catch(() => {});
    if (elements.modal.open) { state.preserveLiveOnModalClose = true; elements.modal.close(); }
    stopPlayback(); state.selected = null;
  };

  const ticketTimeout = window.setTimeout(() => entry.controller.abort(), TICKET_TIMEOUT_MS);
  void mediaTicket(source, entry.controller.signal).then((playbackUrl) => {
    if (!state.ownLiveScreens.has(id)) return;
    const mpegts = window.mpegts;
    if (!mpegts?.getFeatureList?.().mseLivePlayback) throw new Error('LIVE_MPEGTS_UNSUPPORTED');
    const isLive = selected.kind === 'live';
    const player = mpegts.createPlayer({ type: 'mpegts', isLive, cors: true, withCredentials: false, url: playbackUrl }, {
      enableWorker: false, enableStashBuffer: true, stashInitialSize: 384 * 1024,
      isLive, lazyLoad: false, liveBufferLatencyChasing: false, liveSync: false,
      autoCleanupSourceBuffer: true, autoCleanupMaxBackwardDuration: 120, autoCleanupMinBackwardDuration: 60,
    });
    entry.player = player;
    const restoreVolume = sourceVideo.volume; const restoreMuted = sourceVideo.muted;
    video.muted = true; syncOwnScreenVolume(video, volumeButton, volume);
    const started = () => {
      status.hidden = true; closeSourceChannel();
      video.volume = restoreVolume; video.muted = restoreMuted;
      syncOwnScreenVolume(video, volumeButton, volume);
    };
    video.addEventListener('playing', started, { once: true });
    player.on(mpegts.Events.MEDIA_INFO, () => { void video.play().catch(() => {}); });
    player.on(mpegts.Events.ERROR, (_type, detail) => {
      status.hidden = false; status.textContent = `O canal encontrou um erro${detail ? ` (${String(detail)})` : ''}.`;
    });
    player.attachMediaElement(video); player.load(); void video.play().catch(() => {});
  }).catch((error) => {
    if (!state.ownLiveScreens.has(id)) return;
    status.hidden = false; status.textContent = `NÃ£o foi possÃ­vel abrir o canal (${readableError(error)}).`;
  }).finally(() => window.clearTimeout(ticketTimeout));
}

function stopMiniLivePlayer(id) {
  const entry = state.miniLivePlayers.get(id);
  if (!entry) return;
  try { entry.player.pause(); entry.player.unload(); entry.player.detachMediaElement(); entry.player.destroy(); }
  catch { /* player already stopped */ }
  entry.video.pause(); entry.video.removeAttribute('src'); entry.video.load();
  entry.card.remove();
  state.miniLivePlayers.delete(id);
  elements.miniLiveDock.hidden = state.miniLivePlayers.size === 0 && state.ownLiveScreens.size === 0;
}

function stopAllMiniLivePlayers() {
  for (const id of state.miniLivePlayers.keys()) stopMiniLivePlayer(id);
}

function makeLivePlayerDraggable(card, handle) {
  let drag = null;
  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || event.target.closest('button')) return;
    const bounds = card.getBoundingClientRect();
    card.style.position = 'fixed';
    card.style.left = `${bounds.left}px`;
    card.style.top = `${bounds.top}px`;
    card.style.right = 'auto';
    card.style.bottom = 'auto';
    card.style.width = `min(420px, calc(100vw - 28px))`;
    card.style.zIndex = '21';
    drag = { pointerId: event.pointerId, x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    handle.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  handle.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const maxLeft = Math.max(0, window.innerWidth - card.offsetWidth);
    const maxTop = Math.max(0, window.innerHeight - card.offsetHeight);
    card.style.left = `${Math.max(0, Math.min(maxLeft, event.clientX - drag.x))}px`;
    card.style.top = `${Math.max(0, Math.min(maxTop, event.clientY - drag.y))}px`;
  });
  const finishDrag = (event) => {
    if (drag?.pointerId !== event.pointerId) return;
    drag = null;
    if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
  };
  handle.addEventListener('pointerup', finishDrag);
  handle.addEventListener('pointercancel', finishDrag);
}

function detachLivePlaybackToDock() {
  if (state.selected?.kind !== 'live' || !state.mpegtsPlayer) return;
  const id = ++state.nextMiniLivePlayerId;
  const video = elements.video;
  const card = document.createElement('section');
  card.className = 'live-mini-player';
  card.setAttribute('aria-label', `Canal minimizado: ${state.selected.name || 'Canal'}`);
  const position = state.miniLivePlayers.size;
  const offset = Math.min(position * 34, Math.max(0, window.innerHeight - 320));
  card.style.position = 'fixed';
  card.style.right = `${14 + Math.min(offset, Math.max(0, window.innerWidth - 460))}px`;
  card.style.bottom = `${14 + offset}px`;
  card.style.width = 'min(420px, calc(100vw - 28px))';
  card.style.zIndex = String(21 + position);
  const header = document.createElement('header');
  header.className = 'live-mini-player-header';
  const title = document.createElement('strong');
  title.textContent = state.selected.name || 'Canal ao vivo';
  const actions = document.createElement('div');
  actions.className = 'live-mini-player-actions';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'live-mini-player-close';
  close.textContent = '×';
  close.setAttribute('aria-label', `Parar ${state.selected.name || 'canal'}`);
  close.addEventListener('click', () => stopMiniLivePlayer(id));
  actions.append(close);
  header.append(title, actions);
  makeLivePlayerDraggable(card, header);
  const surface = document.createElement('div');
  surface.className = 'live-mini-player-surface';
  card.append(header, surface);

  const replacement = document.createElement('video');
  replacement.id = 'media-player';
  replacement.controls = false;
  replacement.playsInline = true;
  replacement.hidden = true;
  video.id = '';
  video.classList.add('live-mini-player-video');
  video.hidden = false;
  video.controls = true;
  video.disablePictureInPicture = true;
  video.replaceWith(replacement);
  surface.append(video);
  elements.video = replacement;
  bindMainVideoEvents(replacement);

  elements.miniLiveDock.append(card);
  elements.miniLiveDock.hidden = false;
  state.miniLivePlayers.set(id, { player: state.mpegtsPlayer, video, card });
  state.mpegtsPlayer = null;
  if (elements.modal.open) {
    state.preserveLiveOnModalClose = true;
    elements.modal.close();
  }
}

async function mediaTicket(source, signal, download = false, contentItem = state.selected) {
  if (location.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(location.hostname)) {
    throw new Error('HTTPS_REQUIRED');
  }
  if (contentItem?.evo_extra_episode && /^extra:[a-z0-9-]{3,160}$/i.test(String(source))) {
    return api.extraStreamUrl(
      state.auth,
      state.session,
      String(source).slice('extra:'.length),
      String(contentItem.series_id || state.activeSeries?.series_id || ''),
      download,
    );
  }
  const liveMatch = /^live:(\d{1,20})$/.exec(String(source));
  const movieMatch = /^movie:(\d{1,20})$/.exec(String(source));
  const seriesMatch = /^series:(\d{1,20}):(\d{1,20})$/.exec(String(source));
  const customShowPartMatch = /^show:(S\d{5,20}):(S\d{5,20}-\d{1,4})$/i.exec(String(source));
  const showMatch = /^show:(\d{1,20})$/.exec(String(source));
  if (customShowPartMatch) throw new Error('SHOW_PART_UNAVAILABLE');

  let kind = '';
  let id = '';
  let seriesId = '';
  if (seriesMatch) {
    kind = 'series'; seriesId = seriesMatch[1]; id = seriesMatch[2];
  } else if (movieMatch) {
    kind = 'movie'; id = movieMatch[1];
  } else if (liveMatch) {
    kind = 'live'; id = liveMatch[1];
  } else if (showMatch) {
    kind = contentItem?.evo_show_kind === 'movie' ? 'movie' : 'live'; id = showMatch[1];
  }
  if (!kind || !/^\d{1,20}$/.test(id)) throw new Error('CONTENT_INVALID');

  const extension = String(contentItem?.container_extension || (kind === 'live' ? 'ts' : 'mp4'))
    .replace(/[^a-z0-9]/gi, '').slice(0, 8) || (kind === 'live' ? 'ts' : 'mp4');
  const idToken = await api.currentToken(state.auth);
  const data = await postBackendJson('/api/stream-ticket', idToken, {
    kind,
    id,
    extension,
    transport: 'edge',
    ...(seriesId ? { seriesId } : {}),
    ...(download ? { purpose: 'download', ...(contentItem?.kind === 'show' ? { mediaType: 'show' } : {}) } : {}),
  }, signal);
  const authorizedUrl = new URL(String(data?.url || ''));
  if (data?.transport !== 'edge' || authorizedUrl.protocol !== 'https:' || authorizedUrl.origin !== MEDIA_BACKEND_URL
    || !authorizedUrl.pathname.startsWith('/open-stream/') || authorizedUrl.search || authorizedUrl.hash) {
    throw new Error('INVALID_PLAYBACK_URL');
  }
  const playbackUrl = new URL(authorizedUrl.pathname, MEDIA_PROXY_ORIGIN);
  return playbackUrl.href;
}

function linkBridgeRequestId(prefix) {
  const random = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `${prefix}-${random}`.slice(0, 80);
}

function linkBridgeVariantOf(message) {
  const variant = String(message?.bridgeVariant || '').trim().toLowerCase();
  if (!variant || variant === 'chrome') return 'chrome';
  return '';
}

function linkBridgeMessage(type, requestId, payload, signal, timeoutMs) {
  return new Promise((resolve, reject) => {
    let timeoutId = 0;
    const cleanup = () => {
      window.clearTimeout(timeoutId);
      window.removeEventListener('message', onMessage);
      signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      cleanup();
      reject(new DOMException('A operacao foi cancelada.', 'AbortError'));
    };
    const onMessage = (event) => {
      if (event.source !== window || event.origin !== location.origin
        || event.data?.type !== type || event.data.requestId !== requestId
        || linkBridgeVariantOf(event.data) !== LINK_BRIDGE_VARIANT) return;
      cleanup();
      resolve(event.data);
    };
    if (signal?.aborted) {
      onAbort();
      return;
    }
    window.addEventListener('message', onMessage);
    signal?.addEventListener('abort', onAbort, { once: true });
    timeoutId = window.setTimeout(() => {
      cleanup();
      reject(new Error('LINK_BRIDGE_TIMEOUT'));
    }, timeoutMs);
    window.postMessage(payload, location.origin);
  });
}

async function linkBridgeStatus(signal) {
  const requestId = linkBridgeRequestId('probe');
  try {
    const response = await linkBridgeMessage('evotv-link-bridge-ready', requestId, {
      type: 'evotv-link-bridge-probe', requestId,
    }, signal, LINK_BRIDGE_PROBE_TIMEOUT_MS);
    if (response?.error === 'PLAYER_ASSET_UNAVAILABLE') throw new Error('PLAYER_ASSET_UNAVAILABLE');
    if (response.runtimeAvailable !== true) return { runtimeAvailable: false, extensionVersion: '', variant: LINK_BRIDGE_VARIANT };
    const extensionVersion = String(response.extensionVersion || '').trim();
    return { runtimeAvailable: true, extensionVersion, variant: linkBridgeVariantOf(response) };
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    if (['EXTENSION_CONTEXT_INVALID', 'PLAYER_ASSET_UNAVAILABLE'].includes(String(error?.message || ''))) throw error;
    return { runtimeAvailable: false, extensionVersion: '', variant: LINK_BRIDGE_VARIANT };
  }
}

async function linkBridgeAvailable(signal) {
  return (await linkBridgeStatus(signal)).runtimeAvailable;
}

async function linkBridgePlaybackPublicKey() {
  if (!await linkBridgeAvailable()) return '';
  const requestId = linkBridgeRequestId('key');
  const response = await linkBridgeMessage('evotv-link-bridge-key-response', requestId, {
    type: 'evotv-link-bridge-key-request', requestId,
  }, undefined, LINK_BRIDGE_CONTROL_TIMEOUT_MS);
  if (!response?.ok) throw new Error(String(response?.error || 'PLAYBACK_KEY_FAILED'));
  const publicKey = String(response.publicKey || '');
  if (publicKey.length < 300 || publicKey.length > 1500 || !/^[A-Za-z0-9+/=]+$/.test(publicKey)) {
    throw new Error('PLAYBACK_KEY_INVALID');
  }
  return publicKey;
}

async function installLinkBridgePlaybackGrant(grant, profile) {
  const requestId = linkBridgeRequestId('grant');
  const response = await linkBridgeMessage('evotv-link-bridge-grant-response', requestId, {
    type: 'evotv-link-bridge-grant-request', requestId, grant, profile,
  }, undefined, LINK_BRIDGE_CONTROL_TIMEOUT_MS);
  if (!response?.ok || Number(response.profile) !== Number(profile)) {
    throw new Error(String(response?.error || 'PLAYBACK_GRANT_INVALID'));
  }
}

async function openMediaWithLinkBridge(source, signal, contentItem = state.selected) {
  // Conteúdo extra próprio usa o ticket de streaming do PWA; nunca passa pela extensão IPTV.
  if (contentItem?.evo_extra_episode) return '';
  const directMatch = /^(movie|live):(\d{1,20})$/.exec(String(source));
  const seriesMatch = /^series:\d{1,20}:(\d{1,20})$/.exec(String(source));
  const showMatch = /^show:(\d{1,20})$/.exec(String(source));
  if ((!directMatch && !seriesMatch && !showMatch) || !await linkBridgeAvailable(signal)) return '';
  const mediaKind = showMatch ? 'show' : seriesMatch ? 'series' : directMatch[1];
  const mediaId = showMatch ? showMatch[1] : seriesMatch ? seriesMatch[1] : directMatch[2];
  const providerKind = mediaKind === 'show'
    ? (contentItem?.evo_show_kind === 'movie' ? 'movie' : 'live') : mediaKind;
  const defaultExtension = providerKind === 'live' ? 'ts' : 'mp4';
  const requestedExtension = String(contentItem?.container_extension || defaultExtension)
    .trim().toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) || defaultExtension;
  let response;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const requestId = linkBridgeRequestId(mediaKind);
    response = await linkBridgeMessage(`evotv-resolved-${mediaKind}-url`, requestId, {
      type: `evotv-resolve-${mediaKind}-url`, requestId, mediaId,
      mediaExtension: requestedExtension, providerKind, openPlayer: true,
    }, signal, LINK_BRIDGE_REQUEST_TIMEOUT_MS);
    if (response?.ok || response?.error !== 'PROVIDER_TIMEOUT' || attempt === 2) break;
    await new Promise(resolve => window.setTimeout(resolve, 750 * (attempt + 1)));
    if (signal?.aborted) throw new DOMException('A operacao foi cancelada.', 'AbortError');
  }
  if (!response?.ok) {
    const failure = new Error(String(response?.error || 'LINK_BRIDGE_FAILED'));
    failure.code = String(response?.error || 'LINK_BRIDGE_FAILED');
    throw failure;
  }
  if (response.mediaKind !== mediaKind || String(response.mediaId || '') !== mediaId
    || !/^[a-z0-9]{2,8}$/.test(String(response.mediaExtension || ''))
    || response.playerReady !== true
    || !/^[a-f0-9]{32}$/.test(String(response.playerToken || ''))) {
    throw new Error('LINK_BRIDGE_PLAYER_INVALID');
  }
  let playerUrl;
  try { playerUrl = new URL(String(response.playerUrl || '')); }
  catch { throw new Error('LINK_BRIDGE_PLAYER_INVALID'); }
  const validExtensionOrigin = playerUrl.protocol === 'chrome-extension:' && /^[a-p]{32}$/.test(playerUrl.hostname);
  if (!validExtensionOrigin
    || playerUrl.pathname !== '/player.html' || playerUrl.search
    || playerUrl.hash !== `#${response.playerToken}`) throw new Error('LINK_BRIDGE_PLAYER_INVALID');
  return { url: playerUrl.href, token: String(response.playerToken) };
}

function createLivePlayer(playbackUrl, attempt, isLive = true) {
  const mpegts = window.mpegts;
  if (!mpegts?.getFeatureList?.().mseLivePlayback) throw new Error('LIVE_MPEGTS_UNSUPPORTED');
  if (mpegts.LoggingControl) mpegts.LoggingControl.enableAll = false;
  const player = mpegts.createPlayer({
    type: 'mpegts',
    isLive,
    cors: true,
    withCredentials: false,
    url: playbackUrl,
  }, {
    enableWorker: false,
    enableStashBuffer: true,
    stashInitialSize: 384 * 1024,
    isLive,
    lazyLoad: false,
    liveBufferLatencyChasing: false,
    liveSync: false,
    autoCleanupSourceBuffer: true,
    autoCleanupMaxBackwardDuration: 120,
    autoCleanupMinBackwardDuration: 60,
  });
  state.mpegtsPlayer = player;
  const video = elements.video;
  let pausedByUser = false;
  let hasStartedPlayback = false;
  video.addEventListener('pause', () => {
    if (hasStartedPlayback) pausedByUser = true;
  });
  video.addEventListener('play', () => { hasStartedPlayback = true; pausedByUser = false; });
  const startPlayback = () => {
    if (attempt !== state.playbackAttempt || pausedByUser || (hasStartedPlayback && video.paused)) return;
    if (pausedByUser) return;
    void video.play().catch((error) => {
      if (attempt !== state.playbackAttempt) return;
      if (error?.name === 'NotAllowedError') {
        elements.playerMessage.textContent = '';
        elements.playerMessage.classList.add('visually-hidden');
        return;
      }
      elements.playerMessage.textContent = isLive
        ? 'Não foi possível iniciar a reprodução do canal neste navegador.'
        : 'Não foi possível iniciar a reprodução do show neste navegador.';
      elements.playerMessage.classList.remove('visually-hidden');
    });
  };
  player.on(mpegts.Events.MEDIA_INFO, startPlayback);
  player.on(mpegts.Events.ERROR, (type, detail) => {
    if (attempt !== state.playbackAttempt) return;
    elements.playerMessage.classList.remove('visually-hidden');
    const mediaLabel = state.selected?.kind === 'show' ? 'O show' : 'A transmissao do canal';
    elements.playerMessage.textContent = `${mediaLabel} encontrou um erro (${String(type || 'desconhecido')}${detail ? `: ${String(detail)}` : ''}).`;
  });
  player.attachMediaElement(elements.video);
  player.load();
  startPlayback();
  return player;
}

async function tryCandidate() {
  if (!state.selected || !state.session || state.selected.maintenance === true) return;
  const preserveMovieSurface = state.selected.kind === 'movie' && elements.playerSurface.classList.contains('movie-preview-active');
  const preserveFullscreen = preserveMovieSurface || (state.selected.kind === 'series' && isPlayerFullscreen());
  stopPlayback(preserveFullscreen, preserveMovieSurface);
  const attempt = state.playbackAttempt;
  syncEpisodeNavigation();
  ensureProgressTracker();
  if (state.selected.kind === 'live') {
    elements.playerSurface.classList.add('live-navigation-available');
    elements.playerToolbar.hidden = true;
  }
  const source = mediaCandidates(state.selected)[state.candidateIndex];
  if (!source) {
    elements.playerMessage.classList.remove('visually-hidden');
    elements.playerMessage.textContent = 'Nenhum dos endereços disponíveis respondeu neste navegador.';
    if (state.selected.kind === 'show') {
      elements.playerMessage.textContent = 'A grava\u00e7\u00e3o n\u00e3o p\u00f4de ser carregada. Verifique o link .ts do show no backend.';
    }
    elements.video.hidden = true; elements.play.hidden = state.selected.kind === 'live'; return;
  }
  elements.playerMessage.textContent = ''; elements.play.hidden = true;
  const controller = new AbortController(); state.ticketController = controller;
  const ticketTimeout = ['movie', 'live', 'series', 'show'].includes(state.selected.kind) ? MOVIE_TICKET_TIMEOUT_MS : TICKET_TIMEOUT_MS;
  const timer = window.setTimeout(() => controller.abort(), ticketTimeout);
  try {
    const extensionPlayback = ['movie', 'live', 'series', 'show'].includes(state.selected.kind)
      ? await openMediaWithLinkBridge(source, controller.signal, state.selected) : '';
    if (extensionPlayback) {
      if (attempt !== state.playbackAttempt || !state.session) return;
      state.ticketController = null;
      state.screenPlaybackUrl = '';
      if (extensionPlayback.external) {
        state.extensionProgressToken = '';
        elements.playerSurface.classList.remove('extension-playback-active');
        elements.playerToolbar.hidden = true;
        elements.video.hidden = true;
        elements.trailerPlayer.hidden = true;
        elements.extensionPlayer.removeAttribute('src');
        elements.extensionPlayer.hidden = true;
        elements.openLiveScreen.hidden = true;
        elements.play.hidden = true;
        elements.playerMessage.textContent = 'A reprodução foi aberta pelo EVOTV Link Bridge.';
        elements.playerMessage.classList.remove('visually-hidden');
        return;
      }
      state.extensionProgressToken = extensionPlayback.token;
      elements.playerSurface.classList.add('extension-playback-active');
      elements.playerToolbar.hidden = true;
      elements.seriesControls.hidden = true;
      elements.video.hidden = true;
      elements.trailerPlayer.hidden = true;
      elements.extensionPlayer.src = extensionPlayback.url;
      elements.extensionPlayer.hidden = false;
      elements.openLiveScreen.hidden = true;
      elements.play.hidden = state.selected.kind === 'live';
      elements.playerMessage.textContent = '';
      elements.playerMessage.classList.add('visually-hidden');
      return;
    }
    elements.playerSurface.classList.remove('extension-playback-active');
    const playbackUrl = await mediaTicket(source, controller.signal);
    if (attempt !== state.playbackAttempt || !state.session) return;
    state.screenPlaybackUrl = playbackUrl;
    const verticalExtra = Boolean(state.selected.evo_vertical_extra);
    elements.openLiveScreen.hidden = verticalExtra || state.selected.kind !== 'live';
    elements.playerSurface.classList.toggle('vertical-extra-screen', verticalExtra);
    elements.playerSurface.classList.toggle('native-series-player', state.selected.kind === 'series' && !verticalExtra);
    elements.playerToolbar.hidden = true;
    elements.seriesControls.hidden = false;
    state.ticketController = null; elements.playerMessage.textContent = ''; elements.playerMessage.classList.add('visually-hidden');
    elements.video.crossOrigin = 'anonymous';
    elements.video.hidden = false;
    if (state.selected.kind === 'movie') {
      elements.playerSurface.tabIndex = -1;
      elements.playerSurface.focus({ preventScroll: true });
    }
    configureNativePlayerControls(state.selected.kind);
    if (state.selected.kind === 'live') {
      elements.video.classList.add('live-controls-no-seek');
      createLivePlayer(playbackUrl, attempt, true);
    } else if (state.selected.kind === 'show') {
      const transportStream = /\.(?:ts|mpegts)$/i.test(new URL(playbackUrl).pathname);
      if (transportStream) {
        createLivePlayer(playbackUrl, attempt, false);
      } else {
        // The .ts channel entrypoint can redirect to a recorded MP4. The
        // ticket now points at that final file so the native player can seek.
        elements.video.src = playbackUrl;
        elements.video.load(); void playShowVideo(attempt);
      }
    } else {
      if (state.selected.evo_extra_episode && String(state.selected.container_extension || '').toLowerCase() === 'm3u8' && window.Hls?.isSupported?.()
        && !elements.video.canPlayType('application/vnd.apple.mpegurl')) {
        const player = new window.Hls({ enableWorker: false, lowLatencyMode: false });
        state.hlsPlayer = player;
        player.attachMedia(elements.video);
        player.on(window.Hls.Events.MEDIA_ATTACHED, () => player.loadSource(playbackUrl));
        player.on(window.Hls.Events.MANIFEST_PARSED, () => {
          if (attempt === state.playbackAttempt) void elements.video.play().catch(() => {});
        });
        player.on(window.Hls.Events.ERROR, (_event, data) => {
          if (attempt !== state.playbackAttempt || !data?.fatal) return;
          const responseStatus = Number(data.response?.code || data.response?.status || 0);
          elements.playerMessage.textContent = responseStatus === 409
            ? 'A sessão deste perfil foi substituída ou atualizada. Entre novamente no perfil e tente reproduzir a mininovela.'
            : `A mininovela encontrou um erro ao carregar o episódio (${String(data.type || 'HLS')}).`;
          elements.playerMessage.classList.remove('visually-hidden');
        });
      } else {
        elements.video.src = playbackUrl;
        elements.video.load(); void elements.video.play().catch(() => {});
      }
      syncSeriesPlayerControls();
    }
  } catch (error) {
    if (attempt !== state.playbackAttempt) return;
    state.ticketController = null; state.screenPlaybackUrl = ''; elements.playerToolbar.hidden = true; elements.seriesControls.hidden = true; elements.video.hidden = true; elements.play.hidden = state.selected.kind === 'live';
    const aborted = error instanceof DOMException && error.name === 'AbortError';
    elements.playerMessage.classList.remove('visually-hidden');
    elements.playerMessage.textContent = aborted ? 'O serviço demorou para responder. Tente novamente.'
      : `Não foi possível preparar esta mídia (${readableError(error)}).`;
  } finally { window.clearTimeout(timer); }
}

async function playShowVideo(attempt = state.playbackAttempt) {
  try {
    await elements.video.play();
    if (attempt !== state.playbackAttempt) return;
    elements.playerMessage.textContent = '';
    elements.playerMessage.classList.add('visually-hidden');
    elements.play.hidden = true;
  } catch (error) {
    if (attempt !== state.playbackAttempt) return;
    elements.play.hidden = false;
    if (error?.name === 'NotAllowedError') {
      elements.playerMessage.textContent = '';
      elements.playerMessage.classList.add('visually-hidden');
    } else {
      elements.playerMessage.textContent = 'Não foi possível iniciar a reprodução do show.';
      elements.playerMessage.classList.remove('visually-hidden');
    }
  }
}


function renderProfiles() {
  elements.profileGrid.replaceChildren();
  elements.profileUser.textContent = `${state.account.screens} ${state.account.screens === 1 ? 'perfil disponível' : 'perfis disponíveis'}`;
  for (let profile = 1; profile <= state.account.screens; profile += 1) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'profile-card';
    button.innerHTML = '<span class="profile-avatar"><svg class="profile-avatar-fallback" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0-2a3 3 0 1 1 0-6 3 3 0 0 1 0 6Zm0 3c-5 0-8 2.5-8 5v3h16v-3c0-2.5-3-5-8-5Zm-6 5c0-.92 1.9-3 6-3s6 2.08 6 3v1H6v-1Z"/></svg><img class="profile-avatar-photo" alt="" hidden></span><strong></strong><small></small>';
    const photo = button.querySelector('.profile-avatar-photo');
    const fallback = button.querySelector('.profile-avatar-fallback');
    const avatar = profileAvatarFor(profile);
    if (avatar) {
      photo.src = profileAvatarDisplayUrl(avatar); photo.alt = 'Foto de ' + profileName(profile); photo.hidden = false; fallback.hidden = true;
      photo.onerror = () => {
        if (avatar.startsWith('https://i.ibb.co/') && photo.src !== avatar) { photo.src = avatar; return; }
        const localAvatar = localProfileAvatar(profile);
        if (localAvatar && photo.src !== localAvatar) { photo.src = localAvatar; return; }
        photo.hidden = true; photo.removeAttribute('src'); fallback.hidden = false;
      };
    }
    button.querySelector('strong').textContent = profileName(profile); button.querySelector('small').textContent = `Perfil ${profile}`;
    button.addEventListener('click', () => { void requestProfilePin(profile); }); elements.profileGrid.append(button);
  }
}

function showProfilePinDialog(profile, message = '', rememberedPin = '') {
  state.pendingProfile = profile; elements.profilePin.value = rememberedPin; elements.profilePinError.textContent = message;
  elements.rememberProfilePin.checked = true;
  elements.profilePinTitle.textContent = `Entrar em ${profileName(profile)}`; elements.profilePinDialog.showModal(); elements.profilePin.focus();
}

function resumeProfilePinDialog(message = '') {
  elements.profilePinError.textContent = message;
  if (!elements.profilePinDialog.open) elements.profilePinDialog.showModal();
  elements.profilePin.focus();
}

async function requestProfilePin(profile) {
  if (state.busy) return;
  state.pendingProfile = profile; setBusy(true); elements.profileError.textContent = 'Abrindo perfil protegido…';
  const rememberedPin = await readProfilePin(state.auth?.login, profile).catch(() => '');
  setBusy(false); elements.profileError.textContent = '';
  showProfilePinDialog(profile, '', rememberedPin);
}

async function selectProfileWithPin(profile, pin, rememberPin, fromVault = false) {
  if (state.busy || !state.auth || !profile) return;
  setBusy(true); showProfileLoading(); elements.profilePinError.textContent = ''; elements.profileError.textContent = 'Conectando ao perfil…';
  try {
    let playbackPublicKey = '';
    let bridgeSetupError = null;
    if (!state.account?.billingRestricted) {
      try { playbackPublicKey = await linkBridgePlaybackPublicKey(); }
      catch (error) { bridgeSetupError = error; }
    }
    let selected;
    try { selected = await api.selectProfile(state.auth, profile, pin, playbackPublicKey); }
    catch (error) {
      if (!playbackPublicKey || String(error?.code || '') !== 'PLAYBACK_KEY_INVALID') throw error;
      bridgeSetupError = error;
      playbackPublicKey = '';
      selected = await api.selectProfile(state.auth, profile, pin);
    }
    const { playbackGrant, ...profileSession } = selected;
    state.session = profileSession;
    playbackProgress.select(accountFingerprint(state.auth.login), profile);
    if (!state.session.billingRestricted) await playbackProgress.syncRemote();
    if (!Array.isArray(state.account.profileAvatars)) state.account.profileAvatars = [];
    state.account.profileAvatars[Number(profile) - 1] = safeProfileAvatar(state.session.avatarUrl);
    if (playbackPublicKey) {
      try {
        if (!playbackGrant) throw new Error('PLAYBACK_GRANT_MISSING');
        await installLinkBridgePlaybackGrant(playbackGrant, profile);
      } catch (error) { bridgeSetupError = error; }
    }
    state.account.accountType = state.session.accountType || state.account.accountType;
    state.catalog = null; state.catalogLoad = null; state.catalogWarmup = null; state.categories = [];
    state.seriesCatalog = null; clearSeriesCatalogCache();
    loadFavorites();
    loadLiveFavorites();
    await syncProfileFavorites();
    if (rememberPin) {
      try { await saveProfilePin(state.auth.login, profile, pin); }
      catch { notice('O perfil foi aberto, mas este aparelho não disponibilizou o cofre protegido para o PIN.'); }
    }
    else await deleteProfilePin(state.auth.login, profile).catch(() => {});
    await persistAuthOnDevice();
    state.pendingProfile = 0; elements.profilePin.value = '';
    if (elements.profilePinDialog.open) elements.profilePinDialog.close();
    updateSessionUi();
    if (state.session.billingRestricted) {
      setHomeLayout(false);
      elements.heading.textContent = 'Pagamento pendente';
      elements.status.textContent = 'Regularize a assinatura pelo Sistema de Pagamento no menu do avatar.';
      elements.status.parentElement.hidden = false;
      elements.grid.replaceChildren();
      const paymentButton = document.createElement('button');
      paymentButton.type = 'button'; paymentButton.className = 'payment-cta';
      paymentButton.textContent = 'Abrir Sistema de Pagamento';
      paymentButton.addEventListener('click', () => { void openPaymentDialog(); });
      elements.grid.append(paymentButton);
      showScreen('app'); hideProfileLoading(); startSessionWatcher();
      void openPaymentDialog();
      return;
    }
    const homeReady = await enterHomeView();
    if (!state.session) throw new Error('A sess\u00e3o do perfil foi encerrada durante o carregamento da Home.');
    showScreen('app'); hideProfileLoading(); startSessionWatcher();
    if (!homeReady) notice('O perfil foi aberto, mas alguns dados da Home ainda n\u00e3o puderam ser carregados. Tente abrir a Home novamente.');
    if (bridgeSetupError) notice(`Perfil aberto. A configuração automática da ponte não foi concluída: ${readableError(bridgeSetupError)}`);
    void prefetchProviderMovieSeries(state.auth, state.session);
  } catch (error) {
    state.session = null;
    if (error?.code === 'LOGIN_EXPIRED') {
      window.setTimeout(() => { void expireLogin(); }, 0);
      return;
    }
    if (fromVault) {
      await deleteProfilePin(state.auth.login, profile).catch(() => {});
      showProfilePinDialog(profile, 'O PIN salvo não é mais válido. Digite o PIN atual.');
    } else resumeProfilePinDialog(readableError(error));
  } finally { hideProfileLoading(); elements.profileError.textContent = ''; setBusy(false); }
}

function updateSessionUi() {
  const principal = state.session?.profile === 1;
  const activeProfileName = state.session ? profileName(state.session.profile) : 'Perfil';
  const accountType = String(state.session?.accountType || state.account?.accountType || 'STANDARD').toUpperCase();
  elements.accountMenuProfileName.textContent = activeProfileName;
  elements.sidebarProfileName.textContent = activeProfileName;
  elements.accountType.textContent = accountType;
  elements.accountMenuType.textContent = accountType;
  elements.accountType.classList.toggle('premium', accountType === 'PREMIUM');
  elements.accountMenuType.classList.toggle('premium', accountType === 'PREMIUM');
  renderProfileAvatar(profileAvatarFor(state.session?.profile));
  elements.profileSettingsButton.hidden = !principal; elements.parentalSettingsButton.hidden = !principal;
  elements.paymentSystem.hidden = !principal;
  document.body.classList.toggle('payment-restricted', state.session?.billingRestricted === true);
  const hiddenAdults = !state.session?.adultVisible || state.session?.parental?.adultMode === 'hidden';
  elements.adultNav.hidden = hiddenAdults;
  if (hiddenAdults) setAdultMenuExpanded(false);
}

function startSessionWatcher(delay = 0) {
  stopSessionWatcher();
  if (!state.auth || !state.session) return;
  startProfileHeartbeat();
  const auth = state.auth;
  const session = state.session;
  const connect = () => {
    if (state.auth !== auth || state.session !== session) return;
    const controller = new AbortController(); state.sessionWatcher = controller;
    api.watchSession(auth, session, controller.signal).then((ended) => {
      if (controller.signal.aborted || state.session !== session) return;
      if (ended) {
        if (ended.code === 'LOGIN_EXPIRED') { void expireLogin(); return; }
        endLocalProfile(); showScreen('profiles'); renderProfiles(); elements.profileError.textContent = `${ended.message} Selecione o perfil para continuar.`;
        return;
      }
      startSessionWatcher(3_000);
    }).catch((error) => {
      if (controller.signal.aborted || state.session !== session) return;
      if (error instanceof DOMException && error.name === 'AbortError') return;
      startSessionWatcher(3_000);
    });
  };
  if (delay > 0) state.sessionWatcherRetry = window.setTimeout(connect, delay);
  else connect();
}

let profileHeartbeatTimer = 0;
let profileHeartbeatSession = null;
function stopProfileHeartbeat() {
  window.clearTimeout(profileHeartbeatTimer);
  profileHeartbeatTimer = 0;
  profileHeartbeatSession = null;
}
function startProfileHeartbeat() {
  if (!state.auth || !state.session || profileHeartbeatSession === state.session) return;
  stopProfileHeartbeat();
  const auth = state.auth, session = state.session;
  profileHeartbeatSession = session;
  const send = async () => {
    if (state.auth !== auth || state.session !== session) return;
    await api.heartbeatSession(auth, session).catch(() => {});
    if (state.auth === auth && state.session === session) profileHeartbeatTimer = window.setTimeout(send, 20_000);
  };
  profileHeartbeatTimer = window.setTimeout(send, 20_000);
}

function stopSessionWatcher() {
  state.sessionWatcher?.abort(); state.sessionWatcher = null;
  window.clearTimeout(state.sessionWatcherRetry); state.sessionWatcherRetry = 0;
}

function endLocalProfile() {
  stopProfileHeartbeat();
  stopSessionWatcher();
  stopHomeCarousel(); state.homeLoadGeneration += 1; state.homeSelectionRequest += 1; state.homeData = null; state.homeSelection = null;
  homeWarmPromise = null;
  homeImageLoads.clear();
  homeVisualCache.clear();
  homeSuggestionCache.clear();
  homeSuggestionRequest += 1;
  if (elements.suggestionsDialog.open) elements.suggestionsDialog.close();
  if (elements.paymentDialog.open) elements.paymentDialog.close();
  document.body.classList.remove('payment-restricted');
  setHomeBackground();
  stopPlayback(); stopAllMiniLivePlayers(); stopAllOwnLiveScreens();
  void playbackProgress.flushRemote();
  void closeEmbeddedGame(false); stopGameMusic();
  if (elements.modal.open) elements.modal.close();
  state.session = null; state.adultView = false; state.selected = null; state.filtered = []; state.favorites = new Set();
  state.liveFavorites = null; state.adultLiveFavorites = null; elements.grid.replaceChildren();
}

async function releaseProfile() {
  const session = state.session; endLocalProfile();
  await playbackProgress.flushRemote();
  if (state.auth && session) await api.releaseProfile(state.auth, session);
}

async function returnToProfiles(message = '') {
  if (state.busy) return;
  setBusy(true); await releaseProfile(); renderProfiles(); elements.profileError.textContent = message; showScreen('profiles'); setBusy(false);
}

let loginExpiryTimer = 0;
function scheduleLoginExpiry(auth) {
  window.clearTimeout(loginExpiryTimer);
  loginExpiryTimer = 0;
  if (!auth?.loginExpiresAt) return;
  loginExpiryTimer = window.setTimeout(() => { void expireLogin(); }, Math.max(0, auth.loginExpiresAt - Date.now()));
}

async function expireLogin() {
  if (!state.auth) return;
  if (state.busy) {
    window.clearTimeout(loginExpiryTimer);
    loginExpiryTimer = window.setTimeout(() => { void expireLogin(); }, 1000);
    return;
  }
  await logout();
  elements.loginError.textContent = 'Sua sessão de 12 horas terminou. Entre novamente para continuar.';
}

async function logout() {
  if (state.busy) return;
  window.clearTimeout(loginExpiryTimer); loginExpiryTimer = 0;
  const login = state.auth?.login || elements.username.value;
  const rememberOnDevice = state.rememberDevice && elements.rememberLogin.checked;
  setBusy(true); await releaseProfile();
  if (rememberOnDevice) {
    // Sair encerra a sessão, mas preserva as credenciais e os PINs marcados para este aparelho.
    await clearRememberedAuth().catch(() => {});
  } else await forgetDevice(login);
  state.catalog = null; state.catalogLoad = null; state.categories = []; state.seriesCatalog = null; state.liveCatalog = null; state.showCatalog = null;
  state.extraCatalog = null;
  state.page.generation += 1; state.page.offset = 0; state.page.hasMore = false; state.page.loading = false; state.filtered = [];
  clearSeriesCatalogCache(); clearLegacyCatalog();
  state.auth = null; state.account = null; state.rememberDevice = rememberOnDevice;
  elements.rememberLogin.checked = rememberOnDevice;
  if (rememberOnDevice) {
    let credentials = null;
    try { credentials = await readRememberedCredentials(); } catch { /* cofre indisponível */ }
    elements.username.value = credentials?.login || login;
    elements.password.value = credentials?.password || '';
  } else {
    elements.password.value = '';
    elements.rememberLogin.checked = false;
  }
  setPasswordVisibility(false);
  elements.loginError.textContent = ''; showScreen('login'); setBusy(false);
}

function stopHomeCarousel() {
  window.clearInterval(state.homeCarouselTimer);
  state.homeCarouselTimer = 0;
}

function homeImageKey(value) {
  const url = firstHomeImage(value);
  if (!url) return '';
  const parsed = new URL(url);
  const tmdb = parsed.hostname === 'image.tmdb.org'
    ? /^\/t\/p\/(?:original|w\d+)(\/[\w./-]+)$/i.exec(parsed.pathname) : null;
  return tmdb ? `tmdb:${tmdb[1].toLowerCase()}` : url;
}

function homeBackgroundUrl(item) {
  if (!item || state.activeSection !== 'home' || !['continueWatching', 'movies', 'series', 'topRated'].includes(state.homeTab)) return '';
  return item.homeVisualsReady
    ? firstHomeImage(item.homeReadyBackgroundUrl, item.homeReadyPosterUrl, item.poster)
    : firstHomeImage(item.homeReadyPosterUrl, item.poster);
}

function sampleHomeBackdropLuminance(url) {
  // Remote images can be displayed, but reading their pixels requires CORS.
  // Keep the default backdrop contrast when the image comes from another origin.
  if (new URL(url, window.location.href).origin !== window.location.origin) return Promise.resolve(null);
  if (homeBackdropLuminanceCache.has(url)) return Promise.resolve(homeBackdropLuminanceCache.get(url));
  if (homeBackdropLuminancePending.has(url)) return homeBackdropLuminancePending.get(url);
  const image = new Image();
  image.crossOrigin = 'anonymous';
  const request = new Promise(resolve => {
    let finished = false;
    const finish = value => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      homeBackdropLuminancePending.delete(url);
      homeBackdropLuminanceCache.set(url, value);
      while (homeBackdropLuminanceCache.size > 80) homeBackdropLuminanceCache.delete(homeBackdropLuminanceCache.keys().next().value);
      resolve(value);
    };
    const timer = window.setTimeout(() => finish(null), 7_000);
    image.addEventListener('load', () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 36; canvas.height = 20;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) return finish(null);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        const luminances = [];
        for (let y = 2; y < 9; y += 1) for (let x = 2; x < 18; x += 1) {
          const offset = (y * canvas.width + x) * 4;
          luminances.push(pixels[offset] * .2126 + pixels[offset + 1] * .7152 + pixels[offset + 2] * .0722);
        }
        luminances.sort((a, b) => a - b);
        finish(luminances.length ? luminances[Math.floor(luminances.length * .7)] : null);
      } catch { finish(null); }
    }, { once: true });
    image.addEventListener('error', () => finish(null), { once: true });
    image.src = url;
    if (image.complete && image.naturalWidth > 0) queueMicrotask(() => image.dispatchEvent(new Event('load')));
  });
  homeBackdropLuminancePending.set(url, request);
  return request;
}

function setHomeBackground(item = null) {
  const shell = elements.appScreen;
  if (!shell) return;
  let layer = shell.querySelector(':scope > .home-selection-backdrop');
  const url = homeBackgroundUrl(item);
  if (!url) {
    if (layer) layer.hidden = true;
    shell.classList.remove('home-light-backdrop');
    delete shell.dataset.homeContrastKey;
    return;
  }
  if (!layer) {
    layer = document.createElement('div'); layer.className = 'home-selection-backdrop'; layer.hidden = true;
    const image = document.createElement('img'); image.alt = '';
    layer.append(image); shell.prepend(layer);
  }
  const mediaKey = `${item.kind}:${item.homeId || item.id}`;
  const contrastKey = `${mediaKey}:${state.homeTab}:${url}`;
  shell.dataset.homeContrastKey = contrastKey;
  shell.classList.remove('home-light-backdrop');
  void sampleHomeBackdropLuminance(url).then(luminance => {
    if (shell.dataset.homeContrastKey !== contrastKey) return;
    const overlayFactor = state.homeTab === 'continueWatching' ? 1 : .58;
    shell.classList.toggle('home-light-backdrop', Number.isFinite(luminance) && luminance * overlayFactor >= 118);
  });
  if (layer.dataset.mediaKey !== mediaKey) {
    layer.hidden = true;
    layer.replaceChildren();
    layer.dataset.mediaKey = mediaKey;
  }
  const cached = homeImageLoads.get(url)?.image;
  if (cached?.complete && cached.naturalWidth > 0
    && (cached === layer.querySelector('img') || !cached.isConnected)) {
    cached.alt = '';
    if (cached !== layer.querySelector('img')) layer.replaceChildren(cached);
    layer.hidden = false;
    return;
  }
  let image = layer.querySelector('img');
  if (!image) {
    image = document.createElement('img'); image.alt = '';
    layer.append(image);
  }
  if (image.getAttribute('src') !== url) {
    layer.hidden = true;
    image.onload = () => {
      if (state.activeSection === 'home' && ['continueWatching', 'movies', 'series', 'topRated'].includes(state.homeTab)
        && state.homeSelection === item && homeBackgroundUrl(item) === url) layer.hidden = false;
    };
    image.onerror = () => {
      if (layer.dataset.mediaKey !== mediaKey || state.homeSelection !== item) return;
      layer.hidden = true;
      if (item.homeReadyBackgroundUrl === url) {
        const fallback = firstHomeImage(item.homeReadyPosterUrl, item.poster);
        item.homeReadyBackgroundUrl = fallback !== url ? fallback : '';
        const cachedVisuals = homeVisualCache.get(homeVisualCacheKey(item));
        if (cachedVisuals) cachedVisuals.homeReadyBackgroundUrl = item.homeReadyBackgroundUrl;
        if (item.homeReadyBackgroundUrl && state.homeSelection === item) setHomeBackground(item);
      }
    };
    image.src = url;
  }
  if (image.complete && image.naturalWidth > 0 && state.homeSelection === item
    && homeBackgroundUrl(item) === url) layer.hidden = false;
}

function setHomeLayout(active) {
  elements.searchLabel.classList.toggle('hidden', active);
  elements.categoryStrip.classList.toggle('hidden', active);
  if (elements.viewButtons[0]) elements.viewButtons[0].parentElement.classList.toggle('hidden', active);
  elements.grid.classList.toggle('home-mode', active);
  if (!active) {
    if (elements.suggestionsDialog.open) elements.suggestionsDialog.close();
    elements.grid.classList.remove('home-mode');
    stopHomeCarousel();
    setHomeBackground();
  }
}

function beginSectionNavigation() {
  state.page.generation += 1;
  state.page.offset = 0;
  state.page.hasMore = false;
  state.page.loading = false;
  state.filtered = [];
  elements.grid.replaceChildren();
  elements.grid.removeAttribute('aria-busy');
  elements.grid.classList.remove('list-view', 'game-mode');
  elements.grid.scrollTop = 0;
  elements.category.replaceChildren();
  elements.categoryStrip.replaceChildren();
  elements.sentinel.hidden = true;
}

function firstHomeImage(...values) {
  for (const value of values.flat()) {
    const image = safeImage(value);
    if (image) return image;
  }
  return '';
}

function collectHomeImages(...values) {
  const images = [];
  const seen = new Set();
  const add = value => {
    if (Array.isArray(value)) { value.forEach(add); return; }
    if (typeof value === 'string' && value.trim().startsWith('[')) {
      try {
        const parsed = JSON.parse(value);
        if (Array.isArray(parsed)) { parsed.forEach(add); return; }
      } catch { /* Usa o valor original. */ }
    }
    const url = safeImage(value);
    const key = homeImageKey(url);
    if (key && !seen.has(key)) { seen.add(key); images.push(url); }
  };
  values.forEach(add);
  return images;
}

function seriesEpisodeCount(details) {
  return Object.values(details?.episodes || {}).reduce((total, episodes) => total + (Array.isArray(episodes)
    ? episodes.filter(episode => /^\d{1,20}$/.test(String(episode?.id || episode?.stream_id || ''))).length : 0), 0);
}

function homeCleanTitle(value) {
  return String(value || '').replace(/\s*[\[(]\s*(?:4k|uhd|fhd|full\s*hd|hd|sd|1080p|720p|2160p|l|leg|legendado|legendada|dub|dublado|dublada)\s*[\])]\s*/gi, ' ')
    .replace(/\s{2,}/g, ' ').trim();
}

function homeDisplayTitle(value) {
  return homeCleanTitle(value).replace(/\s*[\[(]\s*(?:19|20)\d{2}\s*[\])]\s*$/, '').trim();
}

function homeContentKey(item) {
  const title = homeCleanTitle(item?.title || item?.name || '');
  const year = title.match(/\b(?:19|20)\d{2}\b/)?.[0]
    || String(item?.premiere || item?.releasedate || item?.releaseDate || '').match(/\b(?:19|20)\d{2}\b/)?.[0] || '';
  const name = normalized(homeDisplayTitle(title)).replace(/[^a-z0-9]+/g, ' ').trim();
  return name ? `${item?.kind || ''}:${name}:${year}` : '';
}

function homeCatalogTimestamp(raw, metric) {
  for (const value of [raw.added, raw.added_at, raw.date_added, raw.addedAt,
    metric.addedAt, metric.updatedAt]) {
    const number = Number(value);
    if (Number.isFinite(number) && number > 0) return number < 100_000_000_000 ? number * 1000 : number;
    const date = Date.parse(String(value || ''));
    if (Number.isFinite(date) && date > 0) return date;
  }
  return 0;
}

function uniqueHomeTitles(items) {
  const groups = new Map();
  for (const item of items) {
    const key = homeContentKey(item) || `${item.kind}:${item.id}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return [...groups.values()].map(group => {
    const newest = [...group].sort((a, b) => b.addedAt - a.addedAt || Number(b.id) - Number(a.id))[0];
    if (group.length === 1) return newest;
    newest.plays = group.reduce((sum, item) => sum + Math.max(0, Number(item.plays) || 0), 0);
    newest.ratingVotes = group.reduce((sum, item) => sum + Math.max(0, Number(item.ratingVotes) || 0), 0);
    newest.ratingStars = group.reduce((sum, item) => sum + Math.max(0, Number(item.ratingStars) || 0), 0);
    newest.ratingScore = newest.ratingVotes ? (newest.ratingStars + 60) / (newest.ratingVotes + 20) : 0;
    newest.ratingTrophies = newest.ratingVotes ? Math.max(1, Math.min(5,
      Math.ceil(newest.ratingStars / newest.ratingVotes))) : 0;
    return newest;
  });
}

function mapHomeCatalog(items, kind, metrics) {
  const metricItems = Array.isArray(metrics) ? metrics : [];
  const metricsById = new Map(metricItems.map(item => [String(item.id || ''), item]));
  const unique = new Map();
  for (const item of [...(Array.isArray(items) ? items : []),
    ...metricItems.filter(candidate => candidate.extraSeries === true)]) {
    const id = String(kind === 'series' ? (item.series_id ?? item.id ?? '') : (item.stream_id ?? item.id ?? ''));
    if ((/^\d{1,20}$/.test(id) || (kind === 'series' && item.extraSeries === true && /^tmdb-\d{1,20}$/.test(id))) && !unique.has(id)) unique.set(id, item);
  }
  return [...unique.values()].map(raw => {
    const id = String(kind === 'series' ? (raw.series_id ?? raw.id ?? '') : (raw.stream_id ?? raw.id ?? ''));
    const metric = metricsById.get(id) || {};
    const title = String(raw.name || raw.title || metric.title || '');
    const distinctAnimation = kind === 'series' && seriesArtworkAlias(title) === 'sea-of-love';
    const poster = distinctAnimation ? '' : kind === 'series'
      ? firstHomeImage(raw.cover_big, raw.cover, raw.stream_icon, raw.poster, metric.poster)
      : firstHomeImage(raw.stream_icon, raw.movie_image, raw.cover_big, raw.cover, raw.poster, metric.poster);
    const mapped = {
      id,
      kind,
      maintenance: raw.maintenance === true || metric.maintenance === true,
      extraSeries: metric.extraSeries === true,
      title,
      poster,
      backdrop: distinctAnimation ? '' : firstHomeImage(raw.backdrop, raw.backdrop_path, raw.backdropPath, raw.info?.backdrop_path, raw.info?.backdropPath),
      featureImageUrl: distinctAnimation ? '' : firstHomeImage(raw.featureImageUrl, raw.home_feature_image_url,
        metric.featureImageUrl),
      tmdbBackgroundImageUrl: distinctAnimation ? '' : firstHomeImage(raw.backgroundImageUrl,
        raw.home_background_image_url, metric.backgroundImageUrl),
      homeArtworkCandidates: distinctAnimation ? [] : collectHomeImages(raw.featureImageUrl,
        raw.home_feature_image_url, metric.featureImageUrl, raw.backgroundImageUrl,
        raw.home_background_image_url, metric.backgroundImageUrl, raw.backdrop, raw.backdrop_path,
        raw.backdropPath, raw.info?.backdrop_path, raw.info?.backdropPath, raw.movie_image, raw.cover_big),
      synopsis: synopsisText(raw) || String(metric.synopsis || '') || seriesSynopsisFallback(title),
      tmdbRating: sourceRatingValue({ tmdbRating: raw.tmdbRating || metric.tmdbRating }),
      sourceRating: sourceRatingValue(raw) || sourceRatingValue(metric),
      premiere: raw.releasedate || raw.releaseDate || raw.release_date || raw.first_air_date
        || raw.info?.releasedate || raw.info?.releaseDate || metric.premiere || '',
      trailer: trailerFrom(raw),
      extension: String(raw.container_extension || metric.extension || 'mp4'),
      addedAt: homeCatalogTimestamp(raw, metric),
      plays: Number(metric.plays) || 0,
      ratingStars: Number(metric.ratingStars) || 0,
      ratingVotes: Number(metric.ratingVotes) || 0,
      ratingScore: Number(metric.ratingScore) || 0,
      ratingTrophies: Number(metric.ratingTrophies) || 0,
      mappedEpisodeCount: Number(metric.mappedEpisodeCount || 0),
      raw,
    };
    return Object.assign(mapped, homeVisualCache.get(homeVisualCacheKey(mapped)) || {});
  }).filter(item => (/^\d{1,20}$/.test(item.id) || item.extraSeries === true) && item.title);
}

function sortHomeMostWatched(items) {
  return [...items].filter(item => item.plays > 0)
    .sort((left, right) => right.plays - left.plays || right.addedAt - left.addedAt || Number(right.id) - Number(left.id));
}

function uniqueContinueWatching(items) {
  const seenSeries = new Set();
  const seenTitles = new Set();
  return [...(Array.isArray(items) ? items : [])]
    .sort((left, right) => Number(right?.updatedAt || 0) - Number(left?.updatedAt || 0))
    .filter(item => {
      if (item?.kind === 'series') {
        const seriesId = String(item.homeId || item.id || '');
        if (!seriesId || seenSeries.has(seriesId)) return false;
        seenSeries.add(seriesId);
      }
      const key = homeContentKey(item);
      if (key && seenTitles.has(key)) return false;
      if (key) seenTitles.add(key);
      return true;
    });
}

function sortHomeBestRated(items) {
  const score = item => Number(item.ratingScore) || (item.ratingVotes > 0
    ? (Number(item.ratingStars || 0) + 60) / (Number(item.ratingVotes) + 20) : 0);
  return [...items].filter(item => item.ratingVotes > 0)
    .sort((left, right) => score(right) - score(left) || right.ratingVotes - left.ratingVotes || Number(right.id) - Number(left.id));
}

function homeRows(data = state.homeData || {}) {
  return [
    ...(data.continueWatching?.length ? [{ key: 'continueWatching', title: 'Continue Assistindo', items: data.continueWatching }] : []),
    { key: 'movies', title: 'Top Mais Assistidos - Filmes', items: data.movies || [] },
    { key: 'series', title: 'Top Mais Assistidos - S\u00e9ries', items: data.series || [] },
    { key: 'topRated', title: 'Melhores Avaliados na EVOTV - Filmes e S\u00e9ries', items: data.topRated || [] },
    { key: 'newItems', title: 'Novidades', items: data.newItems || [] },
  ];
}

function createHomeHeroMetrics(item) {
  const metrics = document.createElement('div'); metrics.className = 'home-hero-metrics';
  if (item.kind === 'news') {
    const news = document.createElement('span'); news.textContent = 'Conhe\u00e7a as novidades da plataforma';
    metrics.append(news);
    return metrics;
  }
  metrics.append(...createMediaMetrics(item));
  return metrics;
}

function closeHomeHeroMenus(restoreFocus = false) {
  document.querySelectorAll('.home-hero-menu:not([hidden])').forEach(menu => {
    menu.hidden = true;
    const toggle = menu.parentElement?.querySelector('.home-hero-menu-toggle');
    toggle?.setAttribute('aria-expanded', 'false');
    if (restoreFocus) toggle?.focus();
  });
}

document.addEventListener('pointerdown', event => {
  if (!event.target.closest?.('.home-hero-menu-anchor')) closeHomeHeroMenus();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && document.querySelector('.home-hero-menu:not([hidden])')) {
    event.preventDefault(); closeHomeHeroMenus(true);
  }
});

function createHomeHeroMenu(item) {
  const anchor = document.createElement('div'); anchor.className = 'series-menu-anchor home-hero-menu-anchor';
  const toggle = document.createElement('button');
  toggle.type = 'button'; toggle.className = 'series-menu-toggle home-hero-menu-toggle';
  toggle.textContent = '⋮'; toggle.setAttribute('aria-label', 'Opções do conteúdo');
  toggle.setAttribute('aria-haspopup', 'menu'); toggle.setAttribute('aria-expanded', 'false');
  const menu = document.createElement('div'); menu.className = 'series-detail-actions home-hero-menu';
  menu.setAttribute('role', 'menu'); menu.hidden = true;
  const catalogSource = item.kind === 'series' && item.continueWatching && item.homeId
    ? { ...item, id: item.homeId } : item;
  const catalogItem = homeCatalogItem(catalogSource);
  const addAction = (label, action, { disabled = false, title = '' } = {}) => {
    const button = document.createElement('button'); button.type = 'button';
    button.className = 'series-detail-button secondary'; button.textContent = label;
    button.setAttribute('role', 'menuitem');
    if (disabled) { button.classList.add('is-unavailable'); button.setAttribute('aria-disabled', 'true'); }
    if (title) button.title = title;
    button.addEventListener('click', () => {
      if (disabled) return;
      menu.hidden = true; toggle.setAttribute('aria-expanded', 'false');
      void action();
    });
    menu.append(button);
  };
  const hasTmdbDetails = Boolean(tmdbCatalogId(catalogItem));
  addAction('+ Detalhes', () => openTmdbDetails(catalogItem), {
    disabled: !hasTmdbDetails, title: hasTmdbDetails ? '' : 'Detalhes indisponíveis',
  });
  const favoriteId = item.kind === 'series' ? `series:${item.homeId || item.id}` : String(item.id || item.homeId || '');
  addAction(state.favorites.has(favoriteId) ? '★ Favoritado' : '☆ Favoritar', () => {
    toggleFavorite(catalogItem); renderHomeSelection();
  });
  const suggestionId = String(item.homeId || item.id || '');
  const canSuggest = /^\d{1,20}$/.test(suggestionId) || /^tmdb-[1-9]\d{0,9}$/.test(suggestionId);
  addAction('Sugestão de Conteúdo', () => openHomeSuggestions(item), {
    disabled: !canSuggest, title: canSuggest ? '' : 'Sugestões indisponíveis para este conteúdo',
  });
  addAction(`🏆 Avaliar ${item.kind === 'series' ? 'série' : 'filme'} na EVOTV`, async () => {
    await openHomeItem(item, { autoplay: false });
    if (item.kind === 'series' && state.activeSeries) await toggleRating('series');
    else if (item.kind === 'movie' && state.selected?.kind === 'movie') await toggleRating('movie');
  });
  if (item.kind === 'series') addAction('Episódios favoritos', async () => {
      await openHomeItem(item, { autoplay: false });
      if (state.activeSeries) {
        state.favoriteEpisodesOnly = true;
        syncSeriesFavoriteControls(); renderEpisodes(state.seriesSeason);
      }
    });
  const trailer = trailerFrom({ ...(item.raw || {}), ...item });
  addAction('Trailer', () => window.open(trailer, '_blank', 'noopener,noreferrer'), {
    disabled: !trailer, title: trailer ? 'Abrir trailer no YouTube' : 'Trailer Indisponível',
  });
  toggle.addEventListener('click', () => {
    const open = menu.hidden;
    closeHomeHeroMenus();
    menu.hidden = !open; toggle.setAttribute('aria-expanded', String(open));
    if (open) requestAnimationFrame(() => menu.querySelector('button:not([aria-disabled="true"])')?.focus());
  });
  menu.addEventListener('click', event => {
    if (event.target.closest('button:not([aria-disabled="true"])')) closeHomeHeroMenus();
  });
  anchor.append(toggle, menu);
  return anchor;
}

const homeSuggestionCache = new Map();
let homeSuggestionRequest = 0;

function loadHomeSuggestions(item) {
  const id = String(item.homeId || item.id || '');
  const key = `${item.kind}:${id}`;
  if (homeSuggestionCache.has(key)) return homeSuggestionCache.get(key);
  const session = state.session;
  const request = api.homeRecommendations(state.auth, session, item.kind, id)
    .then(data => {
      if (session !== state.session) return [];
      return mapHomeCatalog(data?.items || [], item.kind, []);
    }).catch(error => {
      homeSuggestionCache.delete(key);
      throw error;
    });
  homeSuggestionCache.set(key, request);
  return request;
}

function renderHomeSuggestions(items) {
  elements.suggestionsTrack.replaceChildren(...items.map(item => {
    const card = document.createElement('button'); card.type = 'button'; card.className = 'home-suggestion-card';
    card.setAttribute('aria-label', `Abrir ${item.title}`);
    const image = document.createElement('img'); image.alt = ''; image.loading = 'lazy';
    image.src = firstHomeImage(item.poster) || './assets/media-placeholder.svg';
    image.addEventListener('error', () => { image.src = './assets/media-placeholder.svg'; }, { once: true });
    const title = document.createElement('strong'); title.textContent = item.title;
    card.append(image, title);
    card.addEventListener('click', () => { elements.suggestionsDialog.close(); void openHomeItem(item); });
    return card;
  }));
  elements.suggestionsCarousel.hidden = !items.length;
  elements.suggestionsStatus.textContent = items.length ? '' : 'Nenhuma sugestão disponível no catálogo EVOTV para este título.';
  elements.suggestionsTrack.scrollLeft = 0;
}

async function openHomeSuggestions(item, source = 'home') {
  if (!item || !state.session || !['movie', 'series'].includes(item.kind)) return;
  const request = ++homeSuggestionRequest;
  elements.suggestionsEyebrow.textContent = source === 'details' ? 'CONTEÚDOS RELACIONADOS' : 'CONTINUE ASSISTINDO';
  elements.suggestionsFor.textContent = `Se você gostou de ${item.title}, poderá gostar de:`;
  elements.suggestionsStatus.textContent = 'Buscando sugestões...';
  elements.suggestionsCarousel.hidden = true;
  elements.suggestionsTrack.replaceChildren();
  if (!elements.suggestionsDialog.open) elements.suggestionsDialog.showModal();
  try {
    const items = await loadHomeSuggestions(item);
    if (request === homeSuggestionRequest && elements.suggestionsDialog.open) renderHomeSuggestions(items);
  } catch (error) {
    if (request === homeSuggestionRequest && elements.suggestionsDialog.open) {
      elements.suggestionsStatus.textContent = `Não foi possível carregar as sugestões (${readableError(error)}).`;
    }
  }
}

elements.suggestionsClose.addEventListener('click', () => elements.suggestionsDialog.close());
elements.suggestionsDialog.addEventListener('close', () => { homeSuggestionRequest += 1; });
for (const [button, direction] of [[elements.suggestionsPrev, -1], [elements.suggestionsNext, 1]]) {
  button.addEventListener('click', () => elements.suggestionsTrack.scrollBy({
    left: direction * Math.max(220, elements.suggestionsTrack.clientWidth * .8), behavior: 'smooth',
  }));
}

function homeCatalogItem(item) {
  if (item.kind === 'series') {
    return {
      ...(item.raw || {}), kind: 'series', series_id: item.id, stream_id: item.id, evo_home_series: true,
      ...(item.extraSeries ? { evo_extra_series: true, sourceProvider: 'pixeldrain' } : {}),
      maintenance: item.maintenance === true,
      name: item.title, cover: item.poster, stream_icon: item.poster,
      tmdbPosterUrl: item.tmdbPosterUrl || '', tmdbBackdropUrl: item.tmdbFeatureImageUrl || '',
      tmdbCertification: item.tmdbCertification || '',
      plot: item.synopsis || item.raw?.plot || '', tmdbSynopsis: item.tmdbSynopsis || '',
      mappedEpisodeCount: Number(item.mappedEpisodeCount || item.raw?.mappedEpisodeCount || 0),
      sourceRating: item.sourceRating, premiere: item.premiere,
      ratingVotes: item.ratingVotes, ratingStars: item.ratingStars, ratingTrophies: item.ratingTrophies, plays: item.plays,
    };
  }
  return {
    ...(item.raw || {}), kind: item.source === 'show' ? 'show' : 'movie', stream_id: item.id,
    maintenance: item.maintenance === true,
    name: item.title, stream_icon: item.poster, plot: item.synopsis || item.raw?.plot || '',
    tmdbCertification: item.tmdbCertification || '',
    container_extension: item.extension || 'mp4', sourceRating: item.sourceRating, premiere: item.premiere,
    ratingVotes: item.ratingVotes, ratingStars: item.ratingStars, ratingTrophies: item.ratingTrophies, plays: item.plays,
    ...(item.source === 'show' ? { evo_show_kind: 'movie' } : {}),
    ...(item.continueWatching ? { resumePosition: Number(item.position) || 0 } : {}),
  };
}

function pinHomeItemToCatalog(item) {
  const idField = item.kind === 'series' ? 'series_id' : 'stream_id';
  const index = state.filtered.findIndex(candidate => String(candidate[idField]) === String(item[idField]));
  const selected = index >= 0 ? state.filtered.splice(index, 1)[0] : item;
  if (item.kind === 'movie') selected.resumePosition = Number(item.resumePosition) || 0;
  if (item.sourceRating) selected.sourceRating = item.sourceRating;
  if (item.premiere) selected.premiere = item.premiere;
  for (const field of ['ratingVotes', 'ratingStars', 'ratingTrophies', 'plays']) {
    if (item[field] !== undefined) selected[field] = item[field];
  }
  if (item.kind === 'series') {
    selected.evo_home_series = true;
    if (item.tmdbPosterUrl) { selected.tmdbPosterUrl = item.tmdbPosterUrl; selected.cover = item.tmdbPosterUrl; selected.stream_icon = item.tmdbPosterUrl; }
    if (item.tmdbBackdropUrl) selected.tmdbBackdropUrl = item.tmdbBackdropUrl;
  }
  state.filtered.unshift(selected);
  renderGrid();
  elements.grid.scrollTop = 0;
  return selected;
}

async function openHomeItem(item, { autoplay = true } = {}) {
  if (!item) return;
  if (item.kind === 'news') {
    stopPlayback();
    state.selected = null;
    resetRatingUi('media');
    elements.mediaKind.textContent = 'NOVIDADE';
    elements.modalTitle.textContent = item.title || 'Novidade EVOTV';
    renderMovieMetrics(null); syncMovieActions(null);
    elements.modalMeta.textContent = 'EVOTV';
    elements.modalSynopsis.hidden = false;
    elements.modalSynopsis.textContent = item.information || item.synopsis || '';
    elements.modalImage.src = firstHomeImage(item.featureImageUrl, item.poster) || './assets/media-placeholder.svg';
    clearModalBackdrop();
    elements.video.hidden = true; elements.play.hidden = true; elements.trailer.hidden = true;
    elements.playerMessage.textContent = '';
    if (!elements.modal.open) elements.modal.showModal();
    return;
  }
  if (!['movie', 'series'].includes(item.kind)) { openItem(homeCatalogItem(item)); return; }
  const session = state.session;
  if (item.extraSeries === true) await enterExtraView('extras', 'series-extra');
  else if (item.kind === 'series') await enterSeriesView(false);
  else await enterMovieView(false);
  if (!session || state.session !== session || state.activeSection !== (item.extraSeries ? 'extras' : item.kind === 'series' ? 'series' : 'movies')) return;
  elements.category.value = ALL_CATEGORY;
  applyFilters();
  const catalogItem = homeCatalogItem(item.kind === 'series' && item.continueWatching ? { ...item, id: item.homeId } : item);
  const selected = pinHomeItemToCatalog(catalogItem);
  if (item.kind === 'series') {
    const episodes = await openSeries(selected);
    if (autoplay && item.continueWatching && !item.maintenance && Array.isArray(episodes) && state.activeSeries === selected) {
      const episode = episodes.find(candidate => String(candidate.stream_id || candidate.id) === String(item.id));
      if (episode) openSeriesEpisode({ ...episode, position: Number(item.position) || 0 });
    }
  } else {
    openItem(selected);
    if (item.continueWatching && autoplay) moviePlaybackAction.hidden = true;
    if (autoplay && !item.maintenance) void tryCandidate();
  }
}

function createHomeCard(item, index) {
  const card = document.createElement('article');
  card.className = `home-media-card${item === state.homeSelection ? ' is-selected' : ''}`;
  card.tabIndex = 0; card.setAttribute('role', 'button');
  card.setAttribute('aria-label', `Abrir ${homeDisplayTitle(item.title) || 'conte\u00fado'}`);
  const poster = document.createElement('span'); poster.className = 'home-card-poster';
  const image = document.createElement('img'); image.alt = ''; image.loading = 'eager'; image.decoding = 'async';
  const fallback = item.source === 'show' ? './assets/fallback-shows.png' : './assets/media-placeholder.svg';
  if (!assignImageSource(image, item.homePosterPrepared ? item.homeReadyPosterUrl : firstHomeImage(item.poster))) image.src = fallback;
  image.addEventListener('error', () => { image.src = fallback; }, { once: true });
  const play = document.createElement('span'); play.className = 'poster-play'; poster.append(image, play);
  if (item.maintenance === true) {
    const badge = document.createElement('span'); badge.className = 'content-maintenance-badge';
    badge.textContent = 'EM MANUTENÇÃO'; poster.append(badge);
  }
  let visual = poster;
  if (!item.continueWatching && item.kind !== 'news') {
    const rank = document.createElement('strong'); rank.className = 'home-rank'; rank.textContent = String(index + 1);
    if (['movies', 'series', 'topRated'].includes(state.homeTab)) {
      visual = document.createElement('span'); visual.className = 'home-card-visual';
      visual.append(rank, poster);
    } else poster.append(rank);
  }
  const copy = document.createElement('span'); copy.className = 'home-card-copy';
  const title = document.createElement('strong'); title.textContent = homeDisplayTitle(item.title) || 'Conte\u00fado EVOTV';
  const meta = document.createElement('small');
  meta.textContent = item.kind === 'news' ? 'Novidade EVOTV'
    : item.continueWatching ? (item.continueEpisodeLabel || item.episodeTitle || 'Continue de onde parou')
      : `\u25b6 ${Math.max(0, Number(item.plays) || 0).toLocaleString('pt-BR')} reprodu\u00e7\u00f5es`;
  copy.append(title);
  if (!['movies', 'series', 'topRated'].includes(state.homeTab)) copy.append(meta);
  card.append(visual, copy);
  const activate = () => { void selectHomeSelection(item, state.homeTab); };
  card.addEventListener('click', activate);
  card.addEventListener('keydown', event => { if (['Enter', ' '].includes(event.key)) { event.preventDefault(); activate(); } });
  return card;
}

function createHomeHero(item, rank) {
  const hero = document.createElement('section'); hero.className = 'home-hero';
  if (['movie', 'series'].includes(item.kind) && !item.tmdbCertification && !item.homeCertificationRequested) {
    item.homeCertificationRequested = true;
    void hydrateTmdbCertification(item);
  }
  if (!item.continueWatching) {
    const artwork = document.createElement('div'); artwork.className = 'home-hero-artwork';
    const posterUrl = item.homePosterPrepared ? item.homeReadyPosterUrl : firstHomeImage(item.poster);
    const verifiedMedia = ['movie', 'series'].includes(item.kind)
      && ['movies', 'series', 'topRated'].includes(state.homeTab);
    const featureUrl = item.homeVisualsReady ? item.homeReadyFeatureUrl
      : verifiedMedia ? posterUrl : firstHomeImage(item.tmdbFeatureImageUrl, item.featureImageUrl, item.backdrop);
    const fallback = item.source === 'show' ? './assets/fallback-shows.png' : './assets/media-placeholder.svg';
    const source = featureUrl || posterUrl || fallback;
    const prepared = verifiedMedia && item.homeVisualsReady
      ? homeImageLoads.get(source)?.image : null;
    const image = prepared?.complete && prepared.naturalWidth > 0 ? prepared : document.createElement('img');
    image.alt = '';
    if (image !== prepared) {
      image.src = source;
      image.addEventListener('error', () => { image.src = fallback; }, { once: true });
    }
    artwork.append(image);
    hero.append(artwork);
  }
  const copy = document.createElement('div'); copy.className = 'home-hero-copy';
  const copyContent = item.continueWatching ? document.createElement('div') : copy;
  if (item.continueWatching) { copyContent.className = 'home-hero-copy-panel'; copy.append(copyContent); }
  let kicker = null;
  if (!item.continueWatching) {
    kicker = document.createElement('p'); kicker.className = 'home-hero-kicker';
    kicker.textContent = item.kind === 'news' ? 'NOVIDADE EVOTV'
      : `${item.kind === 'series' ? 'S\u00c9RIE' : 'FILME'} RANK ${rank}`;
  }
  const title = document.createElement('h2'); title.textContent = homeDisplayTitle(item.title) || 'EVOTV';
  const titleRow = document.createElement('div'); titleRow.className = 'home-hero-title-row';
  titleRow.append(title);
  if (['movie', 'series'].includes(item.kind)) titleRow.append(createHomeHeroMenu(item));
  const synopsis = document.createElement('p'); synopsis.className = 'home-hero-synopsis';
  const summary = item.synopsis || item.information || 'Sinopse n\u00e3o informada para este conte\u00fado.';
  synopsis.textContent = item.continueEpisodeLabel ? `${item.continueEpisodeLabel} \u2014 ${summary}` : summary;
  const metrics = createHomeHeroMetrics(item);
  const button = document.createElement('button'); button.type = 'button'; button.className = 'home-hero-play';
  button.disabled = item.maintenance === true;
  button.textContent = item.maintenance ? 'Em manutenção'
    : item.kind === 'news' ? 'Mais informa\u00e7\u00f5es' : item.continueWatching ? '\u25b6 Continuar assistindo' : '\u25b6 Reproduzir';
  button.addEventListener('click', () => openHomeItem(item));
  if (kicker) copyContent.append(kicker);
  const actions = document.createElement('div'); actions.className = 'home-hero-actions'; actions.append(button);
  copyContent.append(titleRow, metrics, synopsis, actions);
  hero.append(copy);
  return hero;
}

function renderHome() {
  if (state.activeSection !== 'home' || !state.homeData) return;
  const rows = homeRows();
  if (!rows.some(row => row.key === state.homeTab)) state.homeTab = rows[0]?.key || 'movies';
  const active = rows.find(row => row.key === state.homeTab) || rows[0];
  const items = active?.items || [];
  if (!items.includes(state.homeSelection)) state.homeSelection = items[0] || null;
  const root = document.createElement('div');
  const featureShowcase = ['continueWatching', 'newItems'].includes(active.key);
  root.className = `home-dashboard${featureShowcase ? ' is-feature-showcase' : ' is-ranked'}${active.key === 'continueWatching' ? ' is-continue-watching' : ''}${active.key === 'newItems' ? ' is-news-showcase' : ''}`;
  root.dataset.homeTab = active.key;
  const sectionNavigation = document.createElement('div'); sectionNavigation.className = 'home-section-navigation';
  const sectionTitle = document.createElement('p'); sectionTitle.className = 'home-section-title'; sectionTitle.textContent = active.title;
  const tabs = document.createElement('nav'); tabs.className = 'home-tabs'; tabs.setAttribute('aria-label', 'Se\u00e7\u00f5es da Home');
  for (const [rowIndex, row] of rows.entries()) {
    if (rowIndex > 0) {
      const separator = document.createElement('span'); separator.className = 'home-tab-separator';
      separator.setAttribute('aria-hidden', 'true'); separator.textContent = '|'; tabs.append(separator);
    }
    const tab = document.createElement('button'); tab.type = 'button'; tab.className = `home-tab${row.key === active.key ? ' active' : ''}`;
    tab.textContent = String(rowIndex + 1); tab.title = row.title; tab.setAttribute('aria-label', row.title);
    tab.setAttribute('aria-pressed', String(row.key === active.key));
    tab.addEventListener('click', () => { void selectHomeSelection(row.items[0] || null, row.key); });
    tabs.append(tab);
  }
  sectionNavigation.append(sectionTitle, tabs); root.append(sectionNavigation);
  const hero = state.homeSelection ? createHomeHero(state.homeSelection, Math.max(1, items.indexOf(state.homeSelection) + 1)) : null;
  const row = document.createElement('section'); row.className = 'home-row';
  const track = document.createElement('div'); track.className = 'home-row-track';
  if (items.length) track.append(...items.slice(0, HOME_CARD_LIMIT).map(createHomeCard));
  else {
    const empty = document.createElement('p'); empty.className = 'home-empty';
    empty.textContent = active.key === 'newItems' ? 'As novidades aparecer\u00e3o aqui.' : 'Os conte\u00fados desta se\u00e7\u00e3o aparecer\u00e3o aqui conforme forem assistidos.';
    track.append(empty);
  }
  row.append(track);
  if (featureShowcase) {
    if (hero) root.append(hero);
    root.append(row);
  } else {
    root.append(row);
    if (hero) root.append(hero);
  }
  elements.grid.replaceChildren(root);
  elements.grid.classList.add('home-mode'); elements.grid.classList.remove('list-view', 'game-mode');
  elements.grid.classList.toggle('home-ranked', !featureShowcase);
  setHomeBackground(state.homeSelection);
  scheduleHomeCarousel(items);
}

function scheduleHomeCarousel(items) {
  stopHomeCarousel();
  if (items.length > 1) {
    state.homeCarouselTimer = window.setInterval(() => {
      if (state.activeSection !== 'home' || document.hidden) return;
      const currentItems = homeRows().find(candidate => candidate.key === state.homeTab)?.items || [];
      if (!currentItems.length) return;
      const next = (currentItems.indexOf(state.homeSelection) + 1) % Math.min(currentItems.length, HOME_CARD_LIMIT);
      stopHomeCarousel();
      void selectHomeSelection(currentItems[next], state.homeTab);
    }, 15_000);
  }
}

function renderHomeSelection() {
  const root = elements.grid.querySelector('.home-dashboard');
  if (!root || root.dataset.homeTab !== state.homeTab) { renderHome(); return; }
  const items = homeRows().find(row => row.key === state.homeTab)?.items || [];
  const cards = root.querySelectorAll('.home-media-card');
  cards.forEach((card, index) => {
    const selected = items[index] === state.homeSelection;
    card.classList.toggle('is-selected', selected);
    if (!selected) return;
    const image = card.querySelector('.home-card-poster img');
    const poster = state.homeSelection.homePosterPrepared
      ? state.homeSelection.homeReadyPosterUrl : firstHomeImage(state.homeSelection.poster);
    if (image && poster && image.src !== poster) assignImageSource(image, poster);
  });
  const currentHero = root.querySelector(':scope > .home-hero');
  const nextHero = state.homeSelection
    ? createHomeHero(state.homeSelection, Math.max(1, items.indexOf(state.homeSelection) + 1)) : null;
  if (currentHero && nextHero) currentHero.replaceWith(nextHero);
  else if (currentHero) currentHero.remove();
  else if (nextHero) root.append(nextHero);
  setHomeBackground(state.homeSelection);
  scheduleHomeCarousel(items);
}

async function requestHomeCatalog(kind, idToken) {
  const data = await postBackendJson('/api/catalog', idToken, {
    section: kind === 'series' ? 'series' : 'movies', category: ALL_CATEGORY, page: 1, limit: 60, adult: false,
  });
  return Array.isArray(data.items) ? data.items : [];
}

async function requestHomeCatalogByIds(kind, ids, idToken) {
  const uniqueIds = [...new Set((Array.isArray(ids) ? ids : []).map(String).filter(id => /^\d{1,20}$/.test(id)))].slice(0, 40);
  if (!uniqueIds.length) return [];
  const data = await postBackendJson('/api/catalog', idToken, {
    section: kind === 'series' ? 'series' : 'movies', ids: uniqueIds, category: ALL_CATEGORY,
    page: 1, limit: Math.max(12, uniqueIds.length), adult: false,
  });
  return Array.isArray(data.items) ? data.items : [];
}

async function hydrateHomeItemFromIptv(item, idToken, generation) {
  const id = String(item?.homeId || item?.id || '');
  if (!item || !['movie', 'series'].includes(item.kind) || !/^\d{1,20}$/.test(id)) return item;
  if (item.homeIptvHydrated) return item;
  const previousPoster = item.poster;
  const previousBackdrop = item.backdrop;
  try {
    if (item.kind === 'series') {
      const artworkAlias = seriesArtworkAlias(item.title);
      const details = await postBackendJson('/api/tv', idToken, {
        action: 'get_series_info', extra: { series_id: id }, adult: false,
      }, AbortSignal.timeout(12_000));
      if (generation !== state.homeLoadGeneration) return item;
      item.mappedEpisodeCount = seriesEpisodeCount(details);
      const info = details?.info && typeof details.info === 'object' ? details.info : {};
      if (!artworkAlias) item.title = String(info.name || info.title || item.title || '').trim();
      item.synopsis = synopsisText(info) || item.synopsis || seriesSynopsisFallback(item.title);
      item.sourceRating = item.tmdbRating || sourceRatingValue(info) || item.sourceRating;
      item.premiere = info.releasedate || info.releaseDate || info.release_date || item.premiere;
      item.poster = artworkAlias === 'sea-of-love' ? firstHomeImage(item.tmdbPosterUrl)
        : firstHomeImage(item.tmdbPosterUrl, info.cover_big, info.cover, info.stream_icon, item.poster);
      item.backdrop = artworkAlias === 'sea-of-love' ? firstHomeImage(item.tmdbBackdropUrl)
        : firstHomeImage(item.tmdbBackdropUrl, info.backdrop_path, info.backdrop, item.backdrop);
      item.homeArtworkCandidates = collectHomeImages(info.backdrop_path, info.backdrop,
        details?.series_data?.backdrop_path, details?.series_data?.backdrop, item.homeArtworkCandidates);
    } else {
      const details = await fetchMovieDetails(id, AbortSignal.timeout(12_000));
      if (generation !== state.homeLoadGeneration) return item;
      item.synopsis = synopsisFrom(details) || item.synopsis;
      item.sourceRating = item.tmdbRating || sourceRatingValue(details) || item.sourceRating;
      item.premiere = details.releasedate || details.releaseDate || details.release_date || item.premiere;
      item.trailer = trailerFrom(details) || item.trailer;
      item.poster = firstHomeImage(details.stream_icon, details.movie_image, details.cover_big, details.cover, item.poster);
      item.backdrop = firstHomeImage(details.backdrop_path, details.backdrop, item.backdrop);
      item.homeArtworkCandidates = collectHomeImages(details.backdrop_path, details.backdrop,
        details.movie_image, item.homeArtworkCandidates);
    }
    item.homeIptvHydrated = true;
    if (item.poster !== previousPoster || item.backdrop !== previousBackdrop) {
      item.homePosterPrepared = false;
      item.homeVisualsReady = false;
      item.homeBackgroundPrepared = false;
    }
  } catch { /* O catálogo do IPTV já fornece os dados básicos do card. */ }
  return item;
}

async function hydrateHomeFeatureArtwork(item, generation) {
  if (!item || !['movie', 'series'].includes(item.kind)) return '';
  const artworkAlias = item.kind === 'series' ? seriesArtworkAlias(item.title) : '';
  if (item.tmdbFeatureImageUrl && !artworkAlias) return item.tmdbFeatureImageUrl;
  if (artworkAlias) {
    const id = String(item.homeId || item.id || '');
    if (!/^\d{1,20}$/.test(id)) return '';
    item.artworkRequested = true;
    const artwork = await api.homeSeriesArtwork(state.auth, state.session, id).catch(() => ({ posterUrl: '', imageUrl: '' }));
    if (generation !== state.homeLoadGeneration) return '';
    if (artwork.synopsis) {
      item.tmdbSynopsis = synopsisText({ overview: artwork.synopsis });
      item.synopsis = item.tmdbSynopsis || item.synopsis;
    }
    const poster = artwork.posterUrl || (artworkAlias === 'elbow-room' ? artwork.imageUrl : '');
    if (poster) { item.poster = poster; item.tmdbPosterUrl = poster; }
    item.tmdbFeatureImageUrl = artwork.imageUrl || poster;
    item.tmdbBackdropUrl = artwork.imageUrl || poster;
    if (artworkAlias === 'sea-of-love') item.backdrop = item.tmdbBackdropUrl;
    if (!item.tmdbFeatureImageUrl) item.artworkRequested = false;
    return item.tmdbFeatureImageUrl;
  }
  const providerBackdrop = firstHomeImage(item.backdrop);
  if (providerBackdrop) {
    item.tmdbFeatureImageUrl = providerBackdrop;
    return providerBackdrop;
  }
  const id = String(item.homeId || item.id || '');
  if (!/^\d{1,20}$/.test(id)) return '';
  item.artworkRequested = true;
  let imageUrl = '';
  for (let attempt = 0; attempt < 3 && !imageUrl; attempt += 1) {
    if (generation !== state.homeLoadGeneration) return '';
    imageUrl = await api.homeFeatureArtwork(state.auth, state.session, item.kind, id).catch(() => '');
  }
  if (!imageUrl || generation !== state.homeLoadGeneration) {
    item.artworkRequested = false;
    return '';
  }
  item.tmdbFeatureImageUrl = imageUrl;
  return imageUrl;
}

async function homeDistinctImage(candidates, used) {
  for (const candidate of candidates) {
    const url = firstHomeImage(candidate);
    const key = homeImageKey(url);
    if (!key || used.has(key)) continue;
    if (await preloadHomeImage(url)) {
      used.add(key);
      return url;
    }
  }
  return '';
}

async function homeTmdbAlternative(item, usedUrls, usedKeys, generation) {
  const id = String(item.homeId || item.id || '');
  if (!['movie', 'series'].includes(item.kind)
    || !(/^\d{1,20}$/.test(id) || (item.kind === 'series' && /^tmdb-\d{1,20}$/.test(id)))) return '';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (generation !== state.homeLoadGeneration) return '';
    const url = await api.homeBackgroundArtwork(state.auth, state.session, item.kind, id, usedUrls).catch(() => '');
    const key = homeImageKey(url);
    if (!key) continue;
    if (usedKeys.has(key)) {
      if (!usedUrls.includes(url)) usedUrls.push(url);
      continue;
    }
    usedUrls.push(url);
    if (await preloadHomeImage(url)) {
      usedKeys.add(key);
      return url;
    }
  }
  return '';
}

// Mantém as imagens decodificadas em memória enquanto o perfil está aberto.
const homeImageLoads = new Map();
const homeBackdropLuminanceCache = new Map();
const homeBackdropLuminancePending = new Map();
const homeVisualCache = new Map();
let homeWarmPromise = null;

function homeVisualCacheKey(item) {
  return `${item.kind}:${item.homeId || item.id}:${item.continueWatching ? 'continue' : 'ranked'}`;
}

function preloadHomeImage(url) {
  if (!url) return Promise.resolve(false);
  const cached = homeImageLoads.get(url);
  if (cached) return cached.request;
  const image = new Image();
  const request = new Promise(resolve => {
    try { new URL(url, location.href); } catch { return resolve(false); }
    let finished = false;
    const finish = async loaded => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      if (loaded && typeof image.decode === 'function') await image.decode().catch(() => {});
      resolve(loaded);
    };
    const timer = window.setTimeout(() => { void finish(false); }, 15_000);
    image.addEventListener('load', () => { void finish(true); }, { once: true });
    image.addEventListener('error', () => finish(false), { once: true });
    image.src = url;
    if (image.complete) void finish(image.naturalWidth > 0);
  });
  homeImageLoads.set(url, { image, request });
  void request.then(loaded => { if (!loaded) homeImageLoads.delete(url); });
  if (homeImageLoads.size > 80) homeImageLoads.delete(homeImageLoads.keys().next().value);
  return request;
}

async function preloadHomeRowPosters(items) {
  await Promise.all((items || []).slice(0, HOME_CARD_LIMIT).map(async item => {
    const poster = firstHomeImage(item.poster);
    if (item.homePosterPrepared && item.homeReadyPosterUrl === poster) return;
    const loaded = await preloadHomeImage(poster);
    if (poster !== firstHomeImage(item.poster)) return;
    item.homeReadyPosterUrl = loaded ? poster : '';
    item.homePosterPrepared = true;
  }));
}

async function prepareHomeSelection(item, generation, tab) {
  if (!item) return;
  const verifiedMedia = ['movie', 'series'].includes(item.kind)
    && ['continueWatching', 'movies', 'series', 'topRated'].includes(tab);
  const cacheKey = verifiedMedia ? homeVisualCacheKey(item) : '';
  const cached = cacheKey ? homeVisualCache.get(cacheKey) : null;
  if (cached) { Object.assign(item, cached); return; }
  if (item.homeVisualsReady && (!verifiedMedia || item.homeBackgroundPrepared)) return;
  if (item.homeVisualsPromise) await item.homeVisualsPromise;
  if (item.homeVisualsReady && (!verifiedMedia || item.homeBackgroundPrepared)) return;
  item.homeVisualsPromise = (async () => {
    if (!verifiedMedia && ['movie', 'series'].includes(item.kind)) await hydrateHomeFeatureArtwork(item, generation);
    if (verifiedMedia && item.kind === 'series' && seriesArtworkAlias(item.title)) await hydrateHomeFeatureArtwork(item, generation);
    const poster = firstHomeImage(item.poster);
    const posterLoaded = await preloadHomeImage(poster);
    const usedKeys = new Set(poster ? [homeImageKey(poster)] : []);
    const usedUrls = poster ? [poster] : [];
    const tmdbBackdrop = verifiedMedia && item.kind === 'series' && seriesArtworkAlias(item.title) === 'elbow-room'
      ? firstHomeImage(item.tmdbBackdropUrl) : '';
    const backdropKey = homeImageKey(tmdbBackdrop);
    const preferredBackground = backdropKey && !usedKeys.has(backdropKey) && await preloadHomeImage(tmdbBackdrop)
      ? tmdbBackdrop : '';
    if (preferredBackground) usedKeys.add(backdropKey);
    const background = verifiedMedia ? preferredBackground
      || await homeTmdbAlternative(item, usedUrls, usedKeys, generation)
      || (tab === 'continueWatching' ? await homeDistinctImage([
        item.tmdbBackdropUrl, item.tmdbBackgroundImageUrl, item.backdrop,
        item.tmdbFeatureImageUrl, item.featureImageUrl, ...(item.homeArtworkCandidates || []),
      ], usedKeys) : '') : '';
    if (background && !usedUrls.includes(background)) usedUrls.push(background);
    let feature = verifiedMedia && tab !== 'continueWatching'
      ? await homeTmdbAlternative(item, usedUrls, usedKeys, generation) : '';
    if (!feature && !verifiedMedia) feature = await homeDistinctImage([
      item.tmdbFeatureImageUrl, item.featureImageUrl, item.backdrop, item.tmdbBackgroundImageUrl,
      ...(item.homeArtworkCandidates || []),
    ], usedKeys);
    if (generation !== state.homeLoadGeneration) return;
    item.homeReadyPosterUrl = posterLoaded ? poster : '';
    item.homePosterPrepared = true;
    const swapRankedArtwork = ['movies', 'series', 'topRated'].includes(tab);
    item.homeReadyFeatureUrl = swapRankedArtwork
      ? background || feature || item.homeReadyPosterUrl
      : feature || background || item.homeReadyPosterUrl;
    item.homeReadyBackgroundUrl = swapRankedArtwork
      ? feature || background || item.homeReadyPosterUrl
      : background || item.homeReadyPosterUrl;
    if (background) item.tmdbBackgroundImageUrl = background;
    item.homeVisualsReady = true;
    item.homeBackgroundPrepared = verifiedMedia;
    if (cacheKey) {
      homeVisualCache.set(cacheKey, {
        poster: item.poster, tmdbPosterUrl: item.tmdbPosterUrl, tmdbBackdropUrl: item.tmdbBackdropUrl,
        tmdbFeatureImageUrl: item.tmdbFeatureImageUrl, tmdbBackgroundImageUrl: item.tmdbBackgroundImageUrl,
        tmdbSynopsis: item.tmdbSynopsis, synopsis: item.synopsis,
        tmdbRating: item.tmdbRating, sourceRating: item.sourceRating,
        premiere: item.premiere, trailer: item.trailer,
        mappedEpisodeCount: item.mappedEpisodeCount, homeIptvHydrated: item.homeIptvHydrated,
        homeReadyPosterUrl: item.homeReadyPosterUrl, homeReadyFeatureUrl: item.homeReadyFeatureUrl,
        homeReadyBackgroundUrl: item.homeReadyBackgroundUrl,
        homePosterPrepared: true, homeVisualsReady: true, homeBackgroundPrepared: true,
      });
      if (homeVisualCache.size > 60) homeVisualCache.delete(homeVisualCache.keys().next().value);
    }
  })();
  try { await item.homeVisualsPromise; }
  finally { item.homeVisualsPromise = null; }
}

async function selectHomeSelection(item, tab) {
  if (elements.suggestionsDialog.open) elements.suggestionsDialog.close();
  const request = ++state.homeSelectionRequest;
  const generation = state.homeLoadGeneration;
  const row = homeRows().find(candidate => candidate.key === tab);
  if (!row) return;
  if (['continueWatching', 'movies', 'series', 'topRated'].includes(tab)) {
    state.homeTab = tab;
    state.homeSelection = item;
    renderHomeSelection();
    if (tab === 'continueWatching' && item) void loadHomeSuggestions(item).catch(() => {});
    void preloadHomeRowPosters(row.items);
    if (item && (!item.homeIptvHydrated || !item.homeVisualsReady || !item.homeBackgroundPrepared)) {
      void (async () => {
        if (!item.homeIptvHydrated) {
          const token = await api.currentToken(state.auth);
          await hydrateHomeItemFromIptv(item, token, generation);
          if (request === state.homeSelectionRequest && generation === state.homeLoadGeneration
            && state.activeSection === 'home' && state.homeTab === tab && state.homeSelection === item) renderHomeSelection();
        }
        await prepareHomeSelection(item, generation, tab);
        if (request === state.homeSelectionRequest && generation === state.homeLoadGeneration
          && state.activeSection === 'home' && state.homeTab === tab && state.homeSelection === item) renderHomeSelection();
      })().catch(() => {});
    }
    return;
  }
  await Promise.all([preloadHomeRowPosters(row.items), prepareHomeSelection(item, generation, tab)]);
  if (request !== state.homeSelectionRequest || generation !== state.homeLoadGeneration
    || state.activeSection !== 'home' || !state.session) return;
  state.homeTab = tab;
  state.homeSelection = item;
  renderHome();
}

async function hydrateHomeTmdbRatings() {
  const session = state.session;
  const rows = homeRows().filter(row => ['movies', 'series', 'topRated', 'continueWatching'].includes(row.key));
  const items = rows.flatMap(row => row.items.slice(0, HOME_CARD_LIMIT));
  const unique = [...new Map(items.filter(item => ['movie', 'series'].includes(item.kind) && !item.tmdbRating)
    .map(item => [`${item.kind}:${item.homeId || item.id}`, item])).values()];
  if (!unique.length) return;
  try {
    const data = await api.homeTmdbRatings(state.auth, session, unique);
    if (state.session !== session) return;
    const ratings = data?.ratings || {};
    for (const item of items) {
      const rating = Number(ratings[`${item.kind}:${item.homeId || item.id}`]);
      if (!Number.isFinite(rating) || rating <= 0 || rating > 10) continue;
      item.tmdbRating = rating;
      item.sourceRating = rating;
      const cached = homeVisualCache.get(homeVisualCacheKey(item));
      if (cached) { cached.tmdbRating = rating; cached.sourceRating = rating; }
    }
    if (state.activeSection === 'home' && state.homeSelection && items.includes(state.homeSelection)) renderHomeSelection();
  } catch { /* A nota do catálogo permanece disponível se o TMDB falhar. */ }
}

async function warmRankedHomeRows(generation, idToken = '') {
  const rankedRows = homeRows().filter(row => ['continueWatching', 'movies', 'series', 'topRated'].includes(row.key));
  const targets = rankedRows.flatMap(row => row.items.slice(0, HOME_CARD_LIMIT).map(item => ({ item, tab: row.key })));
  if (!targets.length) return;
  void Promise.allSettled(rankedRows.map(row => preloadHomeRowPosters(row.items)));
  void hydrateHomeTmdbRatings();
  const token = idToken || await api.currentToken(state.auth).catch(() => '');
  if (!token) return;
  let next = 0;
  await Promise.allSettled(Array.from({ length: Math.min(4, targets.length) }, async () => {
    while (next < targets.length && generation === state.homeLoadGeneration) {
      const { item, tab } = targets[next++];
      try {
        await hydrateHomeItemFromIptv(item, token, generation);
        if (state.activeSection === 'home' && state.homeTab === tab && state.homeSelection === item) renderHomeSelection();
      } catch { /* Os demais títulos continuam carregando. */ }
    }
  }));
  next = 0;
  await Promise.allSettled(Array.from({ length: Math.min(4, targets.length) }, async () => {
    while (next < targets.length && generation === state.homeLoadGeneration) {
      const { item, tab } = targets[next++];
      try {
        await prepareHomeSelection(item, generation, tab);
        if (state.activeSection === 'home' && state.homeTab === tab && state.homeSelection === item) renderHomeSelection();
      } catch { /* Um título indisponível não bloqueia o preparo dos demais. */ }
    }
  }));
}

function startHomeWarm(generation, idToken = '') {
  if (homeWarmPromise) return;
  const pending = warmRankedHomeRows(generation, idToken);
  homeWarmPromise = pending;
  void pending.finally(() => { if (homeWarmPromise === pending) homeWarmPromise = null; });
}

async function enterHomeView(force = false) {
  if (!state.session) return;
  collapseExtraMenu();
  const cachedSelection = state.homeSelection;
  const generation = state.homeData && !force ? state.homeLoadGeneration : ++state.homeLoadGeneration;
  state.homeSelectionRequest += 1;
  state.activeSection = 'home'; state.adultView = false; state.homeSelection = null;
  beginSectionNavigation();
  for (const nav of [elements.channelsNav, elements.moviesNav, elements.seriesNav, elements.showsNav, elements.adultNav]) nav.classList.remove('active');
  elements.homeNav.classList.add('active');
  elements.heading.textContent = 'Home';
  setHomeLayout(true);
  if (state.homeData && !force) {
    state.homeSelection = cachedSelection;
    elements.status.textContent = ''; elements.status.parentElement.hidden = true;
    renderHome();
    if (state.homeTab === 'continueWatching' && state.homeSelection) {
      void loadHomeSuggestions(state.homeSelection).catch(() => {});
    }
    startHomeWarm(generation);
    return true;
  }
  elements.status.textContent = 'Carregando sua Home...'; elements.status.parentElement.hidden = false; elements.status.classList.remove('error');
  try {
    const idToken = await api.currentToken(state.auth);
    const [metrics, continuing, news] = await Promise.all([
      api.homeData(state.auth, state.session).catch(() => ({})),
      api.playbackContinue(state.auth, state.session).catch(() => null),
      api.news(state.auth, state.session).catch(() => ({ items: [] })),
    ]);
    if (generation !== state.homeLoadGeneration || state.activeSection !== 'home' || !state.session) return;
    const remoteContinue = Array.isArray(continuing?.items) ? continuing.items : [];
    const continuingRows = uniqueContinueWatching(remoteContinue.length ? remoteContinue : playbackProgress.continueItems());
    const movieMetricRows = [...(metrics.movies || []), ...(metrics.topRatedMovies || []),
      ...continuingRows.filter(item => item.kind !== 'series').map(item => ({ id: item.homeId || item.id }))];
    const seriesMetricRows = [...(metrics.series || []), ...(metrics.topRatedSeries || []),
      ...continuingRows.filter(item => item.kind === 'series').map(item => ({ id: item.homeId || item.id }))];
    const [moviesRaw, seriesRaw] = await Promise.all([
      requestHomeCatalogByIds('movie', movieMetricRows.map(item => item.id), idToken).catch(() => []),
      requestHomeCatalogByIds('series', seriesMetricRows.map(item => item.id), idToken).catch(() => []),
    ]);
    if (generation !== state.homeLoadGeneration || state.activeSection !== 'home' || !state.session) return;
    // A Home trabalha com no máximo cinco IDs específicos por faixa. O backend já
    // cruza esses IDs com o índice IPTV completo; baixar a primeira página do catálogo
    // aqui deixava itens fora dos primeiros 60 dependentes de snapshots antigos.
    const movieCatalog = mapHomeCatalog(moviesRaw, 'movie', metrics.movies || []);
    const seriesCatalog = mapHomeCatalog(seriesRaw, 'series', [...(metrics.series || []),
      ...continuingRows.filter(item => item.kind === 'series' && item.extraSeries === true).map(item => ({
        ...item, id: item.homeId, plays: 0,
      }))]);
    const movies = sortHomeMostWatched(uniqueHomeTitles(movieCatalog));
    const series = sortHomeMostWatched(uniqueHomeTitles(seriesCatalog));
    const topRatedMovies = sortHomeBestRated(uniqueHomeTitles(mapHomeCatalog(moviesRaw, 'movie', metrics.topRatedMovies || [])));
    const topRatedSeries = sortHomeBestRated(uniqueHomeTitles(mapHomeCatalog(seriesRaw, 'series', metrics.topRatedSeries || [])));
    const catalogByKey = new Map([...movieCatalog, ...seriesCatalog].map(item => [`${item.kind}:${item.id}`, item]));
    const continueWatching = continuingRows.slice(0, HOME_CARD_LIMIT).map(raw => {
      const kind = raw.kind === 'series' ? 'series' : 'movie';
      const homeId = String(raw.homeId || raw.id || '');
      const catalog = catalogByKey.get(`${kind}:${homeId}`) || {};
      return {
        ...catalog, id: String(raw.id || ''), homeId, kind, source: String(raw.source || kind),
        maintenance: raw.maintenance === true || catalog.maintenance === true
          || (raw.localFallback === true && !catalog.id && raw.extraSeries !== true),
        extraSeries: raw.extraSeries === true || catalog.extraSeries === true,
        title: String(catalog.title || raw.title || raw.episodeTitle || ''), episodeTitle: String(raw.episodeTitle || ''),
        poster: kind === 'series' && seriesArtworkAlias(catalog.title || raw.title) === 'sea-of-love'
          ? '' : firstHomeImage(catalog.poster, raw.poster),
        position: Number(raw.position) || 0, duration: Number(raw.duration) || 0,
        plays: Math.max(1, Number(raw.profilePlays) || Number(catalog.plays) || 0), continueWatching: true,
        extension: String(raw.extension || catalog.extension || 'mp4'),
      };
    }).filter(item => (/^\d{1,20}$/.test(item.id) && /^\d{1,20}$/.test(item.homeId))
      || (item.extraSeries && /^[a-z0-9-]{3,128}$/i.test(item.id) && /^tmdb-\d{1,20}$/.test(item.homeId)));
    await Promise.allSettled(continueWatching.map(async item => {
      if (item.kind === 'series') {
        if (item.extraSeries) {
          const result = await api.extraSeriesEpisodes(state.auth, state.session, item.homeId);
          if (generation !== state.homeLoadGeneration || state.activeSection !== 'home') return;
          const episodes = Array.isArray(result.episodes) ? result.episodes : [];
          const episode = episodes.find(candidate => String(candidate.id) === item.id);
          if (!episode || episode.maintenance) throw new Error('EXTRA_EPISODE_UNAVAILABLE');
          item.mappedEpisodeCount = episodes.length;
          item.episodeTitle = String(episode.name || item.episodeTitle || '').trim();
          item.season = String(episode.season || '1');
          item.episodeNumber = Number(episode.number) || '';
          item.continueEpisodeLabel = `Temporada ${item.season} Episódio ${item.episodeNumber || '?'}${item.episodeTitle ? ` ${item.episodeTitle}` : ''}`;
          return;
        }
        let details = null;
        for (let attempt = 0; attempt < 1 && !details; attempt += 1) {
          details = await postBackendJson('/api/tv', idToken, {
            action: 'get_series_info', extra: { series_id: item.homeId }, adult: false,
          }, AbortSignal.timeout(8_000)).catch(() => null);
        }
        if (!details) throw new Error('SERIES_DETAILS_UNAVAILABLE');
        if (generation !== state.homeLoadGeneration || state.activeSection !== 'home') return;
        item.mappedEpisodeCount = seriesEpisodeCount(details);
        const info = details?.info && typeof details.info === 'object' ? details.info : {};
        const seriesData = details?.series_data && typeof details.series_data === 'object' ? details.series_data : {};
        let episode = null;
        let season = '';
        for (const [seasonName, episodes] of Object.entries(details?.episodes || {})) {
          const match = Array.isArray(episodes) ? episodes.find(candidate => String(candidate.id) === item.id) : null;
          if (match) { episode = match; season = seasonName; break; }
        }
        const artworkAlias = seriesArtworkAlias(item.title);
        if (!artworkAlias) item.title = String(info.name || info.title || seriesData.name || seriesData.title || item.title).trim();
        item.episodeTitle = String(episode?.title || episode?.info?.name || item.episodeTitle).trim();
        item.season = season;
        item.episodeNumber = episode?.episode_num || episode?.info?.episode_num || '';
        item.continueEpisodeLabel = `Temporada ${season || '?'} Epis\u00f3dio ${item.episodeNumber || '?'}${item.episodeTitle ? ` ${item.episodeTitle}` : ''}`;
        item.synopsis = synopsisText(info) || synopsisText(seriesData) || synopsisText(details)
          || item.synopsis || seriesSynopsisFallback(item.title);
        item.poster = artworkAlias === 'sea-of-love' ? firstHomeImage(item.tmdbPosterUrl)
          : firstHomeImage(item.tmdbPosterUrl, info.cover_big, info.cover, seriesData.cover_big, seriesData.cover, item.poster);
        item.backdrop = artworkAlias === 'sea-of-love' ? firstHomeImage(item.tmdbBackdropUrl)
          : firstHomeImage(item.tmdbBackdropUrl, info.backdrop_path, info.backdrop, seriesData.backdrop_path, seriesData.backdrop, item.backdrop);
        return;
      }
      const details = await fetchMovieDetails(item.homeId, AbortSignal.timeout(12_000));
      if (generation !== state.homeLoadGeneration || state.activeSection !== 'home') return;
      item.synopsis = synopsisFrom(details) || item.synopsis;
      item.trailer = trailerFrom(details);
      item.poster = firstHomeImage(details.stream_icon, details.movie_image, details.cover_big, item.poster);
      item.backdrop = firstHomeImage(details.backdrop_path, details.backdrop, item.backdrop);
    }));
    for (const item of continueWatching.filter(candidate => candidate.kind === 'series')) {
      if (!String(item.title || '').trim()) item.title = 'S\u00e9rie em andamento';
      if (!String(item.continueEpisodeLabel || '').trim()) {
        const episodeName = String(item.episodeTitle || '').trim();
        item.continueEpisodeLabel = episodeName ? `Epis\u00f3dio ${episodeName}` : 'Epis\u00f3dio em andamento';
      }
    }
    if (generation !== state.homeLoadGeneration || state.activeSection !== 'home' || !state.session) return;
    const newItems = (Array.isArray(news.items) ? news.items : []).slice(0, HOME_CARD_LIMIT).map(item => ({
      id: `news-${String(item.id || '')}`, kind: 'news', title: String(item.title || ''),
      poster: firstHomeImage(item.cardImage), featureImageUrl: firstHomeImage(item.featureImage),
      synopsis: String(item.synopsis || ''), information: String(item.information || ''),
    })).filter(item => item.title && item.poster);
    const firstRow = continueWatching.length ? continueWatching : movies;
    if (!continueWatching.length) {
      await Promise.allSettled(firstRow.slice(0, HOME_CARD_LIMIT).map(item => hydrateHomeItemFromIptv(item, idToken, generation)));
    }
    if (generation !== state.homeLoadGeneration || state.activeSection !== 'home' || !state.session) return;
    state.homeData = {
      movies, series, topRatedMovies, topRatedSeries,
      topRated: sortHomeBestRated([...topRatedMovies, ...topRatedSeries]),
      continueWatching, newItems,
    };
    state.homeTab = continueWatching.length ? 'continueWatching' : 'movies';
    const featured = (continueWatching.length ? continueWatching : movies)[0];
    state.homeSelection = featured || null;
    startHomeWarm(generation, idToken);
    if (continueWatching.length) {
      await Promise.all([preloadHomeRowPosters(firstRow), prepareHomeSelection(featured, generation, state.homeTab)]);
      if (generation !== state.homeLoadGeneration || state.activeSection !== 'home' || !state.session) return;
    }
    elements.status.textContent = ''; elements.status.parentElement.hidden = true;
    renderHome();
    if (continueWatching.length && featured) void loadHomeSuggestions(featured).catch(() => {});
    if (!continueWatching.length) {
      void Promise.all([preloadHomeRowPosters(firstRow), prepareHomeSelection(featured, generation, state.homeTab)])
        .then(() => {
          if (generation === state.homeLoadGeneration && state.activeSection === 'home'
            && state.homeSelection === featured) renderHome();
        }).catch(() => {});
    }
    const unresolvedSeries = continueWatching.filter(item => item.kind === 'series' && item.title === 'S\u00e9rie em andamento');
    if (unresolvedSeries.length) void postBackendJson('/api/tv', idToken, {
      action: 'get_series', extra: {}, adult: false,
    }, AbortSignal.timeout(30_000)).then(async fullCatalog => {
      const seriesById = new Map((Array.isArray(fullCatalog) ? fullCatalog : [])
        .map(seriesItem => [String(seriesItem.series_id || seriesItem.id || ''), seriesItem]));
      for (const item of unresolvedSeries) {
        const seriesItem = seriesById.get(String(item.homeId)) || {};
        item.title = String(seriesItem.name || seriesItem.title || item.title).trim();
        const artworkAlias = seriesArtworkAlias(item.title);
        item.poster = artworkAlias === 'sea-of-love' ? ''
          : firstHomeImage(item.tmdbPosterUrl, seriesItem.cover_big, seriesItem.cover, seriesItem.stream_icon, item.poster);
        if (artworkAlias === 'sea-of-love') { item.backdrop = ''; item.tmdbFeatureImageUrl = ''; }
        item.synopsis = synopsisText(seriesItem) || item.synopsis;
        item.homePosterPrepared = false;
        item.homeVisualsReady = false;
        item.backgroundRequested = false;
      }
      await Promise.all([preloadHomeRowPosters(continueWatching),
        prepareHomeSelection(state.homeSelection, generation, state.homeTab)]);
      if (generation === state.homeLoadGeneration && state.activeSection === 'home' && state.session) renderHome();
    }).catch(() => {});
    return true;
  } catch (error) {
    if (generation !== state.homeLoadGeneration || state.activeSection !== 'home') return;
    elements.status.textContent = `N\u00e3o foi poss\u00edvel carregar a Home (${readableError(error)}).`;
    elements.status.parentElement.hidden = false; elements.status.classList.add('error');
    return false;
  }
}

async function loadMovieCatalog() {
  if (state.catalog) return state.catalog;
  if (state.catalogLoad) return state.catalogLoad;
  if (state.catalogWarmup) {
    await state.catalogWarmup;
    if (state.catalog) return state.catalog;
  }
  const auth = state.auth;
  state.catalogLoad = (async () => {
    const idToken = await api.currentToken(auth);
    const catalog = await movieCatalogPage(idToken, { offset: 0, limit: 1, query: '', category: ALL_CATEGORY, adult: state.adultView, favoriteIds: state.favorites });
    if (state.auth !== auth) throw new Error('A sessao mudou durante o carregamento.');
    state.catalog = { adult: state.adultView, patterns: catalog.patterns || [] };
    state.categories = Array.isArray(catalog.categories) ? [...catalog.categories] : [];
    return state.catalog;
  })().finally(() => { state.catalogLoad = null; });
  return state.catalogLoad;
}

async function enterMovieView(adult = false) {
  collapseExtraMenu();
  setHomeLayout(false); elements.homeNav.classList.remove('active');
  state.activeSection = 'movies';
  state.adultView = adult;
  selectAdultSubmenu(adult ? 'movies' : '');
  beginSectionNavigation();
  elements.moviesNav.classList.toggle('active', !adult); elements.seriesNav.classList.remove('active'); elements.showsNav.classList.remove('active'); elements.channelsNav.classList.remove('active'); elements.adultNav.classList.toggle('active', adult);
  elements.heading.textContent = adult ? 'Filmes Adulto' : 'Filmes';
  elements.searchLabel.setAttribute('aria-label', adult ? 'Buscar filmes adultos' : 'Buscar filmes');
  elements.search.placeholder = adult ? 'Buscar filmes adultos...' : 'Buscar filmes...'; elements.search.value = '';
  if (!state.session) return;
  if (!state.catalog || state.catalog.adult !== adult) {
    state.catalog = null;
    elements.status.textContent = 'Carregando catalogo de filmes...'; elements.status.parentElement.hidden = false;
    try { await loadMovieCatalog(); }
    catch (error) {
      if (state.activeSection !== 'movies') return;
      elements.status.textContent = `Nao foi possivel carregar filmes (${readableError(error)}).`;
      elements.status.classList.add('error'); return;
    }
  }
  if (state.activeSection !== 'movies' || !state.session) return;
  renderCategoryFilters(); applyFilters();
}
async function enterSeriesView(adult = false) {
  if (!state.session) return;
  collapseExtraMenu();
  setHomeLayout(false); elements.homeNav.classList.remove('active');
  state.activeSection = 'series';
  state.adultView = adult;
  selectAdultSubmenu(adult ? 'series' : '');
  beginSectionNavigation();
  elements.moviesNav.classList.remove('active'); elements.seriesNav.classList.toggle('active', !adult); elements.showsNav.classList.remove('active'); elements.channelsNav.classList.remove('active'); elements.adultNav.classList.toggle('active', state.adultView);
  elements.heading.textContent = state.adultView ? 'Séries Adulto' : 'Séries';
  elements.searchLabel.setAttribute('aria-label', state.adultView ? 'Buscar séries adultas' : 'Buscar séries');
  elements.search.placeholder = state.adultView ? 'Buscar séries adultas...' : 'Buscar séries...'; elements.search.value = '';
  elements.status.textContent = 'Carregando catálogo de séries…'; elements.status.parentElement.hidden = false;
  try {
    if (state.catalogWarmup) await state.catalogWarmup;
    if (state.activeSection !== 'series' || !state.session) return;
    const idToken = await api.currentToken(state.auth);
    if (!state.seriesCatalog || state.seriesCatalog.adult !== state.adultView) {
      const [catalog, adultExtras] = await Promise.all([
        seriesCatalogPage(idToken, { offset: 0, limit: 1, query: '', category: ALL_CATEGORY, adult: state.adultView, favoriteIds: state.favorites }),
        state.adultView
          ? api.extraCatalog(state.auth, state.session, { category: 'hotshort', page: 1, limit: 1, query: '', adult: true })
          : Promise.resolve(null),
      ]);
      state.seriesCatalog = { adult: state.adultView, categories: catalog.categories || [], segments: [], patterns: [] };
      state.adultExtraCatalog = adultExtras ? {
        categories: (adultExtras.categories || []).map(category => ({
          id: String(category.id || category.category_id || ''),
          name: String(category.name || category.category_name || ''),
          total: Math.max(0, Number(category.total) || 0),
        })).filter(category => category.id && category.name),
      } : null;
    }
    if (state.activeSection !== 'series' || !state.session) return;
    elements.status.textContent = '';
    elements.status.parentElement.hidden = true;
    elements.status.classList.remove('error');
    renderCategoryFilters(); applyFilters();
  } catch (error) {
    if (state.activeSection !== 'series') return;
    elements.status.textContent = `Não foi possível carregar séries (${readableError(error)}).`;
    elements.status.parentElement.hidden = false;
    elements.status.classList.add('error');
  }
}

async function enterLiveView(adult = false) {
  if (!state.session) return;
  collapseExtraMenu();
  setHomeLayout(false); elements.homeNav.classList.remove('active');
  state.activeSection = 'live';
  state.adultView = adult;
  selectAdultSubmenu(adult ? 'channels' : '');
  beginSectionNavigation();
  elements.channelsNav.classList.toggle('active', !adult);
  elements.moviesNav.classList.remove('active'); elements.seriesNav.classList.remove('active'); elements.showsNav.classList.remove('active');
  elements.adultNav.classList.toggle('active', state.adultView);
  elements.heading.textContent = state.adultView ? 'Canais Adulto' : 'Canais';
  elements.searchLabel.setAttribute('aria-label', state.adultView ? 'Buscar canais adultos' : 'Buscar canais');
  elements.search.placeholder = state.adultView ? 'Buscar canais adultos...' : 'Buscar canais...';
  elements.search.value = '';
  elements.status.textContent = 'Carregando catálogo de canais...';
  elements.status.parentElement.hidden = false; elements.status.classList.remove('error');
  try {
    const idToken = await api.currentToken(state.auth);
    if (!state.liveCatalog || state.liveCatalog.adult !== state.adultView || selectedLiveFavorites() === null) {
      const adultView = state.adultView;
      const catalog = await liveCatalogPage(idToken, {
        offset: 0, limit: PAGE_SIZE, query: '',
        category: adultView ? ALL_CATEGORY : LIVE_FAVORITES_CATEGORY,
        adult: adultView,
        favoriteIds: state.favorites, liveFavoriteIds: selectedLiveFavorites(),
      });
      state.liveCatalog = { adult: adultView, categories: catalog.categories || [] };
      if (!adultView && selectedLiveFavorites() === null) {
        setSelectedLiveFavorites(catalog.liveFavoriteIds || catalog.items.map(item => item.stream_id));
      }
    }
    if (state.activeSection !== 'live' || !state.session) return;
    elements.status.textContent = ''; elements.status.parentElement.hidden = true;
    renderCategoryFilters(); applyFilters();
  } catch (error) {
    if (state.activeSection !== 'live') return;
    elements.status.textContent = `Não foi possível carregar canais (${readableError(error)}).`;
    elements.status.parentElement.hidden = false; elements.status.classList.add('error');
  }
}

async function enterShowsView() {
  if (!state.session) return;
  collapseExtraMenu();
  setHomeLayout(false); elements.homeNav.classList.remove('active');
  state.activeSection = 'shows';
  beginSectionNavigation();
  elements.showsNav.classList.add('active');
  elements.channelsNav.classList.remove('active'); elements.moviesNav.classList.remove('active');
  elements.seriesNav.classList.remove('active'); elements.adultNav.classList.toggle('active', state.adultView);
  elements.heading.textContent = 'Shows';
  elements.searchLabel.setAttribute('aria-label', 'Buscar shows');
  elements.search.placeholder = 'Buscar shows...'; elements.search.value = '';
  if (!state.showCatalog) {
    elements.status.textContent = 'Carregando catálogo de shows...';
    elements.status.parentElement.hidden = false; elements.status.classList.remove('error');
    try {
      const auth = state.auth;
      const idToken = await api.currentToken(auth);
      const catalog = await showsCatalog(idToken);
      if (state.activeSection !== 'shows' || !state.session || auth !== state.auth) return;
      state.showCatalog = catalog;
    } catch (error) {
      if (state.activeSection !== 'shows') return;
      elements.status.textContent = `Não foi possível carregar shows (${readableError(error)}).`;
      elements.status.parentElement.hidden = false; elements.status.classList.add('error');
      return;
    }
  }
  elements.status.textContent = ''; elements.status.parentElement.hidden = true; elements.status.classList.remove('error');
  renderCategoryFilters(); applyFilters();
}

async function enterExtraView(section, preferredCategory = 'reelshort') {
  if (!state.session || !['extras', 'games'].includes(section)) return;
  setHomeLayout(false); elements.homeNav.classList.remove('active');
  window.clearTimeout(extraLoadingTimer);
  extraLoadingTimer = 0;
  if (activeGameFrame) void closeEmbeddedGame(false);
  state.activeSection = section;
  state.extraPreferredCategory = ['series-extra', 'filmes-extra'].includes(preferredCategory)
    ? preferredCategory : 'vertical-mininovelas';
  state.adultView = false;
  beginSectionNavigation();
  elements.grid.setAttribute('aria-busy', 'true');
  if (section !== 'games') stopGameMusic();
  elements.extrasNav.classList.add('active');
  elements.extrasNav.setAttribute('aria-expanded', 'true');
  elements.extraTypes.hidden = false;
  elements.mininovelasNav.classList.toggle('active', section === 'extras' && preferredCategory === 'reelshort');
  elements.extraSeriesNav.classList.toggle('active', section === 'extras' && preferredCategory === 'series-extra');
  elements.extraMoviesNav.classList.toggle('active', section === 'extras' && preferredCategory === 'filmes-extra');
  for (const nav of [elements.channelsNav, elements.moviesNav, elements.seriesNav, elements.showsNav, elements.adultNav]) nav.classList.remove('active');
  elements.heading.textContent = section === 'games' ? 'Games' : preferredCategory === 'series-extra' ? 'Séries Extra' : preferredCategory === 'filmes-extra' ? 'Filmes Extra' : 'Mininovelas Verticais';
  elements.searchLabel.setAttribute('aria-label', section === 'games' ? 'Buscar games' : preferredCategory === 'series-extra' ? 'Buscar Séries Extra' : preferredCategory === 'filmes-extra' ? 'Buscar Filmes Extra' : 'Buscar mininovelas verticais');
  elements.search.placeholder = section === 'games' ? 'Buscar games...' : preferredCategory === 'series-extra' ? 'Buscar Séries Extra...' : preferredCategory === 'filmes-extra' ? 'Buscar Filmes Extra...' : 'Buscar mininovelas...';
  elements.search.value = '';
  elements.searchLabel.classList.toggle('hidden', section === 'games');
  elements.categoryStrip.classList.toggle('hidden', section === 'games');
  if (elements.viewButtons[0]) elements.viewButtons[0].parentElement.classList.add('hidden');
  elements.grid.classList.toggle('game-mode', section === 'games');
  elements.status.textContent = '';
  elements.status.parentElement.hidden = true;
  elements.status.classList.remove('error');
  extraLoadingTimer = window.setTimeout(() => {
    if (state.activeSection !== section || !elements.grid.hasAttribute('aria-busy')) return;
    elements.status.textContent = 'Carregando conteúdo...';
    elements.status.parentElement.hidden = false;
  }, 250);
  try {
    const auth = state.auth;
    if (section === 'extras') {
      const catalog = await api.extraCatalog(auth, state.session, { category: '', submenu: state.extraPreferredCategory, page: 1, limit: 1, query: '' });
      if (state.auth !== auth) throw new Error('A sessão mudou durante o carregamento.');
      state.extraCatalog = {
        categories: Array.isArray(catalog.categories)
          ? catalog.categories.map(category => ({
            id: String(category.id || category.category_id || ''),
            name: String(category.name || category.category_name || ''),
            total: Math.max(0, Number(category.total) || 0),
            submenuId: String(category.submenuId || ''),
          })).filter(category => category.id && category.name)
          : [],
        games: EXTRA_GAMES_FALLBACK,
      };
    } else if (section === 'games' && !state.extraCatalog) {
      state.extraCatalog = { categories: [], games: EXTRA_GAMES_FALLBACK };
    }
    if (state.activeSection !== section || !state.session) return;
    window.clearTimeout(extraLoadingTimer);
    extraLoadingTimer = 0;
    elements.grid.removeAttribute('aria-busy');
    elements.status.parentElement.hidden = true;
    renderCategoryFilters();
    applyFilters();
    if (section === 'games') {
      elements.status.textContent = 'Os games são executados por serviços externos e não fazem parte do pacote do EVOTV.';
      elements.status.parentElement.hidden = false;
    }
  } catch (error) {
    if (state.activeSection !== section) return;
    window.clearTimeout(extraLoadingTimer);
    extraLoadingTimer = 0;
    elements.grid.removeAttribute('aria-busy');
    elements.status.textContent = `Não foi possível carregar conteúdo extra (${readableError(error)}).`;
    elements.status.parentElement.hidden = false;
    elements.status.classList.add('error');
  }
}

function collapseExtraMenu() {
  window.clearTimeout(extraLoadingTimer);
  extraLoadingTimer = 0;
  if (activeGameFrame) void closeEmbeddedGame(false);
  elements.grid.removeAttribute('aria-busy');
  if (elements.status.textContent === 'Carregando conteúdo...') elements.status.parentElement.hidden = true;
  stopGameMusic();
  elements.extrasNav.setAttribute('aria-expanded', 'false');
  elements.extraTypes.hidden = true;
  elements.extrasNav.classList.remove('active');
  elements.mininovelasNav.classList.remove('active');
  elements.extraSeriesNav.classList.remove('active');
  elements.extraMoviesNav.classList.remove('active');
  elements.searchLabel.classList.remove('hidden');
  elements.categoryStrip.classList.remove('hidden');
  if (elements.viewButtons[0]) elements.viewButtons[0].parentElement.classList.remove('hidden');
  elements.grid.classList.remove('game-mode');
}

function setAdultMenuExpanded(expanded) {
  const visible = expanded === true && !elements.adultNav.hidden;
  elements.adultNav.setAttribute('aria-expanded', String(visible));
  elements.adultTypes.hidden = !visible;
}

function selectAdultSubmenu(section = '') {
  const active = state.adultView && section;
  elements.adultChannelsNav.classList.toggle('active', active === 'channels');
  elements.adultSeriesNav.classList.toggle('active', active === 'series');
  elements.adultMoviesNav.classList.toggle('active', active === 'movies');
  if (!active) setAdultMenuExpanded(false);
}

function renderProfileSettings() {
  elements.profileSettingsList.replaceChildren(...state.profileSettings.profiles.map((profile) => {
    const row = document.createElement('div'); row.className = 'profile-settings-row'; row.dataset.profile = String(profile.profile);
    const number = document.createElement('strong'); number.textContent = String(profile.profile);
    const nameLabel = document.createElement('label'); nameLabel.className = 'field'; nameLabel.innerHTML = '<span>NOME</span>';
    const name = document.createElement('input'); name.className = 'profile-setting-name'; name.value = profile.name; name.maxLength = 60; name.required = true; nameLabel.append(name);
    const pinLabel = document.createElement('label'); pinLabel.className = 'field'; pinLabel.innerHTML = '<span>NOVO PIN OPCIONAL</span>';
    const pin = document.createElement('input'); pin.className = 'profile-setting-pin'; pin.type = 'password'; pin.maxLength = 128; pin.autocomplete = 'new-password'; pinLabel.append(pin);
    row.append(number, nameLabel, pinLabel); return row;
  }));
}

function renderParentalProfiles() {
  elements.parentalProfiles.replaceChildren(...state.parentalSettings.profiles.map((profile) => {
    const row = document.createElement('label'); row.className = 'parental-profile';
    const name = document.createElement('span'); name.textContent = `${profile.name}${profile.profile === 1 ? ' principal' : ''}`;
    const select = document.createElement('select'); select.dataset.profile = String(profile.profile);
    for (const [value, label] of [['free', 'Liberado'], ['pin', 'Pedir PIN'], ['hidden', 'Oculto e bloqueado']]) {
      const option = document.createElement('option'); option.value = value; option.textContent = label; select.append(option);
    }
    select.value = profile.adultMode; row.append(name, select); return row;
  }));
}

async function openProfileSettings() {
  if (state.busy || state.session?.profile !== 1) return;
  setBusy(true);
  try {
    const settings = await api.profileSettings(state.auth, state.session);
    state.profileSettings = { ...settings, profiles: settings.profiles.map(item => ({ ...item, pin: '' })) };
    renderProfileSettings(); elements.profileSettingsError.textContent = ''; elements.profileSettingsDialog.showModal();
  } catch (error) { notice(readableError(error)); }
  finally { setBusy(false); }
}

async function openParentalSettings() {
  if (state.busy || state.session?.profile !== 1) return;
  setBusy(true);
  try {
    state.parentalMode = 'settings'; state.parentalSettings = await api.parentalSettings(state.auth, state.session);
    renderParentalProfiles(); elements.parentalTitle.textContent = 'Controle parental';
    elements.parentalDescription.textContent = 'Escolha o acesso adulto de cada perfil. O mesmo PIN protege estas configurações.';
    elements.parentalOptions.hidden = false; elements.parentalCurrentField.hidden = !state.parentalSettings.configured;
    elements.parentalPin.disabled = !state.parentalSettings.configured; elements.parentalPin.required = state.parentalSettings.configured;
    elements.parentalNewPin.required = !state.parentalSettings.configured;
    elements.parentalNewPinLabel.textContent = state.parentalSettings.configured ? 'Novo PIN opcional' : 'Definir PIN 4 a 8 números';
    elements.parentalSubmit.textContent = 'SALVAR PERMISSÕES'; elements.parentalSubmit.disabled = false;
    elements.parentalPin.value = ''; elements.parentalNewPin.value = '';
    elements.parentalError.textContent = ''; elements.parentalDialog.showModal();
  } catch (error) { notice(readableError(error)); }
  finally { setBusy(false); }
}

async function openAdultSection() {
  collapseExtraMenu();
  if (!state.session?.adultVisible || state.session?.parental?.adultMode === 'hidden') return notice('Conteúdo adulto oculto neste perfil.');
  if (state.session.adultAllowed || state.session.parental?.adultMode === 'free') {
    const expanded = elements.adultNav.getAttribute('aria-expanded') === 'true';
    setAdultMenuExpanded(!expanded);
    if (!expanded && !state.adultView) await enterSeriesView(true);
    return;
  }
  if (state.busy) return;
  setBusy(true);
  try {
    const controls = await api.parental(state.auth, state.session);
    state.parentalMode = 'unlock'; state.session.parental = controls;
    elements.parentalTitle.textContent = 'Liberar conteúdo adulto';
    elements.parentalDescription.textContent = controls.configured ? 'Digite o PIN definido pelo perfil principal.' : 'O perfil principal ainda não definiu um PIN.';
    elements.parentalOptions.hidden = true; elements.parentalCurrentField.hidden = false; elements.parentalPin.disabled = false;
    elements.parentalPin.required = true; elements.parentalPinLabel.textContent = 'PIN'; elements.parentalSubmit.textContent = 'LIBERAR';
    elements.parentalPin.value = ''; elements.parentalNewPin.value = ''; elements.parentalError.textContent = '';
    elements.parentalSubmit.disabled = !controls.configured; elements.parentalDialog.showModal(); elements.parentalPin.focus();
  } catch (error) { notice(readableError(error)); }
  finally { setBusy(false); }
}

function setPasswordVisibility(visible) {
  elements.password.type = visible ? 'text' : 'password';
  elements.passwordVisibility.textContent = visible ? 'Ocultar' : 'Exibir';
  elements.passwordVisibility.setAttribute('aria-label', visible ? 'Ocultar senha' : 'Exibir senha');
  elements.passwordVisibility.setAttribute('aria-pressed', String(visible));
}

elements.passwordVisibility.addEventListener('click', () => {
  setPasswordVisibility(elements.password.type === 'password');
  elements.password.focus({ preventScroll: true });
});

elements.loginForm.addEventListener('submit', async (event) => {
  event.preventDefault(); if (state.busy) return;
  const login = elements.username.value.trim(); const password = elements.password.value;
  if (!login || !password) { elements.loginError.textContent = 'Informe login e senha para continuar.'; return; }
  setBusy(true); elements.loginError.textContent = ''; elements.loginButton.firstElementChild.textContent = 'ENTRANDO...';
  try {
    state.auth = await api.signIn(login, password);
    await validatePublishedAppVersion(state.auth);
    state.account = await api.account(state.auth);
    scheduleLoginExpiry(state.auth);
    state.rememberDevice = elements.rememberLogin.checked;
    if (state.rememberDevice) {
      try { localStorage.setItem(SAVED_LOGIN_KEY, state.auth.login); } catch { /* opcional */ }
      try { await saveRememberedCredentials(state.auth.login, password); }
      catch { notice('Não foi possível guardar login e senha neste aparelho.'); }
      await persistAuthOnDevice();
    } else await forgetDevice(state.auth.login);
    elements.password.value = ''; renderProfiles(); elements.profileError.textContent = ''; showScreen('profiles');
  } catch (error) { state.auth = null; state.account = null; elements.loginError.textContent = readableError(error); }
  finally { elements.loginButton.firstElementChild.textContent = 'ENTRAR'; setBusy(false); }
});
elements.loginLogoButton.addEventListener('click', () => { void openContactsDialog(); });

elements.profilePinForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  showProfileLoading();
  const profile = state.pendingProfile;
  const pin = elements.profilePin.value;
  const rememberPin = elements.rememberProfilePin.checked;
  if (elements.profilePinDialog.open) elements.profilePinDialog.close();
  await waitForProfileLoadingPaint();
  if (state.busy || !state.auth || !profile) {
    hideProfileLoading();
    if (state.auth && profile) resumeProfilePinDialog();
    return;
  }
  if (pin.length < 4 || pin.length > 128) {
    hideProfileLoading();
    resumeProfilePinDialog('Digite o PIN deste perfil (4 a 128 caracteres).');
    return;
  }
  void selectProfileWithPin(profile, pin, rememberPin);
});

elements.rememberLogin.addEventListener('change', () => {
  state.rememberDevice = elements.rememberLogin.checked;
  if (!state.rememberDevice) void forgetDevice();
});

elements.profileSettingsButton.addEventListener('click', () => { void openProfileSettings(); });
elements.parentalSettingsButton.addEventListener('click', () => { void openParentalSettings(); });

elements.profileSettingsDialog.querySelector('form').addEventListener('submit', async (event) => {
  event.preventDefault(); if (state.busy || !state.profileSettings) return;
  const profiles = $$('#profile-settings-list .profile-settings-row').map(row => ({
    profile: Number(row.dataset.profile), name: row.querySelector('.profile-setting-name').value.trim(), pin: row.querySelector('.profile-setting-pin').value,
  }));
  if (profiles.some(item => !item.name)) { elements.profileSettingsError.textContent = 'Defina o nome de todos os perfis.'; return; }
  if (profiles.some(item => item.pin && item.pin.length < 4)) { elements.profileSettingsError.textContent = 'Use PINs com 4 a 128 caracteres.'; return; }
  setBusy(true); elements.profileSettingsError.textContent = '';
  try {
    const result = await api.saveProfileSettings(state.auth, state.session, { revision: state.profileSettings.revision, profiles });
    await clearProfilePins(state.auth.login).catch(() => {});
    await persistAuthOnDevice();
    state.account.profileNames = result.profileNames; elements.profileSettingsDialog.close(); endLocalProfile(); renderProfiles();
    elements.profileError.textContent = 'Perfis atualizados. Digite o PIN para continuar.'; showScreen('profiles');
  } catch (error) { elements.profileSettingsError.textContent = readableError(error); }
  finally { setBusy(false); }
});

elements.parentalForm.addEventListener('submit', async (event) => {
  event.preventDefault(); if (state.busy || !state.session) return;
  const currentPin = elements.parentalPin.value; const newPin = elements.parentalNewPin.value;
  if (!validParentalPin(currentPin) && (state.parentalMode === 'unlock' || elements.parentalPin.required)) {
    elements.parentalError.textContent = 'Informe o PIN de 4 a 8 números.'; return;
  }
  if (state.parentalMode === 'settings' && (elements.parentalNewPin.required || newPin) && !validParentalPin(newPin)) {
    elements.parentalError.textContent = 'Defina um PIN de 4 a 8 números.'; return;
  }
  setBusy(true); elements.parentalError.textContent = '';
  const parentalSession = state.session;
  let restartParentalWatcherOnError = false;
  try {
    if (state.parentalMode === 'unlock') {
      stopSessionWatcher(); restartParentalWatcherOnError = true;
      const unlocked = await api.unlockParental(state.auth, parentalSession, currentPin);
      if (state.session !== parentalSession) throw new Error('A sessão do perfil mudou. Digite o PIN novamente.');
      if ((parentalSession.parental?.adultMode === 'free' || unlocked.parental?.adultMode === 'free') && unlocked.pinVerified !== true) {
        throw new Error('Para proteger esta pasta com PIN, selecione “Pedir PIN” nas permissões deste perfil.');
      }
      Object.assign(parentalSession, unlocked);
      await persistAuthOnDevice();
      elements.parentalDialog.close(); updateSessionUi(); setAdultMenuExpanded(true); enterSeriesView(true); startSessionWatcher(); notice('Conteúdo adulto liberado.');
    } else {
      const profiles = $$('#parental-profiles select').map(select => ({ profile: Number(select.dataset.profile), adultMode: select.value }));
      stopSessionWatcher(); restartParentalWatcherOnError = true;
      await api.saveParental(state.auth, parentalSession, { profiles, expectedRevision: state.parentalSettings.revision, currentPin, newPin });
      if (state.session !== parentalSession) throw new Error('A sessão do perfil mudou. Reabra o controle parental.');
      restartParentalWatcherOnError = false;
      elements.parentalDialog.close(); endLocalProfile(); renderProfiles(); elements.profileError.textContent = 'Permissões salvas. Escolha o perfil novamente.'; showScreen('profiles');
    }
  } catch (error) {
    if (restartParentalWatcherOnError && state.session === parentalSession) startSessionWatcher(1_000);
    elements.parentalError.textContent = readableError(error);
  }
  finally { setBusy(false); elements.parentalSubmit.disabled = false; }
});

$$('[data-close-dialog]').forEach(button => button.addEventListener('click', () => {
  if (state.busy) return; const dialog = button.closest('dialog'); if (dialog?.open) dialog.close();
}));
elements.backToLogin = $('#back-to-login');
elements.backToLogin.addEventListener('click', () => { void logout(); });
elements.switchProfile.addEventListener('click', () => { void returnToProfiles(); });
elements.logout.addEventListener('click', () => { void logout(); });
elements.profilePhotoButton.addEventListener('click', () => {
  elements.profilePhotoInput.value = '';
  elements.profilePhotoInput.click();
});
elements.profilePhotoInput.addEventListener('change', async () => {
  const file = elements.profilePhotoInput.files?.[0];
  if (!file) return;
  elements.profilePhotoButton.disabled = true;
  notice('Enviando a foto do perfil...');
  try {
    const imageDataUrl = await makeProfileAvatarDataUrl(file);
    const result = await api.saveProfileAvatar(state.auth, state.session, imageDataUrl);
    const avatarUrl = safeProfileAvatar(result.avatarUrl);
    if (!avatarUrl) throw new Error('O servidor retornou uma foto inválida.');
    state.session.avatarUrl = avatarUrl;
    if (!Array.isArray(state.account.profileAvatars)) state.account.profileAvatars = [];
    state.account.profileAvatars[Number(state.session.profile) - 1] = avatarUrl;
    saveLocalProfileAvatar(state.session.profile, imageDataUrl);
    renderProfileAvatar(avatarUrl);
    notice('Foto do perfil atualizada para todos os dispositivos.');
  } catch (error) { notice(readableError(error)); }
  finally { elements.profilePhotoButton.disabled = false; }
});
const paymentView = { session: null, config: null, checkout: null, busy: false };
const paymentCurrency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

function paymentDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '—';
}

function paymentHttpsUrl(value) {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

function setPaymentBusy(busy) {
  paymentView.busy = busy;
  for (const button of [elements.paymentGenerate, elements.paymentRefresh, elements.paymentCopy, elements.paymentReopenProfile]) {
    button.disabled = busy;
  }
}

function renderPaymentCheckout(checkout, subscription = null) {
  paymentView.checkout = checkout || null;
  const paid = ['RECEIVED', 'RECEIVED_IN_CASH'].includes(String(checkout?.status || '').toUpperCase());
  const expired = checkout && Date.parse(checkout.expiresAt || '') <= Date.now();
  elements.paymentChargeStatus.textContent = paid ? 'Pago' : expired ? 'Expirada' : checkout ? 'Pendente' : 'Sem cobrança';
  const pixCode = String(checkout?.pix?.payload || '');
  const pixImage = String(checkout?.pix?.encodedImage || '');
  const invoiceUrl = paymentHttpsUrl(checkout?.invoiceUrl);
  elements.paymentCheckout.hidden = !checkout || paid || expired || (!pixCode && !invoiceUrl);
  elements.paymentPixCode.value = pixCode;
  elements.paymentPixCode.hidden = !pixCode;
  elements.paymentCopy.hidden = !pixCode;
  elements.paymentCheckout.querySelector('label').hidden = !pixCode;
  elements.paymentQr.hidden = !pixImage || paid || expired;
  if (!elements.paymentQr.hidden) elements.paymentQr.src = `data:image/png;base64,${pixImage}`;
  else elements.paymentQr.removeAttribute('src');
  elements.paymentInvoice.hidden = !invoiceUrl;
  if (invoiceUrl) elements.paymentInvoice.href = invoiceUrl;
  else elements.paymentInvoice.removeAttribute('href');
  elements.paymentGenerate.hidden = !paymentView.config?.paymentRequired || (checkout && !expired) || paid;
  elements.paymentRefresh.hidden = !checkout || paid;
  elements.paymentReopenProfile.hidden = !paid;
  if (paid) {
    state.account.billingRestricted = false;
    elements.paymentStatus.textContent = subscription?.validUntil
      ? `Pagamento confirmado pelo GateGuard. Acesso liberado até ${new Date(subscription.validUntil).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}. Reabra o perfil para atualizar a sessão.`
      : 'Pagamento confirmado pelo GateGuard. Reabra o perfil para atualizar a sessão.';
  } else if (expired) {
    elements.paymentStatus.textContent = 'O código Pix expirou. Gere uma nova cobrança ou verifique se o pagamento anterior foi confirmado.';
  } else if (checkout) {
    elements.paymentStatus.textContent = 'Cobrança pendente no GateGuard. Após pagar, clique em Verificar pagamento.';
  } else {
    elements.paymentStatus.textContent = 'Confira o resumo e gere sua cobrança Pix.';
  }
}

async function openPaymentDialog() {
  if (!state.auth || state.session?.profile !== 1 || paymentView.busy) return;
  const session = state.session;
  paymentView.session = session; paymentView.config = null; paymentView.checkout = null;
  elements.paymentError.textContent = '';
  elements.paymentStatus.textContent = 'Carregando dados da assinatura...';
  elements.paymentSummary.hidden = true; elements.paymentCheckout.hidden = true;
  elements.paymentGenerate.hidden = true; elements.paymentRefresh.hidden = true; elements.paymentReopenProfile.hidden = true;
  if (!elements.paymentDialog.open) elements.paymentDialog.showModal();
  setPaymentBusy(true);
  try {
    const config = await api.paymentConfig(state.auth, session);
    if (state.session !== session) return;
    paymentView.config = config;
    const logoUrl = paymentHttpsUrl(config.brand?.logoUrl);
    elements.paymentBrandLogo.hidden = !logoUrl;
    if (logoUrl) elements.paymentBrandLogo.src = logoUrl;
    else elements.paymentBrandLogo.removeAttribute('src');
    elements.paymentPlan.textContent = String(config.accountType || state.account.accountType || 'EVOTV');
    elements.paymentLogin.textContent = String(state.auth.login || 'Não informado');
    elements.paymentCustomerName.textContent = String(state.account.customerName || profileName(1));
    elements.paymentProfiles.textContent = String(state.account.screens || 1);
    elements.paymentValue.textContent = paymentCurrency.format(Number(config.value) || 0);
    elements.paymentDueDate.textContent = config.paymentRequired ? paymentDate(config.dueDate) : 'Não se aplica';
    elements.paymentBillingDay.textContent = config.paymentRequired && /^\d{4}-\d{2}-(\d{2})$/.test(config.dueDate)
      ? String(Number(config.dueDate.slice(8, 10))) : 'Não se aplica';
    elements.paymentChargeStatus.textContent = 'Sem cobrança';
    elements.paymentSummary.hidden = false;
    if (!config.paymentRequired) {
      elements.paymentStatus.textContent = config.message || 'Este plano não precisa de pagamento.';
      return;
    }
    const result = await api.paymentStatus(state.auth, session);
    if (state.session !== session) return;
    renderPaymentCheckout(result.checkout, result.subscription);
  } catch (error) {
    if (state.session === session) {
      elements.paymentStatus.textContent = 'Não foi possível carregar o pagamento.';
      elements.paymentError.textContent = readableError(error);
    }
  } finally { setPaymentBusy(false); }
}

async function updatePayment(create) {
  if (paymentView.busy || !paymentView.config?.paymentRequired || state.session !== paymentView.session) return;
  const session = paymentView.session;
  setPaymentBusy(true); elements.paymentError.textContent = '';
  elements.paymentStatus.textContent = create ? 'Gerando cobrança Pix no GateGuard...' : 'Consultando pagamento no GateGuard...';
  try {
    const result = create
      ? await api.paymentCheckout(state.auth, session)
      : await api.paymentStatus(state.auth, session);
    if (state.session !== session) return;
    renderPaymentCheckout(create ? result : result.checkout, result.subscription);
  } catch (error) {
    if (state.session === session) {
      elements.paymentStatus.textContent = 'Não foi possível atualizar o pagamento.';
      elements.paymentError.textContent = readableError(error);
    }
  } finally { setPaymentBusy(false); }
}

elements.paymentSystem.addEventListener('click', () => { void openPaymentDialog(); });
elements.paymentGenerate.addEventListener('click', () => { void updatePayment(true); });
elements.paymentRefresh.addEventListener('click', () => { void updatePayment(false); });
elements.paymentCopy.addEventListener('click', async () => {
  const code = elements.paymentPixCode.value;
  if (!code) return;
  try { await navigator.clipboard.writeText(code); notice('Código Pix copiado.'); }
  catch { elements.paymentPixCode.select(); notice('Selecione e copie o código Pix.'); }
});
elements.paymentReopenProfile.addEventListener('click', () => {
  elements.paymentDialog.close(); void returnToProfiles('Pagamento confirmado. Abra o perfil para atualizar o acesso.');
});
elements.accountMenuToggle.addEventListener('click', () => {
  setAccountMenuOpen(elements.accountMenuPanel.hidden);
});
elements.accountMenuPanel.addEventListener('click', (event) => {
  if (event.target.closest('button')) setAccountMenuOpen(false);
});
document.addEventListener('click', (event) => {
  if (!event.target.closest('.pc-account-menu')) setAccountMenuOpen(false);
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !elements.accountMenuPanel.hidden) {
    event.preventDefault(); setAccountMenuOpen(false, true);
  }
});
window.addEventListener('resize', () => {
  if (!elements.accountMenuPanel.hidden) positionAccountMenuPanel();
});
elements.homeNav.addEventListener('click', () => { void enterHomeView(); });
elements.channelsNav.addEventListener('click', () => { void enterLiveView(false); });
elements.moviesNav.addEventListener('click', () => enterMovieView(false));
elements.seriesNav.addEventListener('click', () => { void enterSeriesView(false); });
elements.showsNav.addEventListener('click', () => { void enterShowsView(); });
elements.extrasNav.addEventListener('click', () => {
  const expanded = elements.extrasNav.getAttribute('aria-expanded') === 'true';
  elements.extrasNav.setAttribute('aria-expanded', String(!expanded));
  elements.extraTypes.hidden = expanded;
});
elements.mininovelasNav.addEventListener('click', () => { void enterExtraView('extras'); });
elements.extraSeriesNav.addEventListener('click', () => { void enterExtraView('extras', 'series-extra'); });
elements.extraMoviesNav.addEventListener('click', () => { void enterExtraView('extras', 'filmes-extra'); });
elements.adultNav.addEventListener('click', () => { void openAdultSection(); });
elements.adultChannelsNav.addEventListener('click', () => { setAdultMenuExpanded(true); void enterLiveView(true); });
elements.adultSeriesNav.addEventListener('click', () => { setAdultMenuExpanded(true); void enterSeriesView(true); });
elements.adultMoviesNav.addEventListener('click', () => { setAdultMenuExpanded(true); void enterMovieView(true); });
elements.closeSeries.addEventListener('click', closeSeriesDetails);
elements.seriesDialog.addEventListener('cancel', (event) => { event.preventDefault(); closeSeriesDetails(); });
elements.seriesDialog.addEventListener('click', (event) => {
  if (event.target === elements.seriesDialog) closeSeriesDetails();
});
elements.favoriteSeries.addEventListener('click', () => {
  if (!state.activeSeries) return;
  toggleFavorite({ ...state.activeSeries, kind: 'series' });
  syncSeriesFavoriteControls();
});
elements.suggestionsSeries.addEventListener('click', () => {
  const series = state.activeSeries;
  const id = String(series?.homeId || series?.series_id || series?.id || '');
  const supportedId = /^\d{1,20}$/.test(id) || (series?.evo_extra_series === true && /^tmdb-\d{1,20}$/.test(id));
  if (!series || !supportedId) return;
  void openHomeSuggestions({
    ...series, id, homeId: id, kind: 'series', title: series.name || series.title || 'esta série',
    poster: firstHomeImage(series.cover, series.cover_big, series.stream_icon, series.poster),
  }, 'details');
});
elements.rateSeries.addEventListener('click', () => { void toggleRating('series'); });
elements.favoriteEpisodesFilter.addEventListener('click', () => {
  state.favoriteEpisodesOnly = !state.favoriteEpisodesOnly;
  syncSeriesFavoriteControls();
  renderEpisodes(state.seriesSeason);
});
elements.seriesTrailer.addEventListener('click', () => {
  if (elements.seriesTrailer.getAttribute('aria-disabled') === 'true') return;
  const url = elements.seriesTrailer.dataset.url;
  if (url) window.open(url, '_blank', 'noopener,noreferrer');
});
$$('.future-section').forEach(button => button.addEventListener('click', () => notice(`${button.dataset.future} já está estruturado e será ativado quando o catálogo correspondente for adicionado.`)));

bindMainVideoEvents(elements.video);
window.addEventListener('message', handleExtensionProgressMessage);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) savePlaybackProgress(true);
  else if (state.auth?.loginExpiresAt && Date.now() >= state.auth.loginExpiresAt) void expireLogin();
});
window.addEventListener('pagehide', () => savePlaybackProgress(true));
elements.play.addEventListener('click', () => {
  if (state.selected?.kind === 'movie') {
    elements.playerSurface.classList.add('movie-preview-active');
    void togglePlayerFullscreen();
  }
  if (state.selected?.parts?.length) {
    playCustomShowPart(state.selectedShowPartIndex || 0);
    return;
  }
  if (state.selected?.kind === 'show' && elements.video.getAttribute('src')) {
    void playShowVideo();
    return;
  }
  void tryCandidate();
});
elements.rateMedia.addEventListener('click', () => { void toggleRating('movie'); });
elements.favoriteMovie.addEventListener('click', () => {
  if (state.selected?.kind !== 'movie') return;
  toggleFavorite(state.selected);
  syncMovieActions(state.selected);
});
elements.suggestionsMedia.addEventListener('click', () => {
  const item = state.selected;
  const id = String(item?.homeId || item?.stream_id || '');
  if (item?.kind !== 'movie' || !/^\d{1,20}$/.test(id) || item.evo_extra_movie) return;
  void openHomeSuggestions({ ...item, id, homeId: id, kind: 'movie', title: item.name || item.title || 'este filme' }, 'details');
});
elements.trailer.addEventListener('click', () => {
  if (elements.trailer.getAttribute('aria-disabled') === 'true') return;
  const url = elements.trailer.dataset.url;
  if (!url) return;
  window.open(url, '_blank', 'noopener,noreferrer');
});
elements.close.addEventListener('click', () => elements.modal.close());
elements.openLiveScreen.addEventListener('click', () => openLiveChannelFrame());
elements.previousEpisode.addEventListener('click', () => { void changeSeriesEpisode(-1); });
elements.nextEpisode.addEventListener('click', () => { void changeSeriesEpisode(1); });
const playerFeedback = document.createElement('div');
playerFeedback.className = 'player-feedback';
playerFeedback.setAttribute('aria-hidden', 'true');
playerFeedback.innerHTML = '<span class="player-feedback-cue player-feedback-back" data-feedback="back"><svg viewBox="0 0 24 24"><path d="m15 5-7 7 7 7"/></svg><span>−10</span></span><span class="player-feedback-cue player-feedback-center" data-feedback="center"><svg class="feedback-play-icon" viewBox="0 0 24 24"><path d="M8 5v14l11-7L8 5Z"/></svg><svg class="feedback-pause-icon" viewBox="0 0 24 24"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg></span><span class="player-feedback-cue player-feedback-forward" data-feedback="forward"><span>+10</span><svg viewBox="0 0 24 24"><path d="m9 5 7 7-7 7"/></svg></span>';
elements.playerSurface.append(playerFeedback);
function flashPlayerFeedback(kind) {
  const cue = playerFeedback.querySelector(`[data-feedback="${kind === 'play' || kind === 'pause' ? 'center' : kind}"]`);
  if (!cue) return;
  if (kind === 'play' || kind === 'pause') cue.dataset.state = kind;
  cue.classList.remove('is-active');
  void cue.offsetWidth;
  cue.classList.add('is-active');
}
function toggleVideoPlayback() {
  if (elements.video.paused) { void elements.video.play().catch(() => {}); flashPlayerFeedback('play'); }
  else { elements.video.pause(); flashPlayerFeedback('pause'); }
}
function seekVideoBySeconds(seconds) {
  if (!['series', 'movie', 'show'].includes(state.selected?.kind)) return;
  const duration = Number(elements.video.duration);
  if (!Number.isFinite(duration) || duration <= 0) return;
  try {
    elements.video.currentTime = Math.max(0, Math.min(duration, elements.video.currentTime + seconds));
    flashPlayerFeedback(seconds > 0 ? 'forward' : 'back');
  } catch { /* a mídia ainda não permite avançar */ }
}
elements.seriesPlay.addEventListener('click', toggleVideoPlayback);
elements.seriesSeek.addEventListener('input', () => {
  const duration = elements.video.duration;
  if (Number.isFinite(duration) && duration > 0) elements.video.currentTime = duration * Number(elements.seriesSeek.value) / 1000;
});
elements.seriesMute.addEventListener('click', () => {
  elements.video.muted = !elements.video.muted;
  if (!elements.video.muted && elements.video.volume === 0) elements.video.volume = 0.6;
  syncSeriesPlayerControls();
});
elements.seriesVolume.addEventListener('input', () => {
  elements.video.volume = Number(elements.seriesVolume.value);
  elements.video.muted = elements.video.volume === 0;
  syncSeriesPlayerControls();
});
function isPlayerFullscreen() {
  return document.fullscreenElement === elements.playerSurface
    || elements.playerSurface.classList.contains('screen-maximized');
}
function syncPlayerFullscreenState() {
  const active = isPlayerFullscreen();
  elements.seriesFullscreen.setAttribute('aria-label', active ? 'Sair da tela cheia' : 'Tela cheia');
  elements.seriesFullscreen.title = active ? 'Sair da tela cheia' : 'Tela cheia';
  syncExtensionFullscreenState();
}
function focusPlayerForKeyboard() {
  if (!elements.extensionPlayer.hidden && state.extensionProgressToken) {
    elements.extensionPlayer.focus({ preventScroll: true });
    elements.extensionPlayer.contentWindow?.postMessage({
      type: 'evotv-player-focus', token: state.extensionProgressToken,
    }, '*');
  } else if (!elements.video.hidden) {
    elements.playerSurface.tabIndex = -1;
    elements.playerSurface.focus({ preventScroll: true });
  }
}
async function togglePlayerFullscreen() {
  if (document.fullscreenElement && elements.playerSurface.contains(document.fullscreenElement)) {
    await document.exitFullscreen().catch(() => {});
  } else if (elements.playerSurface.classList.contains('screen-maximized')) {
    elements.playerSurface.classList.remove('screen-maximized');
  } else {
    try {
      if (!elements.playerSurface.requestFullscreen) throw new Error('FULLSCREEN_UNAVAILABLE');
      await elements.playerSurface.requestFullscreen();
    } catch {
      elements.playerSurface.classList.add('screen-maximized');
    }
  }
  syncPlayerFullscreenState();
  focusPlayerForKeyboard();
}
function syncExtensionFullscreenState() {
  if (!state.extensionProgressToken || elements.extensionPlayer.hidden) return;
  elements.extensionPlayer.contentWindow?.postMessage({
    type: 'evotv-player-fullscreen-state', token: state.extensionProgressToken,
    active: isPlayerFullscreen(),
  }, '*');
}
elements.seriesFullscreen.addEventListener('click', () => { void togglePlayerFullscreen(); });
let playerClickTimer = 0;
elements.video.addEventListener('click', (event) => {
  if (event.button !== 0 || event.detail !== 1 || !elements.modal.open || elements.video.hidden) return;
  window.clearTimeout(playerClickTimer);
  playerClickTimer = window.setTimeout(() => {
    playerClickTimer = 0;
    if (!elements.modal.open || elements.video.hidden) return;
    toggleVideoPlayback();
  }, 400);
});
elements.video.addEventListener('dblclick', (event) => {
  event.preventDefault();
  window.clearTimeout(playerClickTimer);
  playerClickTimer = 0;
  void togglePlayerFullscreen();
});
document.addEventListener('keydown', (event) => {
  if (!['Space', 'ArrowLeft', 'ArrowRight'].includes(event.code)
    || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
    || !elements.modal.open || elements.video.hidden) return;
  if (event.target instanceof Element && event.target.closest('button, input, textarea, select, a, [contenteditable]')) return;
  if (event.code === 'Space' && event.repeat) return;
  if (state.selected?.kind === 'live' && event.code !== 'Space') {
    event.preventDefault();
    void changeLiveChannel(event.code === 'ArrowRight' ? 1 : -1);
    return;
  }
  const duration = Number(elements.video.duration);
  if (event.code !== 'Space' && (!Number.isFinite(duration) || duration <= 0)) return;
  event.preventDefault();
  if (event.code === 'Space') {
    toggleVideoPlayback();
  } else {
    seekVideoBySeconds(event.code === 'ArrowRight' ? 10 : -10);
  }
});
document.addEventListener('fullscreenchange', syncPlayerFullscreenState);
elements.previousLiveChannel.addEventListener('click', () => { void changeLiveChannel(-1); });
elements.nextLiveChannel.addEventListener('click', () => { void changeLiveChannel(1); });
function revealMediaControls() {
  if (elements.playerToolbar.hidden && elements.seriesControls.hidden) return;
  elements.playerSurface.classList.add('media-controls-visible');
  window.clearTimeout(state.mediaControlsHideTimer);
  state.mediaControlsHideTimer = window.setTimeout(() => {
    elements.playerSurface.classList.remove('media-controls-visible');
  }, 2200);
}
for (const eventName of ['pointermove', 'pointerdown', 'touchstart', 'keydown', 'focusin']) {
  elements.playerSurface.addEventListener(eventName, revealMediaControls, { passive: eventName === 'touchstart' });
}
let playerCursorHideTimer = 0;
function schedulePlayerCursorHide(event) {
  if (event.pointerType !== 'mouse') return;
  elements.playerSurface.classList.remove('cursor-idle');
  window.clearTimeout(playerCursorHideTimer);
  if (!elements.modal.open || (elements.video.hidden && elements.extensionPlayer.hidden)) return;
  playerCursorHideTimer = window.setTimeout(() => {
    if (elements.modal.open && (!elements.video.hidden || !elements.extensionPlayer.hidden)) {
      elements.playerSurface.classList.add('cursor-idle');
    }
  }, 3000);
}
for (const eventName of ['pointerenter', 'pointermove', 'pointerdown']) {
  elements.playerSurface.addEventListener(eventName, schedulePlayerCursorHide);
}
function resetPlayerCursor() {
  window.clearTimeout(playerCursorHideTimer);
  elements.playerSurface.classList.remove('cursor-idle');
}
elements.extensionPlayer.addEventListener('pointerenter', revealMediaControls);
elements.extensionPlayer.addEventListener('pointerdown', revealMediaControls);
elements.playerSurface.addEventListener('pointerleave', () => {
  window.clearTimeout(state.mediaControlsHideTimer);
  elements.playerSurface.classList.remove('media-controls-visible');
  resetPlayerCursor();
});
const syncMediaVolume = () => {
  const muted = elements.video.muted || elements.video.volume === 0;
  elements.volumeButton.setAttribute('aria-pressed', String(muted));
  elements.volumeButton.setAttribute('aria-label', muted ? 'Ativar volume' : 'Silenciar');
  elements.volumeSlider.value = String(muted ? 0 : elements.video.volume);
};
elements.volumeButton.addEventListener('click', () => {
  if (elements.video.muted || elements.video.volume === 0) {
    elements.video.muted = false;
    if (elements.video.volume === 0) elements.video.volume = 0.6;
  } else {
    elements.video.muted = true;
  }
  syncMediaVolume();
});
elements.volumeSlider.addEventListener('input', () => {
  elements.video.volume = Number(elements.volumeSlider.value);
  elements.video.muted = elements.video.volume === 0;
  syncMediaVolume();
});
elements.video.addEventListener('volumechange', syncMediaVolume);
elements.video.addEventListener('volumechange', syncSeriesPlayerControls);
elements.maximizeScreen.addEventListener('click', () => {
  const maximized = elements.playerSurface.classList.toggle('screen-maximized');
  elements.maximizeScreen.setAttribute('aria-pressed', String(maximized));
  elements.maximizeScreen.setAttribute('aria-label', maximized ? 'Restaurar ecrã' : 'Maximizar ecrã');
  elements.maximizeScreen.title = maximized ? 'Restaurar ecrã' : 'Maximizar ecrã';
  syncPlayerFullscreenState();
  focusPlayerForKeyboard();
});
elements.modal.addEventListener('close', () => {
  window.clearTimeout(state.mediaControlsHideTimer);
  elements.playerSurface.classList.remove('media-controls-visible');
  resetPlayerCursor();
  if (state.preserveLiveOnModalClose) {
    state.preserveLiveOnModalClose = false;
    return;
  }
  const series = state.selected?.kind === 'series' && state.session ? state.activeSeries : null;
  stopPlayback();
  setMediaActionLayout(false);
  resetRatingUi('media');
  state.selected = null;
  state.liveChannelNavigation = null;
  syncLiveChannelNavigation();
  if (series) {
    if (state.activeSeriesEpisodes.length) {
      elements.seriesDialog.showModal();
      renderSeriesDetails();
    } else void openSeries(series);
  }
});
elements.search.addEventListener('input', () => {
  window.clearTimeout(state.searchTimer);
  state.searchTimer = window.setTimeout(applyFilters, 250);
});
elements.category.addEventListener('change', applyFilters);
elements.viewButtons.forEach(button => {
  button.classList.toggle('active', button.dataset.view === state.view);
  button.addEventListener('click', () => {
    state.view = button.dataset.view === 'list' ? 'list' : 'grid';
    try { localStorage.setItem('evotv-catalog-view', state.view); } catch { /* opcional */ }
    elements.viewButtons.forEach(item => item.classList.toggle('active', item === button)); renderGrid();
  });
});
elements.categoryStrip.addEventListener('wheel', (event) => {
  if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
  event.preventDefault(); elements.categoryStrip.scrollLeft += event.deltaY;
}, { passive: false });
const loadOnScroll = () => {
  if (!state.page.hasMore || state.page.loading) return;
  const contentDoesNotFillScreen = elements.grid.scrollHeight <= elements.grid.clientHeight + 1;
  const atLoadedContentEnd = elements.grid.scrollTop + elements.grid.clientHeight >= elements.grid.scrollHeight - 1;
  if (contentDoesNotFillScreen || atLoadedContentEnd) void loadCatalogPage();
};
elements.grid.addEventListener('scroll', loadOnScroll, { passive: true });

async function start() {
  if (location.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(location.hostname)) {
    const secureUrl = new URL(location.href);
    secureUrl.protocol = 'https:';
    location.replace(secureUrl.href);
    return;
  }
  clearLegacyCatalog();
  let fallbackLogin = '';
  try {
    fallbackLogin = localStorage.getItem(SAVED_LOGIN_KEY) || '';
  } catch { /* armazenamento opcional */ }
  let credentials = null;
  try { credentials = await readRememberedCredentials(); } catch { /* cofre indisponível */ }
  const savedLogin = credentials?.login || fallbackLogin;
  elements.username.value = savedLogin;
  if (credentials) elements.password.value = credentials.password;
  elements.rememberLogin.checked = true;
  state.rememberDevice = elements.rememberLogin.checked;
  showScreen('login');
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {});
}
void start();
