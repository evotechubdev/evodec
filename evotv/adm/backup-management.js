const $ = selector => document.querySelector(selector);
let requestApi;
let tokenForDownload;
let backendUrl;
let working = false;
let encryptionConfigured = false;

function status(message, error = false) {
  const node = $('#backup-status');
  node.textContent = message;
  node.className = `extra-series-status${error ? ' error' : ''}`;
}
function formatBytes(value) {
  const bytes = Number(value) || 0;
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`;
}
function showBackups(backups) {
  const root = $('#backup-list');
  root.replaceChildren();
  if (!backups.length) {
    const empty = document.createElement('p');
    empty.textContent = 'Nenhum backup disponível.';
    root.append(empty);
    return;
  }
  for (const backup of backups) {
    const article = document.createElement('article');
    article.className = 'backup-card';
    const details = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = new Date(backup.createdAt).toLocaleString('pt-BR');
    const info = document.createElement('small');
    info.textContent = `${backup.documents} documentos · ${backup.collections.length} coleções · ${formatBytes(backup.bytes)} · ${backup.storage === 'git' ? 'Git privado' : 'Pasta local do backend'}`;
    details.append(title, info);
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'secondary'; button.textContent = 'Baixar JSON completo';
    button.addEventListener('click', () => download(`/api/admin/backup/${encodeURIComponent(backup.id)}/download`, `evotv-firestore-${backup.id}.jsonl`, button));
    article.append(details, button); root.append(article);
  }
}
async function download(path, filename, button) {
  button.disabled = true;
  status('Preparando download…');
  try {
    const response = await fetch(`${backendUrl}${path}`, {
      headers: { authorization: `Bearer ${await tokenForDownload()}` }, cache: 'no-store',
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || 'Não foi possível baixar o arquivo.');
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url; anchor.download = filename;
    document.body.append(anchor); anchor.click(); anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    status('Download iniciado. Guarde o arquivo em local seguro.');
  } catch (error) { status(error.message, true); }
  finally { button.disabled = false; }
}
async function refresh() {
  const data = await requestApi('/api/admin/backup');
  encryptionConfigured = Boolean(data.configuration?.encryptionConfigured);
  $('#backup-create').disabled = working || !encryptionConfigured;
  showBackups(data.backups || []);
  $('#backup-save-git').disabled = !data.configuration?.gitConfigured;
  $('#backup-save-git').checked = Boolean(data.configuration?.gitConfigured);
  $('#backup-configuration').textContent = !encryptionConfigured
    ? 'Configure FIRESTORE_BACKUP_KEY no Render para criar e baixar backups.'
    : data.configuration?.gitConfigured
      ? 'O Git privado está configurado. Os arquivos são criptografados antes do envio.'
      : 'Configure FIRESTORE_BACKUP_GITHUB_TOKEN no Render para manter uma cópia persistente no Git privado. A pasta local do Render pode ser apagada em um reinício.';
}
async function poll(id) {
  for (;;) {
    await new Promise(resolve => setTimeout(resolve, 3000));
    const { job } = await requestApi(`/api/admin/backup/jobs/${encodeURIComponent(id)}`);
    if (job.status === 'complete') return job;
    if (job.status === 'failed') throw new Error(job.error || 'O backup falhou.');
  }
}
export function setupBackupManagement(request, getToken, backend) {
  requestApi = request; tokenForDownload = getToken; backendUrl = backend;
  $('#backup-create').addEventListener('click', async () => {
    if (working) return;
    working = true; $('#backup-create').disabled = true;
    status('Lendo todas as coleções do Firestore e criando arquivo criptografado…');
    try {
      const { job } = await requestApi('/api/admin/backup', { method: 'POST', body: JSON.stringify({ saveToPrivateGit: $('#backup-save-git').checked }) });
      const completed = await poll(job.id);
      status(`Backup concluído: ${completed.backup.documents} documentos. Agora você pode baixá-lo abaixo.`);
      await refresh();
    } catch (error) { status(error.message, true); }
    finally { working = false; $('#backup-create').disabled = !encryptionConfigured; }
  });
  $('#backup-excel-logins').addEventListener('click', event => download('/api/admin/backup/logins.xlsx', `evotv-logins-${new Date().toISOString().slice(0, 10)}.xlsx`, event.currentTarget));
  $('#backup-excel-manual').addEventListener('click', event => download('/api/admin/backup/manual_payments.xlsx', `evotv-manual_payments-${new Date().toISOString().slice(0, 10)}.xlsx`, event.currentTarget));
  $('#backup-excel-gateguard').addEventListener('click', event => download('/api/admin/backup/gateguard_payments.xlsx', `evotv-gateguard_payments-${new Date().toISOString().slice(0, 10)}.xlsx`, event.currentTarget));
  $('#backup-refresh').addEventListener('click', () => refresh().catch(error => status(error.message, true)));
}
export async function loadBackupManagement() {
  $('#page-title').textContent = 'Backup';
  $('#backup-panel').hidden = false;
  status('Carregando backups…');
  try { await refresh(); status(''); }
  catch (error) { status(error.message, true); }
}
