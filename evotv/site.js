const BACKEND = 'https://multimideas-evo-backend.onrender.com';
const CONTACTS = 'https://firestore.googleapis.com/v1/projects/multimideas-evotv/databases/(default)/documents/public/contatos';
const PLATFORM_ORDER = ['android', 'windows', 'browser-extension', 'browser-extension-orion'];
const PLATFORM_LABELS = {
  android: 'Android', windows: 'Windows', 'browser-extension': 'PWA no computador',
  'browser-extension-orion': 'PWA no iPhone',
};
const DEFAULT_EXTENSION_DOWNLOAD = {
  platform: 'browser-extension',
  title: 'EVOTV Link Bridge para navegador',
  version: '1.12.2',
  description: 'EVOTV Link Bridge para Google Chrome e Microsoft Edge. Baixe o pacote e siga as instruções de instalação.',
  downloadUrl: './app/public/extensao-de-compartilhamento.zip',
  imageUrl: '',
  buttonLabel: 'Baixar Extensão EVOTV Link Bridge',
};
const DEFAULT_ORION_EXTENSION_DOWNLOAD = {
  platform: 'browser-extension-orion',
  title: 'EVOTV Link Bridge para Orion',
  version: '1.12.3',
  description: 'Edição exclusiva para usar o PWA no Orion do iPhone. A extensão comum do Chrome não é aceita no iOS.',
  downloadUrl: './app/public/extensao-de-compartilhamento-orion.xpi',
  packageExtension: 'xpi',
  imageUrl: '',
  buttonLabel: 'Baixar Extensão para Orion',
};
const EXTENSION_INSTALL_INSTRUCTIONS = '<details class="download-instructions"><summary>Instruções de instalação</summary><ol><li>Baixe e extraia o arquivo ZIP.</li><li>No Chrome, abra <code>chrome://extensions</code>. No Edge, abra <code>edge://extensions</code>.</li><li>Ative o <strong>Modo do desenvolvedor</strong>.</li><li>Clique em <strong>Carregar sem compactação</strong> e selecione a pasta extraída que contém o <code>manifest.json</code>.</li><li>Abra o PWA EVOTV e entre no perfil.</li></ol></details>';
const ORION_INSTALL_INSTRUCTIONS = '<details class="download-instructions"><summary>Instruções para iPhone</summary><ol><li>Remova todas as edições anteriores do EVOTV no Orion.</li><li>Baixe o novo arquivo XPI 1.12.4 e salve em <strong>No Meu iPhone</strong>.</li><li>No Orion, abra <strong>Extensões</strong>, toque em <strong>+</strong> e selecione o XPI.</li><li>Feche completamente o Orion, abra novamente e só então acesse o PWA.</li><li>Toque no ícone da extensão: deve aparecer <strong>Ponte Orion 1.12.4 pronta</strong>.</li></ol></details>';
const escapeHtml = value => String(value ?? '').replace(/[&<>\'"]/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;',
})[character]);
const safeUrl = value => {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'https:' ? url.href : '';
  } catch { return ''; }
};

function renderDownloads(items) {
  const root = document.querySelector('#downloads');
  const accepted = Array.isArray(items)
    ? items.filter(item => PLATFORM_ORDER.includes(item?.platform))
    : [];
  const byPlatform = new Map(accepted.map(item => [item.platform, item]));
  if (!byPlatform.has('browser-extension')) byPlatform.set('browser-extension', DEFAULT_EXTENSION_DOWNLOAD);
  if (!byPlatform.has('browser-extension-orion')) byPlatform.set('browser-extension-orion', DEFAULT_ORION_EXTENSION_DOWNLOAD);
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
    const browserExtension = item.platform === 'browser-extension' || item.platform === 'browser-extension-orion';
    const packageExtension = item.platform === 'browser-extension-orion'
      && ['crx', 'xpi'].includes(item.packageExtension) ? item.packageExtension : 'zip';
    const linkAttributes = browserExtension
      ? `download="EVOTV-Link-Bridge-${item.platform === 'browser-extension-orion' ? 'Orion-' : ''}${escapeHtml(item.version)}.${packageExtension}"`
      : 'target="_blank" rel="noopener noreferrer"';
    const installInstructions = item.platform === 'browser-extension-orion'
      ? ORION_INSTALL_INSTRUCTIONS : item.platform === 'browser-extension' ? EXTENSION_INSTALL_INSTRUCTIONS : '';
    return `<article class="download-card">${imageMarkup}<div class="platform"><span>${escapeHtml(platform)}</span><small>Versão ${escapeHtml(item.version)}</small></div><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.description)}</p>${installInstructions}<a class="button${url ? '' : ' disabled'}" href="${escapeHtml(url || '#')}" ${url ? linkAttributes : 'aria-disabled="true"'}>${escapeHtml(item.buttonLabel)}</a></article>`;
  }).join('');
}

async function loadDownloads() {
  const extensionZipUrl = new URL('./app/public/extensao-de-compartilhamento.zip', document.baseURI).href;
  const orionExtensionPackageUrl = new URL('./app/public/extensao-de-compartilhamento-orion.xpi', document.baseURI).href;
  DEFAULT_EXTENSION_DOWNLOAD.downloadUrl = extensionZipUrl;
  DEFAULT_ORION_EXTENSION_DOWNLOAD.downloadUrl = orionExtensionPackageUrl;
  try {
    const manifestResponse = await fetch('./app/extension/manifest.json', { cache: 'no-store' });
    if (manifestResponse.ok) {
      const manifest = await manifestResponse.json();
      if (/^\d+(?:\.\d+){1,3}$/.test(String(manifest.version || ''))) DEFAULT_EXTENSION_DOWNLOAD.version = manifest.version;
    }
  } catch {}
  try {
    const manifestResponse = await fetch('./app/extension-orion/manifest.json', { cache: 'no-store' });
    if (manifestResponse.ok) {
      const manifest = await manifestResponse.json();
      if (/^\d+(?:\.\d+){1,3}$/.test(String(manifest.version || ''))) DEFAULT_ORION_EXTENSION_DOWNLOAD.version = manifest.version;
    }
  } catch {}
  try {
    const response = await fetch(`${BACKEND}/api/site/downloads`);
    if (!response.ok) throw new Error();
    const items = (await response.json()).items;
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
