import { importSeriesBatchViaRelay, relayHealth } from './dramafren-import.js?v=20261204-synopsis-text';
import { setupAccessManagement, loadAccessManagement, pauseAccessManagement, resetAccessManagement } from './access-management.js?v=20261221-payment-management-1';
import { setupPaymentManagement, loadPaymentManagement, resetPaymentManagement } from './payment-management.js?v=20261221-billing-day-3';
import { setupBackupManagement, loadBackupManagement } from './backup-management.js?v=20261221-backup-1';

const FIREBASE_API_KEY = 'AIzaSyDbSMFXN6pmkqfhtBm3no2bXoAbyT_FoAo';
const LOGIN_DOMAIN = 'evotv.com.br';
const BACKEND = 'https://multimideas-evo-backend.onrender.com';
const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024;
const FIXED_DOWNLOAD_IMAGES = {
  android: '/public/imagens/img-apk-download.jpg',
  windows: '/public/imagens/img-programapc-download.jpg',
  'browser-extension': '/public/imagens/img-extensao-pwa-download.jpg',
};
const RELAY_JOB_PREFIX = 'cloudflare:';
const BACKEND_JOB_PREFIX = 'backend:';
const MODULE_LOADERS = { 'home-news': loadNewsModule, 'extra-reelshort': loadReelShortModule, 'extra-series': loadExtraSeriesModule, 'extra-movies': loadExtraMoviesModule, 'site-downloads': loadDownloadsModule, 'iptv-maintenance': loadIptvMaintenanceModule, 'access-management': async () => { hideModulePanels(); await loadAccessManagement(); }, 'payment-management': async () => { hideModulePanels(); await loadPaymentManagement(); }, 'backup': async () => { hideModulePanels(); await loadBackupManagement(); } };
const $ = selector => document.querySelector(selector);
let token = '';
let refreshToken = '';
let tokenExpiresAt = 0;
let tokenRefreshTask = null;
let authGeneration = 0;
let items = [];
let modules = [];
let uploads = 0;
let currentImportJob = '';
let downloads = [];
let reelShortCatalog = [];
let extraSeriesPreview = null;
let extraSeriesDraft = new Map();
let extraSeriesMaintenance = new Set();
let extraSeriesDurations = new Map();
let extraMoviePreview = null;
let relayOnline = false;
let relayImportController = null;

function preventSilentCredentialAccess() {
  const request = navigator.credentials?.preventSilentAccess?.();
  request?.catch?.(() => {});
}
function clearCredentials() {
  $('#login-form').reset();
  $('#login').value = '';
  $('#login').readOnly = true;
  $('#password').value = '';
  $('#password').type = 'password';
  $('#password').readOnly = true;
  $('#show-password').checked = false;
}
function unlockCredentialField(event) { event.currentTarget.readOnly = false; }
for (const field of [$('#login'), $('#password')]) {
  field.addEventListener('focus', unlockCredentialField);
  field.addEventListener('pointerdown', unlockCredentialField);
  field.addEventListener('keydown', unlockCredentialField);
  field.addEventListener('blur', () => { if (!field.value) field.readOnly = true; });
}
clearCredentials();
preventSilentCredentialAccess();
window.addEventListener('pageshow', clearCredentials);
window.addEventListener('pagehide', () => {
  if (currentImportJob.startsWith(RELAY_JOB_PREFIX)) void cancelActiveImport({ keepalive: true, quiet: true });
  clearCredentials();
});

