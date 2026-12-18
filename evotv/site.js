const BACKEND = 'https://multimideas-evo-backend.onrender.com';
const CONTACTS = 'https://firestore.googleapis.com/v1/projects/multimideas-evotv/databases/(default)/documents/public/contatos';
const PLATFORM_ORDER = ['android', 'windows', 'browser-extension'];
const PLATFORM_LABELS = {
  android: 'Android', windows: 'Windows', 'browser-extension': 'PWA no computador',
};
const FIXED_DOWNLOAD_IMAGES = {
  android: '/public/imagens/img-apk-download.jpg',
  windows: '/public/imagens/img-programapc-download.jpg',
  'browser-extension': '/public/imagens/img-extensao-pwa-download.jpg',
};
const DEFAULT_EXTENSION_DOWNLOAD = {
  platform: 'browser-extension',
  title: 'EVOTV Link Bridge para navegador',
  version: '0.7',
  description: 'EVOTV Link Bridge para Google Chrome e Microsoft Edge. Baixe o pacote e siga as instruções de instalação.',
  downloadUrl: './app/public/extensao-de-compartilhamento.zip',
  imageUrl: '',
  buttonLabel: 'Baixar Extensão EVOTV Link Bridge',
};
const EXTENSION_INSTALL_INSTRUCTIONS = '<details class="download-instructions"><summary>Instruções de instalação</summary><ol><li>Baixe e extraia o arquivo ZIP.</li><li>No Chrome, abra <code>chrome://extensions</code>. No Edge, abra <code>edge://extensions</code>.</li><li>Ative o <strong>Modo do desenvolvedor</strong>.</li><li>Clique em <strong>Carregar sem compactação</strong> e selecione a pasta extraída que contém o <code>manifest.json</code>.</li><li>Abra o PWA EVOTV e entre no perfil.</li></ol></details>';
const escapeHtml = value => String(value ?? '').replace(/[&<>\'"]/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;',
})[character]);
const safeUrl = value => {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'https:' ? url.href : '';
  } catch { return ''; }
};
async function publicAssetExists(url) {
  try { return (await fetch(url, { method: 'HEAD', cache: 'no-store' })).ok; }
  catch { return false; }
}

function renderDownloads(items) {
  const root = document.querySelector('#downloads');
  const accepted = Array.isArray(items)
    ? items.filter(item => PLATFORM_ORDER.includes(item?.platform))
    : [];
  const byPlatform = new Map(accepted.map(item => [item.platform, item]));
  if (!byPlatform.has('browser-extension')) byPlatform.set('browser-extension', DEFAULT_EXTENSION_DOWNLOAD);
  const ordered = PLATFORM_ORDER.map(platform => byPlatform.get(platform)).filter(Boolean);
  if (!ordered.length) {
    root.innerHTML = '<div class="loading error">Downloads temporariamente indisponíveis. Tente novamente em alguns instantes.</div>';
    return;
  }
  root.innerHTML = ordered.map(item => {
    const url = safeUrl(item.downloadUrl);
    const image = safeUrl(item.imageUrl);
    const platform = PLATFORM_LABELS[item.platform];
    const imageMarkup = image
      ? `<img class="product-image" src="${escapeHtml(image)}" alt="Imagem da aplicação ${escapeHtml(item.title)}">`
      : '<div class="product-placeholder"><img src="./assets/app-icon-256.png" alt=""></div>';
    const browserExtension = item.platform === 'browser-extension';
    const linkAttributes = browserExtension
      ? `download="EVOTV-Link-Bridge-${escapeHtml(item.version)}.zip"`
      : 'target="_blank" rel="noopener noreferrer"';
    const installInstructions = item.platform === 'browser-extension' ? EXTENSION_INSTALL_INSTRUCTIONS : '';
    const canDownload = Boolean(url) && item.platform !== 'windows';
    const downloadAction = canDownload
      ? `<a class="button" href="${escapeHtml(url)}" ${linkAttributes}>${escapeHtml(item.buttonLabel)}</a>`
      : `<button class="button disabled" type="button" disabled>${escapeHtml(item.buttonLabel)}</button>`;
    return `<article class="download-card">${imageMarkup}<div class="platform"><span>${escapeHtml(platform)}</span><small>Versão ${escapeHtml(item.version)}</small></div><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.description)}</p>${installInstructions}${downloadAction}</article>`;
  }).join('');
}

async function loadDownloads() {
  const extensionZipUrl = new URL('./app/public/extensao-de-compartilhamento.zip', document.baseURI).href;
  DEFAULT_EXTENSION_DOWNLOAD.downloadUrl = extensionZipUrl;
  try {
    const manifestResponse = await fetch('./app/extension/manifest.json', { cache: 'no-store' });
    if (manifestResponse.ok) {
      const manifest = await manifestResponse.json();
      if (/^\d+(?:\.\d+){1,3}$/.test(String(manifest.version || ''))) DEFAULT_EXTENSION_DOWNLOAD.version = manifest.version;
    }
  } catch {}
  try {
    const response = await fetch(`${BACKEND}/api/site/downloads`);
    if (!response.ok) throw new Error();
    const items = (await response.json()).items;
    const staticImageEntries = await Promise.all(Object.entries(FIXED_DOWNLOAD_IMAGES).map(async ([platform, path]) => {
      const url = new URL(path, document.baseURI).href;
      return [platform, await publicAssetExists(url) ? url : ''];
    }));
    const staticImageUrls = Object.fromEntries(staticImageEntries);
    if (Array.isArray(items)) {
      for (const item of items) {
        if (Object.hasOwn(staticImageUrls, item?.platform)) item.imageUrl = staticImageUrls[item.platform];
      }
    }
    const extension = Array.isArray(items) ? items.find(item => item?.platform === 'browser-extension') : null;
    if (extension) {
      extension.downloadUrl = extensionZipUrl;
      extension.buttonLabel = 'Baixar Extensão EVOTV Link Bridge';
      extension.version = DEFAULT_EXTENSION_DOWNLOAD.version;
    }
    renderDownloads(items);
  } catch { renderDownloads([DEFAULT_EXTENSION_DOWNLOAD]); }
}

function setContact(selector, phone, message) {
  const link = document.querySelector(selector);
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) { link.textContent = 'Contato indisponível'; return; }
  link.href = `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = 'Conversar pelo WhatsApp';
}

async function loadContacts() {
  try {
    const response = await fetch(CONTACTS);
    if (!response.ok) throw new Error();
    const fields = (await response.json()).fields || {};
    setContact('#support-link', fields.whatsapp_suporte?.stringValue, 'Olá! Preciso de ajuda com o EVOTV.');
    setContact('#commercial-link', fields.whatsapp_comercial?.stringValue, 'Olá! Gostaria de informações comerciais sobre o EVOTV.');
  } catch {
    setContact('#support-link', '', '');
    setContact('#commercial-link', '', '');
  }
}

document.querySelector('#year').textContent = new Date().getFullYear();
void Promise.all([loadDownloads(), loadContacts()]);