function message(text = '', type = '') { const node = $('#status'); node.textContent = text; node.className = type; }
async function publicAssetExists(url) {
  try { return (await fetch(url, { method: 'HEAD', cache: 'no-store' })).ok; }
  catch { return false; }
}
function setReelShortImportBusy(busy) {
  $('#import-reelshort').disabled = busy;
}
function slug(value) { return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64); }
function loginEmail(value) {
  const suffix = `@${LOGIN_DOMAIN}`;
  const login = String(value || '').trim().toLowerCase().replace(new RegExp(`${suffix.replace('.', '\\.')}$`, 'i'), '');
  return login ? `${login}${suffix}` : '';
}
async function currentAdminToken() {
  if (!token) throw new Error('Sessão administrativa expirada. Entre novamente.');
  if (Date.now() < tokenExpiresAt - 60_000) return token;
  if (!refreshToken) throw new Error('Sessão administrativa expirada. Entre novamente.');
  if (!tokenRefreshTask) {
    const generation = authGeneration;
    tokenRefreshTask = (async () => {
      const response = await fetch(`https://securetoken.googleapis.com/v1/token?key=${FIREBASE_API_KEY}`, {
        method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken }),
      });
      const auth = await response.json().catch(() => ({}));
      if (!response.ok || !auth.id_token || !auth.refresh_token) throw new Error('Não foi possível renovar a sessão administrativa. Entre novamente.');
      if (generation !== authGeneration) throw new Error('A sessão administrativa foi encerrada.');
      token = auth.id_token;
      refreshToken = auth.refresh_token;
      tokenExpiresAt = Date.now() + (Number(auth.expires_in) || 3600) * 1000;
      return token;
    })().finally(() => { tokenRefreshTask = null; });
  }
  return tokenRefreshTask;
}
async function request(path, options = {}) {
  const currentToken = await currentAdminToken();
  const response = await fetch(`${BACKEND}${path}`, { ...options, headers: { authorization: `Bearer ${currentToken}`, 'content-type': 'application/json', ...(options.headers || {}) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Não foi possível concluir a operação.');
  return data;
}
setupAccessManagement(request, uploadAccessAvatar);
setupPaymentManagement(request);
setupBackupManagement(request, currentAdminToken, BACKEND);
async function refreshRelayStatus() {
  try {
    await relayHealth();
    relayOnline = true;
    setReelShortImportBusy(Boolean(currentImportJob));
    return true;
  } catch {
    relayOnline = false;
    setReelShortImportBusy(Boolean(currentImportJob));
    return false;
  }
}
async function cancelActiveImport({ quiet = false } = {}) {
  const hadActiveJob = Boolean(currentImportJob);
  const activeJob = currentImportJob;
  currentImportJob = '';
  if (!token || !hadActiveJob) return false;
  if (activeJob.startsWith(RELAY_JOB_PREFIX)) {
    relayImportController?.abort();
    relayImportController = null;
  } else if (activeJob.startsWith(BACKEND_JOB_PREFIX)) {
    await fetch(`${BACKEND}/api/admin/reelshort/import/cancel-active`, {
      method: 'POST',
      keepalive: true,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: '{}',
    }).catch(() => {});
  } else return false;
  if (!quiet) {
    $('#reelshort-status').textContent = 'Importação cancelada. As séries incompletas não foram salvas.';
    $('#reelshort-status').className = 'ignored';
    setReelShortImportBusy(false);
  }
  return true;
}
async function uploadImage(file, path = '/api/admin/news/image') {
  if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > MAX_IMAGE_UPLOAD_BYTES) throw new Error('Selecione uma imagem JPEG, PNG ou WebP de até 5 MB.');
  const response = await fetch(`${BACKEND}${path}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': file.type }, body: file });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.imageUrl) throw new Error(data.error || 'Não foi possível enviar a imagem.');
  return data.imageUrl;
}
async function uploadAccessAvatar(file) {
  if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > MAX_IMAGE_UPLOAD_BYTES) {
    throw new Error('Selecione uma foto JPEG, PNG ou WebP de até 5 MB.');
  }
  const image = await resizedImage(file, 'cardImage', 'manual', 320, 320);
  if (image.type !== 'image/jpeg' || image.size > 512 * 1024) throw new Error('A foto processada excedeu 512 KB. Escolha outra imagem.');
  const currentToken = await currentAdminToken();
  const response = await fetch(`${BACKEND}/api/admin/logins/avatar-image`, {
    method: 'POST', headers: { authorization: `Bearer ${currentToken}`, 'content-type': 'image/jpeg' }, body: image,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.avatarUrl) throw new Error(data.error || 'Não foi possível enviar a foto do perfil.');
  return data.avatarUrl;
}
async function uploadAndroidApk(file, version, title) {
  if (!file || !file.name.toLowerCase().endsWith('.apk') || file.size > 100 * 1024 * 1024) {
    throw new Error('Selecione um arquivo APK de até 100 MB.');
  }
  if (!/^\d{1,3}\.\d{1,2}\.\d{1,2}$/.test(String(version || '').trim())) {
    throw new Error('Informe a versão Android no formato X.Y.Z antes de enviar o APK.');
  }
  const params = new URLSearchParams({ version: String(version).trim(), title: String(title || '').trim() });
  const response = await fetch(`${BACKEND}/api/admin/site-downloads/android-apk?${params}`, {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/vnd.android.package-archive' }, body: file,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.downloadUrl) throw new Error(data.error || 'Não foi possível enviar o APK ao GitHub.');
  return data;
}
async function resizedImage(file, field, mode, width, height) {
  if (mode === 'original') return file;
  const automatic = field === 'featureImage' ? [1125, 400] : [600, 825];
  const targetWidth = Math.max(240, Math.min(3200, Number(mode === 'manual' ? width : automatic[0]) || automatic[0]));
  const targetHeight = Math.max(180, Math.min(2400, Number(mode === 'manual' ? height : automatic[1]) || automatic[1]));
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas'); canvas.width = targetWidth; canvas.height = targetHeight;
  const context = canvas.getContext('2d', { alpha: false });
  const scale = Math.max(targetWidth / bitmap.width, targetHeight / bitmap.height);
  const drawWidth = bitmap.width * scale, drawHeight = bitmap.height * scale;
  context.drawImage(bitmap, (targetWidth - drawWidth) / 2, (targetHeight - drawHeight) / 2, drawWidth, drawHeight);
  bitmap.close?.();
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Não foi possível redimensionar a imagem.')), 'image/jpeg', .9));
}
function automaticId() { return `novidade-${Date.now().toString(36)}-${crypto.getRandomValues(new Uint32Array(1))[0].toString(36)}`.slice(0, 64); }
function blank() { return { id: automaticId(), title: '', cardImage: '', featureImage: '', synopsis: '', information: '' }; }
function render() {
  const root = $('#cards'); root.replaceChildren();
  items.forEach((item, index) => {
    const node = $('#card-template').content.firstElementChild.cloneNode(true);
    node.querySelector('strong').textContent = `Card ${index + 1}`;
    for (const input of node.querySelectorAll('[data-field]')) {
      const field = input.dataset.field; input.value = item[field] || '';
      input.addEventListener('input', () => {
        item[field] = input.value;
        if (!item.id) item.id = automaticId();
        if (field === 'title') node.querySelector('[data-preview-title]').textContent = input.value.trim() || 'Título da novidade';
        if (field === 'synopsis') node.querySelector('[data-preview-synopsis]').textContent = input.value.trim() || 'A sinopse aparecerá aqui, sobre a imagem de destaque.';
      });
    }
    node.querySelector('[data-preview-title]').textContent = item.title || 'Título da novidade';
    node.querySelector('[data-preview-synopsis]').textContent = item.synopsis || 'A sinopse aparecerá aqui, sobre a imagem de destaque.';
    for (const image of node.querySelectorAll('[data-preview]')) image.src = item[image.dataset.preview] || '';
    for (const input of node.querySelectorAll('[data-upload]')) {
      const field = input.dataset.upload;
      const uploadStatus = node.querySelector(`[data-upload-status="${field}"]`);
      const mode = node.querySelector(`[data-resize-mode="${field}"]`);
      const manual = node.querySelector(`[data-manual-size="${field}"]`);
      mode.addEventListener('change', () => { manual.hidden = mode.value !== 'manual'; });
      if (item[field]) uploadStatus.textContent = 'Imagem atual cadastrada. Selecione outra para substituir.';
      input.addEventListener('change', async () => {
        const file = input.files?.[0]; if (!file) return;
        uploads += 1; $('#publish').disabled = true; input.disabled = true; uploadStatus.textContent = 'Enviando imagem…';
        try {
          const prepared = await resizedImage(file, field, mode.value, node.querySelector(`[data-width="${field}"]`).value, node.querySelector(`[data-height="${field}"]`).value);
          item[field] = await uploadImage(prepared); node.querySelector(`[data-preview="${field}"]`).src = item[field]; node.querySelector(`[data-remove-image="${field}"]`).hidden = false; uploadStatus.textContent = 'Imagem redimensionada, enviada e cadastrada com sucesso.';
        } catch (error) { input.value = ''; uploadStatus.textContent = error.message; }
        finally { uploads -= 1; input.disabled = false; $('#publish').disabled = uploads > 0; }
      });
    }
    for (const button of node.querySelectorAll('[data-remove-image]')) {
      const field = button.dataset.removeImage;
      button.hidden = !item[field];
      button.addEventListener('click', () => {
        item[field] = '';
        const preview = node.querySelector(`[data-preview="${field}"]`); preview.removeAttribute('src');
        const input = node.querySelector(`[data-upload="${field}"]`); input.value = '';
        node.querySelector(`[data-upload-status="${field}"]`).textContent = 'Imagem removida. Selecione outra antes de publicar.';
        button.hidden = true;
      });
    }
    node.querySelector('[data-action="up"]').disabled = index === 0;
    node.querySelector('[data-action="down"]').disabled = index === items.length - 1;
    node.querySelector('[data-action="remove"]').disabled = items.length === 1;
    node.addEventListener('click', event => {
      const action = event.target.closest('[data-action]')?.dataset.action; if (!action) return;
      if (action === 'remove') items.splice(index, 1);
      if (action === 'up' && index > 0) [items[index - 1], items[index]] = [items[index], items[index - 1]];
      if (action === 'down' && index < items.length - 1) [items[index + 1], items[index]] = [items[index], items[index + 1]];
      render();
    });
    root.append(node);
  });
  $('#add-card').disabled = items.length >= 5;
}
async function loadNewsModule() {
  hideModulePanels();
  const data = await request('/api/admin/news');
  items = Array.isArray(data.items) && data.items.length ? data.items.map(item => ({ ...item })) : [blank()];
  $('#page-title').textContent = 'Novidades da Home';
  $('#news-editor-panel').hidden = false;
  render();
}
function hideModulePanels() {
  pauseAccessManagement();
  $('#admin-home').hidden = true;
  $('#news-editor-panel').hidden = true;
  $('#reelshort-panel').hidden = true;
  $('#extra-series-panel').hidden = true;
  $('#extra-movies-panel').hidden = true;
  $('#iptv-maintenance-panel').hidden = true;
  $('#downloads-panel').hidden = true;
  $('#access-management-panel').hidden = true;
  $('#payment-management-panel').hidden = true;
  $('#backup-panel').hidden = true;
}
function reelShortLinks() {
  return $('#reelshort-links').value.split(/\r?\n/).map(value => value.trim()).filter(Boolean);
}
function normalizedStreamingName(value) {
  return String(value || '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleUpperCase('pt-BR');
}
function isKiss18Link(value) {
  try {
    const url = new URL(String(value || '').trim());
    return url.protocol === 'https:' && ['kiss18.vip', 'www.kiss18.vip'].includes(url.hostname);
  } catch { return false; }
}
const importWait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
async function waitForBackendImport(jobId) {
  const activeId = `${BACKEND_JOB_PREFIX}${jobId}`;
  while (currentImportJob === activeId) {
    const job = await request(`/api/admin/reelshort/import/${encodeURIComponent(jobId)}`);
    if (job.status === 'complete') return job;
    if (job.status === 'failed') throw new Error(job.error || 'A importação do Kiss18 falhou.');
    if (job.status === 'cancelled') throw new DOMException('Importação cancelada.', 'AbortError');
    const label = reelShortProgressLabel(job.progress || {});
    $('#reelshort-status').textContent = job.status === 'saving'
      ? `Salvando série ${Number(job.progress?.seriesIndex) || 0}/${Number(job.progress?.seriesTotal) || (job.imported?.length || 0)} no Firebase${job.progress?.name ? ` · ${job.progress.name}` : ''}…`
      : (label ? `${label} · Kiss18` : 'Preparando o catálogo do Kiss18…');
    await importWait(1_000);
  }
  throw new DOMException('Importação cancelada.', 'AbortError');
}
function normalizedCatalogText(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').trim();
}
function updateReelShortCount() {
  const count = reelShortLinks().length;
  if (currentImportJob) return;
  const node = $('#reelshort-status');
  const collection = reelShortLinks().some(link => /https:\/\/(?:www\.)?kiss18\.vip\/collections(?:\/|$)/i.test(link));
  node.textContent = count
    ? `${count} de 20 links informados.${collection ? ' A coleção será expandida e deduplicada automaticamente.' : ''}`
    : 'Nenhum link informado.';
  node.className = count > 20 ? 'error' : '';
}
function updateReelShortCategoryFilter() {
  const select = $('#reelshort-category-filter');
  const selected = select.value;
  const categories = [...new Map(reelShortCatalog.map(item => {
    const id = String(item.categoryId || normalizedCatalogText(item.streamingName).replace(/[^a-z0-9]+/g, '-'));
    return [id, { id, name: item.streamingName || 'SEM CATEGORIA' }];
  }).filter(([id]) => id)).values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const all = document.createElement('option'); all.value = ''; all.textContent = 'Todas as categorias';
  select.replaceChildren(all, ...categories.map(category => {
    const option = document.createElement('option'); option.value = category.id; option.textContent = category.name; return option;
  }));
  select.value = categories.some(category => category.id === selected) ? selected : '';
}
function renderReelShortCatalog(series) {
  if (Array.isArray(series)) {
    reelShortCatalog = series.map(item => ({ ...item }));
    updateReelShortCategoryFilter();
  }
  const search = normalizedCatalogText($('#reelshort-search').value);
  const category = $('#reelshort-category-filter').value;
  const filtered = reelShortCatalog.filter(item => {
    const itemCategory = String(item.categoryId || normalizedCatalogText(item.streamingName).replace(/[^a-z0-9]+/g, '-'));
    const searchable = normalizedCatalogText(`${item.name || ''} ${item.id || ''}`);
    return (!category || itemCategory === category) && (!search || searchable.includes(search));
  });
  $('#reelshort-total').textContent = `Total: ${reelShortCatalog.length} mininovela${reelShortCatalog.length === 1 ? '' : 's'}`;
  const filtering = Boolean(search || category);
  $('#reelshort-filter-result').textContent = filtering
    ? `${filtered.length} resultado${filtered.length === 1 ? '' : 's'} encontrado${filtered.length === 1 ? '' : 's'}.`
    : '';
  const root = $('#reelshort-catalog'); root.replaceChildren();
  for (const item of filtered) {
    const article = document.createElement('article');
    const image = document.createElement('img'); image.src = item.imageUrl || ''; image.alt = '';
    const copy = document.createElement('div'); copy.className = 'reelshort-copy';
    const title = document.createElement('strong'); title.textContent = item.name || 'Mininovela';
    const streaming = document.createElement('span'); streaming.className = 'streaming-badge'; streaming.textContent = item.streamingName || 'STREAMING NÃO INFORMADO';
    const meta = document.createElement('span'); meta.textContent = `${Number(item.totalEpisodes) || 0} episódios${item.status ? ` · ${item.status}` : ''}`;
    copy.append(title, streaming, meta); article.append(image, copy);
    if (item.id) {
      const controls = document.createElement('div'); controls.className = 'reelshort-card-actions';
      const editor = document.createElement('div'); editor.className = 'streaming-editor';
      const input = document.createElement('input'); input.value = item.streamingName || ''; input.maxLength = 40; input.setAttribute('list', 'streaming-options'); input.setAttribute('aria-label', `Streaming de ${item.name || 'mininovela'}`);
      const save = document.createElement('button'); save.type = 'button'; save.className = 'secondary'; save.textContent = 'Salvar streaming';
      save.addEventListener('click', async () => {
        const streamingName = normalizedStreamingName(input.value);
        if (!streamingName) return alert('Informe o streaming desta mininovela.');
        input.value = streamingName; input.disabled = true; save.disabled = true;
        try {
          const data = await request(`/api/admin/reelshort/${encodeURIComponent(item.id)}/streaming`, { method: 'POST', body: JSON.stringify({ streamingName }) });
          item.streamingName = data.series?.streamingName || streamingName;
          item.categoryId = data.series?.categoryId || normalizedCatalogText(item.streamingName).replace(/[^a-z0-9]+/g, '-');
          input.value = item.streamingName; streaming.textContent = item.streamingName;
          updateReelShortCategoryFilter();
          renderReelShortCatalog();
          $('#reelshort-status').textContent = `Streaming de “${item.name}” atualizado para ${item.streamingName}, sem alterar os episódios.`;
          $('#reelshort-status').className = 'success';
        } catch (error) {
          $('#reelshort-status').textContent = error.message; $('#reelshort-status').className = 'error';
        } finally { input.disabled = false; save.disabled = false; }
      });
      editor.append(input, save); controls.append(editor);
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'danger reelshort-remove'; remove.textContent = 'Excluir';
      remove.addEventListener('click', async () => {
        if (!window.confirm(`Excluir “${item.name}” do catálogo do programa de PC e do aplicativo Android? Depois será possível importar novamente.`)) return;
        remove.disabled = true;
        try {
          await request(`/api/admin/reelshort/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
          const data = await request('/api/admin/reelshort'); renderReelShortCatalog(data.series || []);
          $('#reelshort-status').textContent = `“${item.name}” foi excluída. Agora você pode corrigir o link e importar novamente.`;
          $('#reelshort-status').className = 'success';
        } catch (error) {
          $('#reelshort-status').textContent = error.message; $('#reelshort-status').className = 'error'; remove.disabled = false;
        }
      });
      controls.append(remove); article.append(controls);
    }
    root.append(article);
  }
  if (!filtered.length) root.textContent = filtering ? 'Nenhuma mininovela encontrada.' : 'Nenhuma mininovela cadastrada.';
}
function renderImportResult(job) {
  const root = $('#reelshort-results'); root.replaceChildren();
  for (const item of job.imported || []) {
    const line = document.createElement('p'); line.className = 'success';
    const unavailable = Number(item.unavailableEpisodes) || 0;
    const dramafren = Number(item.dramafrenEpisodes) || 0;
    const kiss18 = Number(item.kiss18Episodes) || 0;
    line.textContent = `✓ Importada: ${item.name}${item.streamingName ? ` · ${item.streamingName}` : ''} · ${item.totalEpisodes} episódios${dramafren ? ` · ${dramafren} via Dramafren` : ''}${kiss18 ? ` · ${kiss18} via Kiss18` : ''}${unavailable ? ` · ${unavailable} episódio(s) sem fonte ignorado(s)` : ''}`;
    root.append(line);
  }
  for (const item of job.ignored || []) {
    const line = document.createElement('p'); line.className = 'ignored'; line.textContent = `Linha ${item.index} ignorada: ${item.reason}`; root.append(line);
  }
  for (const item of job.rejected || []) {
    const line = document.createElement('p'); line.className = 'error'; line.textContent = `Linha ${item.index}: ${item.reason}`; root.append(line);
    const unavailable = Array.isArray(item.unavailableEpisodes) ? item.unavailableEpisodes : [];
    if (unavailable.length) {
      const details = document.createElement('details'); details.className = 'episode-errors'; details.open = true;
      const summary = document.createElement('summary'); summary.textContent = `${item.name || 'Mininovela'}: ${unavailable.length} episódio(s) não localizado(s)`;
      const list = document.createElement('ol');
      for (const episode of unavailable) {
        const entry = document.createElement('li');
        const message = document.createElement('span'); message.textContent = `Episódio ${Number(episode.number) || '?'} — ${episode.reason || 'Fonte indisponível.'}`;
        entry.append(message);
        try {
          const page = new URL(episode.pageUrl);
          if (page.protocol === 'https:' && ['reelshort.com', 'www.reelshort.com'].includes(page.hostname)) {
            const link = document.createElement('a'); link.href = page.href; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.textContent = 'Ver página consultada';
            entry.append(link);
          }
        } catch { /* URL ausente ou inválida */ }
        list.append(entry);
      }
      details.append(summary, list); root.append(details);
    }
  }
}
function reelShortProgressLabel(progress = {}) {
  const seriesTotal = Number(progress.seriesTotal ?? progress.total) || 0;
  if (!seriesTotal) return '';
  const seriesIndex = Math.min(Number(progress.seriesIndex ?? progress.index) || 0, seriesTotal);
  if (!seriesIndex) return `Preparando ${seriesTotal} série${seriesTotal === 1 ? '' : 's'}…`;
  let label = `Importando Série ${seriesIndex}/${seriesTotal}`;
  const episodeTotal = Number(progress.episodeTotal) || 0;
  const processedEpisodes = Math.min(Number(progress.processedEpisodes) || 0, episodeTotal);
  const currentEpisode = Math.min(processedEpisodes + (processedEpisodes < episodeTotal ? 1 : 0), episodeTotal);
  const stage = String(progress.episodeStage || '');
  const recovering = stage.startsWith('recovery-');
  const recoveryEpisode = Math.min(Number(progress.episodeNumber) || 0, episodeTotal);
  if (episodeTotal && recovering && recoveryEpisode) {
    label += ` · Recuperando Episódio ${recoveryEpisode}/${episodeTotal}`;
    const recoveryPass = Number(progress.recoveryPass) || 0;
    const recoveryPasses = Number(progress.recoveryPasses) || 0;
    if (recoveryPass && recoveryPasses) label += ` · Tentativa ${recoveryPass}/${recoveryPasses}`;
  } else if (episodeTotal) {
    label += ` · Episódio ${Math.max(currentEpisode, 1)}/${episodeTotal}`;
  }
  if (episodeTotal) label += ` · ${processedEpisodes}/${episodeTotal} processados`;
  const locatedEpisodes = Number(progress.availableEpisodes) || 0;
  if (episodeTotal) label += ` · ${locatedEpisodes} fonte${locatedEpisodes === 1 ? '' : 's'} validada${locatedEpisodes === 1 ? '' : 's'}`;
  const unavailableEpisodes = Number(progress.unavailableEpisodes) || 0;
  if (unavailableEpisodes) label += ` · ${unavailableEpisodes} ${unavailableEpisodes === 1 ? 'indisponível' : 'indisponíveis'}`;
  if (progress.sourceProvider === 'dramafren') {
    const resumeAt = Number(progress.dramafrenResumeAt) || 0;
    const waitSeconds = resumeAt > Date.now()
      ? Math.ceil((resumeAt - Date.now()) / 1000)
      : Math.ceil((Number(progress.dramafrenWaitMs) || 0) / 1000);
    if (stage.endsWith('dramafren-waiting') && waitSeconds > 0) label += ` · Dramafren: aguardando ${waitSeconds}s`;
    else if (stage.endsWith('dramafren-requesting')) label += ' · Dramafren: consultando';
    else if (Number(progress.dramafrenStatus) === 403) label += ' · Dramafren: pausa após HTTP 403';
    else label += ' · Dramafren';
  }
  if (progress.sourceProvider === 'kiss18') label += ' · Kiss18';
  if (progress.name) label += ` · ${progress.name}`;
  return label;
}
async function loadReelShortModule() {
  hideModulePanels();
  const data = await request('/api/admin/reelshort');
  $('#reelshort-search').value = '';
  $('#reelshort-category-filter').value = '';
  $('#page-title').textContent = 'Conteúdo Extra - Mininovelas';
  $('#reelshort-panel').hidden = false;
  renderReelShortCatalog(Array.isArray(data.series) ? data.series : []);
  updateReelShortCount();
  void refreshRelayStatus();
}
function extraSeriesStatus(value, type = '') {
  const node = $('#extra-series-status');
  node.textContent = value;
  node.className = `extra-series-status ${type}`.trim();
}
function renderExtraSeriesCatalog(series) {
  const root = $('#extra-series-catalog');
  root.replaceChildren();
  $('#extra-series-total').textContent = String(series.length);
  for (const item of series) {
    const card = document.createElement('article');
    const cover = document.createElement('img');
    cover.alt = '';
    cover.src = item.imageUrl || '';
    const copy = document.createElement('div');
    copy.className = 'reelshort-copy';
    const title = document.createElement('strong'); title.textContent = item.name;
    const count = document.createElement('span'); count.textContent = `${item.totalEpisodes} episódio(s) · ${item.category || 'Geral'} · TMDB ${item.tmdbId}${item.disabled ? ' · Desabilitada' : ''}`;
    copy.append(title, count);
    const actions = document.createElement('div'); actions.className = 'reelshort-card-actions';
    const nameEditor = document.createElement('div'); nameEditor.className = 'streaming-editor';
    const nameInput = document.createElement('input'); nameInput.type = 'text'; nameInput.maxLength = 180;
    nameInput.value = item.name; nameInput.setAttribute('aria-label', `Nome de ${item.name}`);
    const saveName = document.createElement('button'); saveName.className = 'secondary'; saveName.type = 'button'; saveName.textContent = 'Salvar nome';
    saveName.addEventListener('click', async () => {
      const name = nameInput.value.trim();
      if (!name) { extraSeriesStatus('Informe o nome da série.', 'error'); return; }
      saveName.disabled = true;
      try {
        await request(`/api/admin/extra-series/${encodeURIComponent(item.id)}/name`, {
          method: 'PATCH', body: JSON.stringify({ name }),
        });
        const data = await request('/api/admin/extra-series');
        renderExtraSeriesCatalog(data.series || []);
        extraSeriesStatus(`Nome atualizado para ${name}.`, 'success');
      } catch (error) { extraSeriesStatus(error.message, 'error'); saveName.disabled = false; }
    });
    nameEditor.append(nameInput, saveName);
    const categoryEditor = document.createElement('div'); categoryEditor.className = 'streaming-editor';
    const categoryInput = document.createElement('input'); categoryInput.type = 'text'; categoryInput.maxLength = 64;
    categoryInput.value = item.category || 'Geral'; categoryInput.setAttribute('aria-label', `Categoria de ${item.name}`);
    const saveCategory = document.createElement('button'); saveCategory.className = 'secondary'; saveCategory.type = 'button'; saveCategory.textContent = 'Salvar categoria';
    saveCategory.addEventListener('click', async () => {
      const category = categoryInput.value.trim();
      if (!category) { extraSeriesStatus('Informe a categoria desta série.', 'error'); return; }
      saveCategory.disabled = true;
      try {
        await request(`/api/admin/extra-series/${encodeURIComponent(item.id)}/category`, {
          method: 'PATCH', body: JSON.stringify({ category }),
        });
        const data = await request('/api/admin/extra-series');
        renderExtraSeriesCatalog(data.series || []);
        extraSeriesStatus(`Categoria de ${item.name} atualizada.`, 'success');
      } catch (error) { extraSeriesStatus(error.message, 'error'); saveCategory.disabled = false; }
    });
    categoryEditor.append(categoryInput, saveCategory);
    const edit = document.createElement('button'); edit.className = 'secondary'; edit.type = 'button'; edit.textContent = 'Editar links';
    edit.addEventListener('click', () => { $('#extra-series-tmdb').value = String(item.tmdbId); void lookupExtraSeries(); });
    const visibility = document.createElement('button'); visibility.className = 'secondary'; visibility.type = 'button';
    visibility.textContent = item.disabled ? 'Habilitar' : 'Desabilitar';
    visibility.addEventListener('click', async () => {
      visibility.disabled = true;
      try {
        await request(`/api/admin/extra-series/${encodeURIComponent(item.id)}/visibility`, {
          method: 'PATCH', body: JSON.stringify({ disabled: !item.disabled }),
        });
        const data = await request('/api/admin/extra-series');
        renderExtraSeriesCatalog(data.series || []);
        extraSeriesStatus(`Série ${item.disabled ? 'habilitada' : 'desabilitada'}.`, 'success');
      } catch (error) { extraSeriesStatus(error.message, 'error'); visibility.disabled = false; }
    });
    const remove = document.createElement('button'); remove.className = 'danger'; remove.type = 'button'; remove.textContent = 'Excluir';
    remove.addEventListener('click', async () => {
      if (!confirm(`Excluir ${item.name} e seus links de episódios do catálogo?`)) return;
      remove.disabled = true;
      try {
        await request(`/api/admin/extra-series/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
        if (extraSeriesPreview?.tmdbId === item.tmdbId) { extraSeriesPreview = null; extraSeriesDraft.clear(); extraSeriesMaintenance.clear(); extraSeriesDurations.clear(); $('#extra-series-preview').hidden = true; }
        const data = await request('/api/admin/extra-series');
        renderExtraSeriesCatalog(data.series || []);
        extraSeriesStatus('Série Extra excluída.', 'success');
      } catch (error) { extraSeriesStatus(error.message, 'error'); remove.disabled = false; }
    });
    actions.append(nameEditor, categoryEditor, edit, visibility, remove);
    card.append(cover, copy, actions);
    root.append(card);
  }
}
async function loadExtraSeriesModule() {
  hideModulePanels();
  $('#page-title').textContent = 'Conteúdo Extra - Séries Extra';
  $('#extra-series-panel').hidden = false;
  const data = await request('/api/admin/extra-series');
  renderExtraSeriesCatalog(data.series || []);
}
function renderExtraSeriesEpisodeFields() {
  if (!extraSeriesPreview) return;
  const season = Number($('#extra-series-season').value);
  const count = Number($('#extra-series-episode-count').value);
  if (!Number.isInteger(season) || season < 0 || season > 99
    || !Number.isInteger(count) || count < 1 || count > 1000) {
    extraSeriesStatus('Informe a temporada e a quantidade de episódios (1 a 1000).', 'error');
    return;
  }
  const root = $('#extra-series-episodes'); root.replaceChildren();
  const heading = document.createElement('h4'); heading.className = 'extra-series-season';
  heading.textContent = season === 0 ? 'Especiais' : `Temporada ${season}`;
  root.append(heading);
  const details = new Map(extraSeriesPreview.episodes.map(item => [`${item.season}:${item.number}`, item]));
  for (let number = 1; number <= count; number += 1) {
    const key = `${season}:${number}`;
    const episode = details.get(key);
    const row = document.createElement('div'); row.className = 'extra-series-episode';
    row.dataset.season = String(season); row.dataset.number = String(number);
    const image = document.createElement('img'); image.alt = ''; image.src = episode?.imageUrl || extraSeriesPreview.imageUrl || '';
    const info = document.createElement('span');
    const title = document.createElement('strong'); title.textContent = `E${String(number).padStart(2, '0')} · ${episode?.name || `Episódio ${number}`}`;
    const note = document.createElement('small'); note.textContent = episode?.description || 'Sem sinopse deste episódio no TMDB.';
    info.append(title, note);
    const input = document.createElement('input'); input.type = 'text'; input.className = 'extra-series-link'; input.placeholder = 'https://pixeldrain.com/api/file/ID';
    input.maxLength = 1200; input.value = extraSeriesDraft.get(key) || '';
    input.disabled = extraSeriesMaintenance.has(key);
    input.setAttribute('aria-label', `Link do Pixeldrain para temporada ${season}, episódio ${number}`);
    input.addEventListener('input', () => extraSeriesDraft.set(key, input.value.trim()));
    const durationLabel = document.createElement('label'); durationLabel.className = 'extra-series-duration';
    durationLabel.textContent = 'Duração editável · HH:MM:SS';
    const duration = document.createElement('input'); duration.type = 'text'; duration.className = 'extra-series-duration-input';
    duration.placeholder = 'HH:MM:SS'; duration.maxLength = 8; duration.inputMode = 'numeric';
    duration.pattern = '[0-9]{2}:[0-5][0-9]:[0-5][0-9]';
    const savedDuration = extraSeriesDurations.get(key) || '';
    const tmdbMinutes = Number(/^(\d{1,4})\s*min$/i.exec(String(episode?.duration || ''))?.[1] || 0);
    const tmdbEstimate = tmdbMinutes > 0 && tmdbMinutes <= 5999
      ? `${String(Math.floor(tmdbMinutes / 60)).padStart(2, '0')}:${String(tmdbMinutes % 60).padStart(2, '0')}:00` : '';
    duration.value = savedDuration || tmdbEstimate;
    duration.dataset.tmdbEstimate = savedDuration ? '' : tmdbEstimate;
    duration.setAttribute('aria-label', `Duração exata da temporada ${season}, episódio ${number}`);
    duration.addEventListener('input', () => {
      duration.dataset.edited = 'true';
      extraSeriesDurations.set(key, duration.value.trim());
    });
    durationLabel.append(duration);
    const hint = document.createElement('small');
    hint.textContent = savedDuration ? 'Duração cadastrada. Edite se necessário.'
      : tmdbEstimate ? 'TMDB aproximado: ajuste os segundos.' : 'Informe HH:MM:SS se souber a duração.';
    durationLabel.append(hint);
    const maintenanceLabel = document.createElement('label'); maintenanceLabel.className = 'extra-series-maintenance';
    const maintenance = document.createElement('input'); maintenance.type = 'checkbox'; maintenance.checked = extraSeriesMaintenance.has(key);
    maintenance.setAttribute('aria-label', `Episódio ${number} em manutenção`);
    maintenance.addEventListener('change', () => {
      input.disabled = maintenance.checked;
      if (maintenance.checked) extraSeriesMaintenance.add(key);
      else extraSeriesMaintenance.delete(key);
    });
    maintenanceLabel.append(maintenance, document.createTextNode('Em manutenção'));
    row.append(image, info, input, durationLabel, maintenanceLabel); root.append(row);
  }
  $('#extra-series-save').disabled = false;
  extraSeriesStatus(`Informe o link MP4 ou marque Em manutenção para cada episódio da temporada ${season}.`, 'success');
}
async function lookupExtraSeries() {
  const button = $('#extra-series-search');
  button.disabled = true;
  extraSeriesStatus('Consultando a série e os episódios no TMDB…');
  try {
    const data = await request('/api/admin/extra-series/preview', {
      method: 'POST', body: JSON.stringify({ tmdb: $('#extra-series-tmdb').value.trim() }),
    });
    extraSeriesPreview = data;
    $('#extra-series-preview').hidden = false;
    $('#extra-series-name').textContent = data.name;
    $('#extra-series-synopsis').textContent = data.synopsis || 'Sem sinopse no TMDB.';
    $('#extra-series-cover').src = data.imageUrl || '';
    $('#extra-series-count').textContent = `${data.episodes.length} episódio(s) no TMDB · ${data.linkedEpisodes.length} episódio(s) já cadastrado(s)`;
    const suggestions = $('#extra-series-category-suggestions');
    suggestions.replaceChildren(...(data.genres || []).map(name => new Option(name, name)));
    $('#extra-series-category').value = data.category || data.genres?.[0] || 'Geral';
    extraSeriesDraft = new Map(data.linkedEpisodes.map(item => [`${item.season}:${item.number}`, item.url]));
    extraSeriesMaintenance = new Set(data.linkedEpisodes.filter(item => item.maintenance).map(item => `${item.season}:${item.number}`));
    extraSeriesDurations = new Map(data.linkedEpisodes.map(item => [`${item.season}:${item.number}`, item.duration || '']));
    const savedSeasons = [...new Set(data.linkedEpisodes.map(item => Number(item.season)))].sort((left, right) => left - right);
    const preferredSeason = savedSeasons[0] ?? (data.episodes.some(item => item.season === 1) ? 1
      : Number(data.seasons.find(season => data.episodes.some(item => item.season === season)) ?? 1));
    $('#extra-series-season').value = String(preferredSeason);
    const tmdbNumbers = data.episodes.filter(item => item.season === preferredSeason).map(item => item.number);
    const savedNumbers = data.linkedEpisodes.filter(item => Number(item.season) === preferredSeason).map(item => Number(item.number));
    $('#extra-series-episode-count').value = savedNumbers.length ? String(Math.max(...savedNumbers))
      : tmdbNumbers.length ? String(Math.max(...tmdbNumbers)) : '';
    $('#extra-series-episodes').replaceChildren();
    $('#extra-series-save').disabled = true;
    if ($('#extra-series-episode-count').value) renderExtraSeriesEpisodeFields();
    else extraSeriesStatus('O TMDB ainda não informa episódios. Defina a quantidade e clique em Montar campos.', 'success');
  } catch (error) { extraSeriesPreview = null; extraSeriesDraft.clear(); extraSeriesMaintenance.clear(); extraSeriesDurations.clear(); $('#extra-series-preview').hidden = true; extraSeriesStatus(error.message, 'error'); }
  finally { button.disabled = false; }
}
$('#extra-series-lookup').addEventListener('submit', event => { event.preventDefault(); void lookupExtraSeries(); });
$('#extra-series-create').addEventListener('click', renderExtraSeriesEpisodeFields);
$('#extra-series-episode-count').addEventListener('input', () => { $('#extra-series-save').disabled = true; });
$('#extra-series-season').addEventListener('change', () => {
  const season = Number($('#extra-series-season').value);
  const savedNumbers = [...extraSeriesDraft.keys()].filter(key => key.startsWith(`${season}:`)).map(key => Number(key.split(':')[1]));
  const tmdbNumbers = (extraSeriesPreview?.episodes || []).filter(item => item.season === season).map(item => item.number);
  const numbers = savedNumbers.length ? savedNumbers : tmdbNumbers;
  $('#extra-series-episode-count').value = numbers.length ? String(Math.max(...numbers)) : '';
  $('#extra-series-episodes').replaceChildren();
  $('#extra-series-save').disabled = true;
  if (numbers.length) renderExtraSeriesEpisodeFields();
});
$('#extra-series-save').addEventListener('click', async () => {
  if (!extraSeriesPreview) return;
  const category = $('#extra-series-category').value.trim();
  if (!category) { extraSeriesStatus('Informe a categoria desta série.', 'error'); return; }
  const rows = [...$('#extra-series-episodes').querySelectorAll('.extra-series-episode')];
  if (!rows.length || rows.some(row => !row.querySelector('.extra-series-maintenance input').checked && !row.querySelector('.extra-series-link').value.trim())) {
    extraSeriesStatus('Informe um link MP4 ou marque Em manutenção para cada episódio.', 'error'); return;
  }
  const invalidDuration = rows.find(row => {
    const value = row.querySelector('.extra-series-duration-input').value.trim();
    return value && (!/^\d{2}:[0-5]\d:[0-5]\d$/.test(value) || value === '00:00:00');
  });
  if (invalidDuration) {
    extraSeriesStatus(`Informe a duração do episódio ${invalidDuration.dataset.number} como HH:MM:SS.`, 'error');
    invalidDuration.querySelector('.extra-series-duration-input').focus();
    return;
  }
  const season = Number($('#extra-series-season').value);
  const count = rows.length;
  for (const row of rows) {
    const key = `${row.dataset.season}:${row.dataset.number}`;
    const maintenance = row.querySelector('.extra-series-maintenance input').checked;
    extraSeriesDraft.set(key, row.querySelector('.extra-series-link').value.trim());
    const durationInput = row.querySelector('.extra-series-duration-input');
    extraSeriesDurations.set(key, durationInput.dataset.tmdbEstimate && durationInput.dataset.edited !== 'true'
      ? '' : durationInput.value.trim());
    if (maintenance) extraSeriesMaintenance.add(key);
    else extraSeriesMaintenance.delete(key);
  }
  for (const key of extraSeriesDraft.keys()) {
    const [storedSeason, number] = key.split(':').map(Number);
    if (storedSeason === season && number > count) { extraSeriesDraft.delete(key); extraSeriesMaintenance.delete(key); extraSeriesDurations.delete(key); }
  }
  const episodes = [...new Set([...extraSeriesDraft.keys(), ...extraSeriesMaintenance])].map(key => {
    const [itemSeason, number] = key.split(':').map(Number);
    const maintenance = extraSeriesMaintenance.has(key);
    return { season: itemSeason, number, maintenance, url: maintenance ? '' : extraSeriesDraft.get(key) || '',
      duration: extraSeriesDurations.get(key) || '' };
  }).filter(item => item.maintenance || item.url);
  const button = $('#extra-series-save'); button.disabled = true;
  extraSeriesStatus('Publicando série e episódios…');
  try {
    await request('/api/admin/extra-series', {
      method: 'POST', body: JSON.stringify({ tmdb: extraSeriesPreview.tmdbId, category, episodes }),
    });
    const data = await request('/api/admin/extra-series');
    renderExtraSeriesCatalog(data.series || []);
    extraSeriesStatus(`${episodes.length} episódio(s) publicados com os dados do TMDB.`, 'success');
  } catch (error) { extraSeriesStatus(error.message, 'error'); }
  finally { button.disabled = false; }
});
function extraMovieStatus(value, type = '') {
  const node = $('#extra-movies-status');
  node.textContent = value;
  node.className = `extra-series-status ${type}`.trim();
}
function renderExtraMoviesCatalog(movies) {
  const root = $('#extra-movies-catalog'); root.replaceChildren();
  $('#extra-movies-total').textContent = String(movies.length);
  for (const item of movies) {
    const card = document.createElement('article');
    const cover = document.createElement('img'); cover.alt = ''; cover.src = item.imageUrl || '';
    const copy = document.createElement('div'); copy.className = 'reelshort-copy';
    const title = document.createElement('strong'); title.textContent = item.name;
    const detail = document.createElement('span');
    detail.textContent = `${item.category || 'Geral'} · TMDB ${item.tmdbId}${item.disabled ? ' · Desabilitado' : ''}`;
    copy.append(title, detail);
    const actions = document.createElement('div'); actions.className = 'reelshort-card-actions';
    const nameEditor = document.createElement('div'); nameEditor.className = 'streaming-editor';
    const nameInput = document.createElement('input'); nameInput.type = 'text'; nameInput.maxLength = 180;
    nameInput.value = item.name; nameInput.setAttribute('aria-label', `Nome de ${item.name}`);
    const saveName = document.createElement('button'); saveName.className = 'secondary'; saveName.type = 'button'; saveName.textContent = 'Salvar nome';
    saveName.addEventListener('click', async () => {
      const name = nameInput.value.trim();
      if (!name) { extraMovieStatus('Informe o nome do filme.', 'error'); return; }
      saveName.disabled = true;
      try {
        await request(`/api/admin/extra-movies/${encodeURIComponent(item.id)}/name`, {
          method: 'PATCH', body: JSON.stringify({ name }),
        });
        const data = await request('/api/admin/extra-movies');
        renderExtraMoviesCatalog(data.movies || []);
        extraMovieStatus(`Nome atualizado para ${name}.`, 'success');
      } catch (error) { extraMovieStatus(error.message, 'error'); saveName.disabled = false; }
    });
    nameEditor.append(nameInput, saveName);
    const editor = document.createElement('div'); editor.className = 'streaming-editor';
    const categoryInput = document.createElement('input'); categoryInput.type = 'text'; categoryInput.maxLength = 64;
    categoryInput.value = item.category || 'Geral'; categoryInput.setAttribute('aria-label', `Categoria de ${item.name}`);
    const saveCategory = document.createElement('button'); saveCategory.className = 'secondary'; saveCategory.type = 'button'; saveCategory.textContent = 'Salvar categoria';
    saveCategory.addEventListener('click', async () => {
      const category = categoryInput.value.trim();
      if (!category) { extraMovieStatus('Informe a categoria do filme.', 'error'); return; }
      saveCategory.disabled = true;
      try {
        await request(`/api/admin/extra-movies/${encodeURIComponent(item.id)}/category`, {
          method: 'PATCH', body: JSON.stringify({ category }),
        });
        const data = await request('/api/admin/extra-movies');
        renderExtraMoviesCatalog(data.movies || []);
        extraMovieStatus(`Categoria de ${item.name} atualizada.`, 'success');
      } catch (error) { extraMovieStatus(error.message, 'error'); saveCategory.disabled = false; }
    });
    editor.append(categoryInput, saveCategory);
    const edit = document.createElement('button'); edit.className = 'secondary'; edit.type = 'button'; edit.textContent = 'Editar link';
    edit.addEventListener('click', () => { $('#extra-movies-tmdb').value = String(item.tmdbId); void lookupExtraMovie(); });
    const visibility = document.createElement('button'); visibility.className = 'secondary'; visibility.type = 'button';
    visibility.textContent = item.disabled ? 'Habilitar' : 'Desabilitar';
    visibility.addEventListener('click', async () => {
      visibility.disabled = true;
      try {
        await request(`/api/admin/extra-movies/${encodeURIComponent(item.id)}/visibility`, {
          method: 'PATCH', body: JSON.stringify({ disabled: !item.disabled }),
        });
        const data = await request('/api/admin/extra-movies');
        renderExtraMoviesCatalog(data.movies || []);
        extraMovieStatus(`Filme ${item.disabled ? 'habilitado' : 'desabilitado'}.`, 'success');
      } catch (error) { extraMovieStatus(error.message, 'error'); visibility.disabled = false; }
    });
    const remove = document.createElement('button'); remove.className = 'danger'; remove.type = 'button'; remove.textContent = 'Excluir';
    remove.addEventListener('click', async () => {
      if (!confirm(`Excluir ${item.name} do catálogo?`)) return;
      remove.disabled = true;
      try {
        await request(`/api/admin/extra-movies/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
        const data = await request('/api/admin/extra-movies');
        renderExtraMoviesCatalog(data.movies || []);
        if (extraMoviePreview?.tmdbId === item.tmdbId) { extraMoviePreview = null; $('#extra-movies-preview').hidden = true; }
        extraMovieStatus('Filme Extra excluído.', 'success');
      } catch (error) { extraMovieStatus(error.message, 'error'); remove.disabled = false; }
    });
    actions.append(nameEditor, editor, edit, visibility, remove);
    card.append(cover, copy, actions); root.append(card);
  }
}
async function loadExtraMoviesModule() {
  hideModulePanels();
  $('#page-title').textContent = 'Conteúdo Extra - Filmes Extra';
  $('#extra-movies-panel').hidden = false;
  const data = await request('/api/admin/extra-movies');
  renderExtraMoviesCatalog(data.movies || []);
}
async function lookupExtraMovie() {
  const button = $('#extra-movies-search'); button.disabled = true;
  extraMovieStatus('Consultando o filme no TMDB…');
  try {
    const data = await request('/api/admin/extra-movies/preview', {
      method: 'POST', body: JSON.stringify({ tmdb: $('#extra-movies-tmdb').value.trim() }),
    });
    extraMoviePreview = data;
    $('#extra-movies-preview').hidden = false;
    $('#extra-movies-cover').src = data.imageUrl || '';
    $('#extra-movies-name').textContent = data.name;
    $('#extra-movies-synopsis').textContent = data.synopsis || 'Sem sinopse no TMDB.';
    $('#extra-movies-category-suggestions').replaceChildren(...(data.genres || []).map(name => new Option(name, name)));
    $('#extra-movies-category').value = data.category || data.genres?.[0] || 'Geral';
    $('#extra-movies-url').value = data.url || '';
    extraMovieStatus('Confira a categoria e informe o link MP4 do filme.', 'success');
  } catch (error) { extraMoviePreview = null; $('#extra-movies-preview').hidden = true; extraMovieStatus(error.message, 'error'); }
  finally { button.disabled = false; }
}
$('#extra-movies-lookup').addEventListener('submit', event => { event.preventDefault(); void lookupExtraMovie(); });
$('#extra-movies-save').addEventListener('click', async () => {
  if (!extraMoviePreview) return;
  const category = $('#extra-movies-category').value.trim();
  const url = $('#extra-movies-url').value.trim();
  if (!category || !url) { extraMovieStatus('Informe a categoria e o link MP4 do filme.', 'error'); return; }
  const button = $('#extra-movies-save'); button.disabled = true;
  extraMovieStatus('Publicando filme…');
  try {
    await request('/api/admin/extra-movies', {
      method: 'POST', body: JSON.stringify({ tmdb: extraMoviePreview.tmdbId, category, url }),
    });
    const data = await request('/api/admin/extra-movies');
    renderExtraMoviesCatalog(data.movies || []);
    extraMovieStatus('Filme Extra publicado com dados do TMDB.', 'success');
  } catch (error) { extraMovieStatus(error.message, 'error'); }
  finally { button.disabled = false; }
});
async function runKiss18Import(links) {
  $('#reelshort-streaming').value = 'HOTSHORT';
  $('#reelshort-results').replaceChildren();
  $('#reelshort-status').className = '';
  $('#reelshort-status').textContent = 'Enviando o catálogo do Kiss18 para processamento…';
  const started = await request('/api/admin/reelshort/import', {
    method: 'POST',
    body: JSON.stringify({ links, streamingName: 'HOTSHORT' }),
  });
  if (!started.jobId) throw new Error('O backend não criou o trabalho de importação do Kiss18.');
  currentImportJob = `${BACKEND_JOB_PREFIX}${started.jobId}`;
  setReelShortImportBusy(true);
  try {
    const job = await waitForBackendImport(started.jobId);
    if (currentImportJob !== `${BACKEND_JOB_PREFIX}${started.jobId}`) return;
    renderImportResult(job);
    const importedSeries = (job.imported || []).length;
    const importedEpisodes = Number(job.importedEpisodes) || 0;
    const ignored = (job.ignored || []).length;
    const rejected = (job.rejected || []).length;
    $('#reelshort-status').textContent = `Importação Kiss18 concluída: ${importedSeries} série${importedSeries === 1 ? '' : 's'} e ${importedEpisodes} episódio${importedEpisodes === 1 ? '' : 's'} em HOTSHORT; ${ignored} já existente(s) e ${rejected} com erro.`;
    $('#reelshort-status').className = importedSeries ? 'success' : (rejected ? 'error' : 'ignored');
    if (importedSeries) {
      const catalog = await request('/api/admin/reelshort');
      renderReelShortCatalog(catalog.series || []);
    }
  } finally {
    if (currentImportJob === `${BACKEND_JOB_PREFIX}${started.jobId}`) currentImportJob = '';
    setReelShortImportBusy(false);
  }
}
function renderDownloads() {
  const root = $('#download-editors'); root.replaceChildren();
  for (const item of downloads) {
    const node = $('#download-template').content.firstElementChild.cloneNode(true);
    const labels = { android: 'Aplicativo Android', windows: 'Setup Windows', 'browser-extension': 'PWA' };
    node.querySelector('.card-toolbar strong').textContent = labels[item.platform] || item.platform;
    node.querySelector('.platform-badge').textContent = item.platform === 'browser-extension' ? 'CHROME · EDGE' : item.platform.toUpperCase();
    for (const input of node.querySelectorAll('[data-download-field]')) {
      const field = input.dataset.downloadField; input.value = item[field] || '';
      if (item.platform === 'browser-extension' && field === 'version') {
        input.readOnly = true;
        input.title = 'Versão obtida automaticamente do manifest.json da extensão.';
      }
      input.addEventListener('input', () => { item[field] = input.value; });
    }
    const androidApkUpload = node.querySelector('[data-download-apk-upload]');
    const androidApkInput = node.querySelector('[data-download-apk]');
    const androidApkStatus = node.querySelector('[data-download-apk-status]');
    const androidApkLink = node.querySelector('[data-download-apk-link]');
    const downloadUrlInput = node.querySelector('[data-download-field="downloadUrl"]');
    const publishButton = node.querySelector('[data-download-publish]');
    const publishStatus = node.querySelector('[data-download-publish-status]');
    publishButton.dataset.platform = item.platform;
    publishButton.disabled = item.platform !== 'android' || uploads > 0;
    if (item.platform === 'windows') publishStatus.textContent = 'Publicação do Programa de PC temporariamente desativada.';
    if (item.platform === 'browser-extension') publishStatus.textContent = 'Publicação da extensão desativada no painel. O ZIP continua disponível no site público.';
    publishButton.addEventListener('click', async () => {
      if (item.platform !== 'android' || uploads > 0) return;
      publishButton.disabled = true;
      publishStatus.className = '';
      publishStatus.textContent = `Publicando download ${item.platform === 'android' ? 'Android' : 'da extensão'}…`;
      try {
        const data = await request(`/api/admin/site-downloads/${encodeURIComponent(item.platform)}`, {
          method: 'PATCH', body: JSON.stringify({ item }),
        });
        const published = data.items?.find(candidate => candidate.platform === item.platform);
        if (!published) throw new Error('O backend não confirmou a publicação deste download.');
        Object.assign(item, published);
        downloadUrlInput.value = item.downloadUrl;
        androidApkLink.href = item.downloadUrl;
        androidApkLink.hidden = !item.downloadUrl;
        const cleanupIncomplete = item.platform === 'android'
          && (data.historicalCleanupComplete === false || data.stagingCleanupComplete === false);
        publishStatus.className = cleanupIncomplete ? 'error' : 'success';
        publishStatus.textContent = item.platform === 'android'
          ? cleanupIncomplete
            ? 'Download publicado no site, mas alguns arquivos de teste ou APKs antigos não puderam ser removidos do GitHub.'
            : `Download Android publicado no site. ${data.historicalApksRemoved || 0} APKs antigos removidos.`
          : 'Download da extensão publicado no site.';
      } catch (error) {
        publishStatus.className = 'error';
        publishStatus.textContent = error.message;
      } finally {
        publishButton.disabled = item.platform !== 'android' || uploads > 0;
      }
    });
    if (item.platform === 'android') {
      androidApkUpload.hidden = false;
      downloadUrlInput.readOnly = true;
      downloadUrlInput.required = false;
      downloadUrlInput.placeholder = 'Será preenchido pelo upload do APK';
      node.querySelector('[data-download-url-label]').childNodes[0].textContent = 'Link gerado para download';
      const androidVersionInput = node.querySelector('[data-download-field="version"]');
      let stagedAndroidVersion = '';
      androidVersionInput.addEventListener('input', () => {
        if (!stagedAndroidVersion) return;
        const currentVersion = androidVersionInput.value.trim();
        const currentVersionLabel = currentVersion ? `v${currentVersion}` : 'vazio';
        androidApkStatus.textContent = currentVersion === stagedAndroidVersion
          ? `APK v${stagedAndroidVersion} preparado. Confira o link antes de publicar.`
          : `O APK preparado é v${stagedAndroidVersion}, mas o campo Versão está em ${currentVersionLabel}. Envie o APK novamente para esta versão.`;
      });
      if (item.downloadUrl) {
        androidApkLink.href = item.downloadUrl;
        androidApkLink.hidden = false;
        androidApkStatus.textContent = 'APK cadastrado. Use o link acima para testar ou envie outra versão.';
      }
      androidApkInput.addEventListener('change', async () => {
        const file = androidApkInput.files?.[0]; if (!file) return;
        uploads += 1; publishButton.disabled = true; androidApkInput.disabled = true;
        androidApkStatus.textContent = 'Enviando APK ao GitHub…';
        try {
          const uploaded = await uploadAndroidApk(file, item.version, item.title);
          stagedAndroidVersion = uploaded.version;
          item.downloadUrl = uploaded.downloadUrl;
          downloadUrlInput.value = uploaded.downloadUrl;
          androidApkLink.href = uploaded.downloadUrl;
          androidApkLink.hidden = false;
          androidApkStatus.textContent = `APK v${uploaded.version} enviado ao GitHub (${uploaded.assetName}). Confira o link antes de publicar.`;
        } catch (error) {
          androidApkInput.value = '';
          androidApkStatus.textContent = error.message;
        } finally {
          uploads -= 1; androidApkInput.disabled = false; publishButton.disabled = uploads > 0;
        }
      });
    } else if (item.platform === 'browser-extension') {
      downloadUrlInput.readOnly = true;
    } else {
      androidApkUpload.hidden = true;
    }
    const preview = node.querySelector('[data-download-preview]');
    if (item.imageUrl) preview.src = item.imageUrl; else preview.hidden = true;
    root.append(node);
  }
}
async function loadDownloadsModule() {
  hideModulePanels();
  const data = await request('/api/admin/site-downloads');
  downloads = Array.isArray(data.items) ? data.items.map(item => ({ ...item })) : [];
  const staticImageEntries = await Promise.all(Object.entries(FIXED_DOWNLOAD_IMAGES).map(async ([platform, path]) => {
    const url = new URL(path, location.origin).href;
    return [platform, await publicAssetExists(url) ? url : ''];
  }));
  const staticImageUrls = Object.fromEntries(staticImageEntries);
  for (const item of downloads) {
    if (Object.hasOwn(staticImageUrls, item.platform)) item.imageUrl = staticImageUrls[item.platform];
  }
  const extension = downloads.find(item => item.platform === 'browser-extension');
  if (extension) {
    try {
      const manifestResponse = await fetch('../app/extension/manifest.json', { cache: 'no-store' });
      if (manifestResponse.ok) {
        const manifest = await manifestResponse.json();
        if (/^\d+(?:\.\d+){1,3}$/.test(String(manifest.version || ''))) extension.version = manifest.version;
      }
    } catch {}
    extension.downloadUrl = new URL('../app/public/extensao-de-compartilhamento.zip', location.href).href;
    extension.buttonLabel = 'Baixar Extensão EVOTV Link Bridge';
  }
  $('#page-title').textContent = 'Downloads do Site EVOTV';
  $('#downloads-panel').hidden = false;
  renderDownloads();
}
let iptvMaintenancePage = 0;
let iptvMaintenanceRequest = 0;

async function loadIptvMaintenancePage(reset = false) {
  const requestId = ++iptvMaintenanceRequest;
  const page = reset ? 1 : iptvMaintenancePage + 1;
  const kind = $('#iptv-maintenance-kind').value;
  const query = $('#iptv-maintenance-query').value.trim();
  const status = $('#iptv-maintenance-status');
  const more = $('#iptv-maintenance-more');
  more.disabled = true;
  status.textContent = 'Carregando catálogo IPTV...';
  try {
    const params = new URLSearchParams({ kind, query, page: String(page) });
    const data = await request(`/api/admin/iptv-maintenance?${params}`);
    if (requestId !== iptvMaintenanceRequest || $('#iptv-maintenance-panel').hidden) return;
    const root = $('#iptv-maintenance-results');
    if (reset) root.replaceChildren();
    for (const item of data.items || []) {
      const row = document.createElement('article'); row.className = 'iptv-maintenance-item';
      const image = document.createElement('img'); image.alt = ''; image.src = item.poster || '';
      const copy = document.createElement('div');
      const title = document.createElement('strong'); title.textContent = item.name;
      const info = document.createElement('small'); info.textContent = `ID ${item.id}`;
      copy.append(title, info);
      const mode = document.createElement('select'); mode.setAttribute('aria-label', `Estado de ${item.name}`);
      for (const [value, label] of [['active', 'Habilitado'], ['maintenance', 'Em manutenção'], ['disabled', 'Desabilitado']]) {
        mode.append(new Option(label, value));
      }
      mode.value = item.mode;
      mode.addEventListener('change', async () => {
        const previous = item.mode;
        mode.disabled = true;
        try {
          await request(`/api/admin/iptv-maintenance/${kind}/${encodeURIComponent(item.id)}`, {
            method: 'PATCH', body: JSON.stringify({ mode: mode.value }),
          });
          item.mode = mode.value;
          status.textContent = `${item.name}: ${mode.selectedOptions[0].textContent}.`;
          status.className = 'extra-series-status success';
        } catch (error) {
          mode.value = previous;
          status.textContent = error.message;
          status.className = 'extra-series-status error';
        } finally { mode.disabled = false; }
      });
      row.append(image, copy, mode); root.append(row);
    }
    iptvMaintenancePage = page;
    more.hidden = !data.hasMore;
    status.textContent = `${Number(data.total) || 0} conteúdo(s) encontrado(s).`;
    status.className = 'extra-series-status';
  } catch (error) {
    if (requestId === iptvMaintenanceRequest) {
      status.textContent = error.message;
      status.className = 'extra-series-status error';
    }
  } finally { if (requestId === iptvMaintenanceRequest) more.disabled = false; }
}

async function loadIptvMaintenanceModule() {
  hideModulePanels();
  $('#page-title').textContent = 'Manutenção de Conteúdo IPTV';
  $('#iptv-maintenance-panel').hidden = false;
  await loadIptvMaintenancePage(true);
}

$('#iptv-maintenance-search').addEventListener('submit', event => {
  event.preventDefault();
  void loadIptvMaintenancePage(true);
});
$('#iptv-maintenance-kind').addEventListener('change', () => { void loadIptvMaintenancePage(true); });
$('#iptv-maintenance-more').addEventListener('click', () => { void loadIptvMaintenancePage(); });

async function openModule(moduleId) {
  if (moduleId !== 'extra-reelshort' && currentImportJob) await cancelActiveImport();
  if (!moduleId) {
    hideModulePanels();
    $('#module-select').value = '';
    $('#page-title').textContent = 'Home';
    $('#admin-home').hidden = false;
    return;
  }
  const module = modules.find(item => item.id === moduleId);
  const loader = MODULE_LOADERS[moduleId];
  if (!module || !loader) throw new Error('Módulo indisponível para esta conta.');
  $('#module-select').value = moduleId;
  await loader();
}

$('#login-form').addEventListener('submit', async event => {
  event.preventDefault(); const button = event.submitter; button.disabled = true; button.textContent = 'Entrando...';
  try {
    const email = loginEmail($('#login').value);
    const password = $('#password').value;
    clearCredentials();
    const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${FIREBASE_API_KEY}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }) });
    const auth = await response.json();
    if (!response.ok) throw new Error('Login, senha ou autorização administrativa inválidos.');
    token = auth.idToken;
    refreshToken = auth.refreshToken || '';
    tokenExpiresAt = Date.now() + (Number(auth.expiresIn) || 3600) * 1000;
    authGeneration++;
    const access = await request('/api/admin/modules'); modules = Array.isArray(access.modules) ? access.modules : [];
    const home = document.createElement('option'); home.value = ''; home.textContent = 'Home';
    const select = $('#module-select'); select.replaceChildren(home, ...modules.map(module => { const option = document.createElement('option'); option.value = module.id; option.textContent = module.name; return option; }));
    document.body.classList.add('authenticated'); $('#login-panel').hidden = true; $('#module-navigation').hidden = false; $('#logout').hidden = false;
    await openModule('');
  } catch (error) { token = ''; refreshToken = ''; tokenExpiresAt = 0; modules = []; clearCredentials(); alert(error.message); }
  finally { button.disabled = false; button.textContent = 'Entrar'; }
});
$('#module-select').addEventListener('change', event => openModule(event.target.value).catch(error => alert(error.message)));
$('#show-password').addEventListener('change', event => { $('#password').type = event.target.checked ? 'text' : 'password'; });
$('#add-card').addEventListener('click', () => { if (items.length < 5) { items.push(blank()); render(); } });
$('#publish').addEventListener('click', async () => {
  if (uploads > 0) return;
  const button = $('#publish'); button.disabled = true; message('Publicando...');
  try {
    if (items.some(item => !item.cardImage || !item.featureImage)) throw new Error('Cada card precisa ter a imagem do card e a imagem de destaque.');
    if (items.some(item => !item.synopsis?.trim())) throw new Error('Informe a sinopse de cada card.');
    const payload = items.map(({ id, title, cardImage, featureImage, synopsis, information }) => ({ id: slug(id || automaticId()), title: title.trim(), cardImage: cardImage.trim(), featureImage: featureImage.trim(), synopsis: synopsis.trim(), information: information.trim() }));
    const data = await request('/api/admin/news', { method: 'POST', body: JSON.stringify({ items: payload }) });
    items = data.items.map(item => ({ ...item })); render(); message('Novidades publicadas com sucesso.', 'success');
  } catch (error) { message(error.message, 'error'); }
  finally { button.disabled = false; }
});
$('#reelshort-links').addEventListener('input', updateReelShortCount);
$('#reelshort-search').addEventListener('input', () => renderReelShortCatalog());
$('#reelshort-category-filter').addEventListener('change', () => renderReelShortCatalog());
$('#import-reelshort').addEventListener('click', async () => {
  if (currentImportJob) return;
  const links = reelShortLinks();
  if (!links.length || links.length > 20) return alert('Informe de 1 a 20 links, um por linha.');
  const kiss18Links = links.filter(isKiss18Link);
  if (kiss18Links.length) {
    if (kiss18Links.length !== links.length) return alert('Não misture links do Kiss18 e do DramaFren no mesmo lote.');
    currentImportJob = `${BACKEND_JOB_PREFIX}starting`;
    setReelShortImportBusy(true);
    try { await runKiss18Import(links); }
    catch (error) {
      const cancelled = error?.name === 'AbortError';
      $('#reelshort-status').className = cancelled ? 'ignored' : 'error';
      $('#reelshort-status').textContent = cancelled ? 'Importação Kiss18 cancelada.' : error.message;
    } finally {
      if (currentImportJob === `${BACKEND_JOB_PREFIX}starting`) currentImportJob = '';
      setReelShortImportBusy(false);
    }
    return;
  }
  const streamingName = normalizedStreamingName($('#reelshort-streaming').value);
  if (!streamingName) return alert('Informe o streaming das mininovelas.');
  $('#reelshort-streaming').value = streamingName;
  if (!relayOnline && !(await refreshRelayStatus())) {
    $('#reelshort-status').className = 'error';
    $('#reelshort-status').textContent = 'O serviço Cloudflare está temporariamente indisponível.';
    return;
  }

  const jobId = `${RELAY_JOB_PREFIX}${crypto.randomUUID?.() || Date.now().toString(36)}`;
  relayImportController = new AbortController();
  currentImportJob = jobId;
  setReelShortImportBusy(true);
  $('#reelshort-results').replaceChildren();
  $('#reelshort-status').className = '';
  $('#reelshort-status').textContent = 'Consultando o DramaFren pelo Cloudflare…';
  try {
    const existingIds = reelShortCatalog
      .flatMap(item => [String(item.id || ''), ...(item.bookId ? [`book:${String(item.bookId).toLowerCase()}`] : [])])
      .filter(Boolean);
    const job = await importSeriesBatchViaRelay({
      links,
      streamingName,
      existingIds,
      signal: relayImportController.signal,
      onProgress: progress => {
        if (currentImportJob !== jobId) return;
        const label = reelShortProgressLabel(progress);
        if (label) $('#reelshort-status').textContent = `${label} · Cloudflare`;
      },
      onSeriesComplete: async (series, progress) => {
        if (currentImportJob !== jobId || relayImportController.signal.aborted) {
          throw new DOMException('Importação cancelada.', 'AbortError');
        }
        $('#reelshort-status').textContent = `Série ${progress.seriesIndex}/${progress.seriesTotal} completa (${series.episodes.length} episódios). Salvando no backend e no Firebase…`;
        await request('/api/admin/reelshort/sync', { method: 'POST', body: JSON.stringify({ series }) });
      },
      onResult: result => {
        if (currentImportJob === jobId) renderImportResult(result);
      },
    });
    if (currentImportJob !== jobId || relayImportController.signal.aborted) return;
    const importedSeries = job.imported.length;
    const importedEpisodes = job.importedEpisodes;
    const ignored = job.ignored.length;
    const rejected = job.rejected.length;
    $('#reelshort-status').textContent = `Importação concluída pelo Cloudflare: ${importedSeries} série${importedSeries === 1 ? '' : 's'} e ${importedEpisodes} episódio${importedEpisodes === 1 ? '' : 's'} importado${importedEpisodes === 1 ? '' : 's'}; ${ignored} ignorada(s) e ${rejected} com erro.`;
    $('#reelshort-status').className = importedSeries ? 'success' : (rejected ? 'error' : 'ignored');
    if (importedSeries) {
      const catalog = await request('/api/admin/reelshort');
      renderReelShortCatalog(catalog.series || []);
    }
  } catch (error) {
    if (error?.name === 'AbortError' && currentImportJob !== jobId) return;
    const cancelled = error?.name === 'AbortError';
    $('#reelshort-status').className = cancelled ? 'ignored' : 'error';
    $('#reelshort-status').textContent = cancelled
      ? 'Importação Cloudflare cancelada. Nenhuma série incompleta foi salva.'
      : error.message;
  } finally {
    if (currentImportJob === jobId) currentImportJob = '';
    relayImportController = null;
    setReelShortImportBusy(false);
  }
});
$('#logout').addEventListener('click', async () => {
  await cancelActiveImport({ quiet: true });
  resetAccessManagement();
  resetPaymentManagement();
  authGeneration++; refreshToken = ''; tokenExpiresAt = 0;
  token = ''; items = []; downloads = []; modules = []; reelShortCatalog = []; extraSeriesPreview = null; extraSeriesDraft.clear(); extraSeriesMaintenance.clear(); extraSeriesDurations.clear(); extraMoviePreview = null; currentImportJob = ''; document.body.classList.remove('authenticated'); hideModulePanels(); $('#module-navigation').hidden = true; $('#module-select').replaceChildren(new Option('Home', '')); $('#logout').hidden = true; $('#login-panel').hidden = false; $('#page-title').textContent = 'Home'; $('#reelshort-search').value = ''; $('#reelshort-category-filter').value = ''; $('#extra-series-tmdb').value = ''; $('#extra-series-preview').hidden = true; $('#extra-series-episodes').replaceChildren(); $('#extra-series-catalog').replaceChildren(); $('#extra-movies-tmdb').value = ''; $('#extra-movies-preview').hidden = true; $('#extra-movies-catalog').replaceChildren(); extraSeriesStatus(''); extraMovieStatus(''); clearCredentials(); preventSilentCredentialAccess(); message();
});
