const $ = selector => document.querySelector(selector);
const SP_TIMEZONE = 'America/Sao_Paulo';
let logins = [];
let editing = '';
let profiles = [];
let requestApi;

function saoPauloLocal(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: SP_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
}

function isoFromSaoPaulo(value) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(value)) throw new Error('Informe as duas datas.');
  const iso = `${value.length === 16 ? `${value}:00` : value}-03:00`;
  if (Number.isNaN(new Date(iso).getTime())) throw new Error('Informe datas válidas.');
  return iso;
}

function initialDates() {
  const now = saoPauloLocal(new Date());
  const [year, month, day] = now.slice(0, 10).split('-').map(Number);
  const nextMonth = new Date(Date.UTC(year, month, day));
  const nextDate = nextMonth.toISOString().slice(0, 10);
  return { payment: now, validity: `${nextDate}T23:59:59`, billingDay: day };
}

function status(text = '', type = '') {
  const node = $('#access-form-status');
  node.textContent = text;
  node.className = type;
}

function collectProfiles() {
  profiles = [...$('#access-profiles').querySelectorAll('.access-profile')].map(row => ({
    nome: row.querySelector('[data-profile-name]').value,
    pin: row.querySelector('[data-profile-pin]').value,
    avatar_url: row.querySelector('[data-profile-avatar]').value,
  }));
}

function renderProfiles() {
  const root = $('#access-profiles');
  root.replaceChildren();
  const currentLogin = logins.find(item => item.login === editing);
  profiles.forEach((profile, index) => {
    const row = document.createElement('div'); row.className = 'access-profile';
    const number = document.createElement('strong'); number.textContent = String(index + 1);
    for (const [label, field, type, max] of [
      ['Nome', 'name', 'text', 60], ['PIN', 'pin', 'text', 128], ['URL do avatar (opcional)', 'avatar', 'url', 1000],
    ]) {
      const wrapper = document.createElement('label'); wrapper.textContent = label;
      const input = document.createElement('input'); input.type = type; input.maxLength = max;
      input.dataset[`profile${field[0].toUpperCase()}${field.slice(1)}`] = '';
      input.value = profile[field === 'name' ? 'nome' : field === 'pin' ? 'pin' : 'avatar_url'] || '';
      input.required = field !== 'avatar';
      if (field === 'pin') input.minLength = 4;
      wrapper.append(input); row.append(wrapper);
    }
    const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'secondary'; remove.textContent = 'Remover';
    remove.disabled = profiles.length === 1;
    remove.addEventListener('click', () => { collectProfiles(); profiles.splice(index, 1); renderProfiles(); });
    row.prepend(number); row.append(remove);
    if (editing) {
      const session = currentLogin?.sessoes?.find(item => item.profile === index + 1);
      const registered = (currentLogin?.dispositivos || []).filter(item => item.profile === index + 1);
      const info = document.createElement('div'); info.className = 'access-session-info';
      const headline = document.createElement('strong'); headline.textContent = `${registered.length}/4 dispositivos cadastrados · ${session ? '1 sessão ativa' : 'nenhuma sessão ativa'}`;
      info.append(headline);
      if (session) {
        const id = document.createElement('span'); id.textContent = `ID do dispositivo: ${session.device_id || 'não informado pelo aplicativo'}`;
        const ip = document.createElement('span'); ip.textContent = `IP de rede: ${session.ip_address || 'não registrado'}`;
        const platform = document.createElement('span'); platform.textContent = `Plataforma: ${session.platform || 'não informada'}${session.client_version ? ` · Versão ${session.client_version}` : ''}`;
        const started = document.createElement('span'); started.textContent = `Conectado em: ${session.started_at ? new Date(session.started_at).toLocaleString('pt-BR', { timeZone: SP_TIMEZONE }) : 'não informado'}`;
        const expires = document.createElement('span'); expires.textContent = `Sessão válida até: ${session.expires_at ? new Date(session.expires_at).toLocaleString('pt-BR', { timeZone: SP_TIMEZONE }) : 'não informado'}`;
        const agent = document.createElement('span'); agent.textContent = `Navegador/aplicativo: ${session.user_agent || 'não informado'}`;
        const disconnect = document.createElement('button'); disconnect.type = 'button'; disconnect.className = 'danger'; disconnect.textContent = 'Encerrar sessão';
        disconnect.addEventListener('click', async () => {
          disconnect.disabled = true;
          try {
            await requestApi(`/api/admin/logins/${encodeURIComponent(editing)}/sessions/${index + 1}`, { method: 'DELETE' });
            collectProfiles();
            await refreshList(); renderProfiles();
            status(`Sessão do perfil ${index + 1} encerrada.`, 'success');
          } catch (error) { status(error.message, 'error'); disconnect.disabled = false; }
        });
        info.append(id, ip, platform, started, expires, agent, disconnect);
      }
      for (const device of registered) {
        const card = document.createElement('div'); card.className = 'access-registered-device';
        const heading = document.createElement('strong'); heading.textContent = `${device.id}${session?.device_id === device.id ? ' · EM USO' : ''}`;
        const network = document.createElement('span'); network.textContent = `Último IP: ${device.last_ip || 'não registrado'} · ${device.platform || 'plataforma desconhecida'}`;
        const when = document.createElement('span'); when.textContent = `Cadastrado: ${device.registered_at ? new Date(device.registered_at).toLocaleString('pt-BR', { timeZone: SP_TIMEZONE }) : 'não informado'} · Último acesso: ${device.last_seen_at ? new Date(device.last_seen_at).toLocaleString('pt-BR', { timeZone: SP_TIMEZONE }) : 'não informado'}`;
        const agent = document.createElement('span'); agent.textContent = `Aplicativo: ${device.user_agent || 'não informado'}`;
        const removeDevice = document.createElement('button'); removeDevice.type = 'button'; removeDevice.className = 'danger'; removeDevice.textContent = 'Remover dispositivo';
        removeDevice.addEventListener('click', async () => {
          if (!confirm(`Remover o dispositivo ${device.id} deste perfil? A sessão ativa dele será encerrada.`)) return;
          removeDevice.disabled = true;
          try {
            await requestApi(`/api/admin/logins/${encodeURIComponent(editing)}/devices/${index + 1}/${encodeURIComponent(device.id)}`, { method: 'DELETE' });
            collectProfiles(); await refreshList(); renderProfiles();
            status(`Dispositivo removido do perfil ${index + 1}.`, 'success');
          } catch (error) { status(error.message, 'error'); removeDevice.disabled = false; }
        });
        card.append(heading, network, when, agent, removeDevice); info.append(card);
      }
      row.append(info);
    }
    root.append(row);
  });
  $('#access-add-profile').disabled = profiles.length >= 7;
}

function showEditor(item = null) {
  editing = item?.login || '';
  const dates = initialDates();
  $('#access-editor').hidden = false;
  $('#access-editor-title').textContent = item ? `Editar ${item.login}` : 'Novo login';
  $('#access-login').value = item?.login || '';
  $('#access-login').readOnly = Boolean(item);
  $('#access-password').value = '';
  $('#access-password').required = !item;
  $('#access-name').value = item?.nome || '';
  $('#access-whatsapp').value = item?.whatsapp || '';
  $('#access-payment').value = item ? saoPauloLocal(item.data_pagamento) : dates.payment;
  $('#access-validity').value = item ? saoPauloLocal(item.data_validade) : dates.validity;
  $('#access-billing-day').value = item?.dia_fatura || dates.billingDay;
  $('#access-account-type').value = item?.tipo_conta || 'PREMIUM';
  $('#access-block-type').value = item?.tipo_bloqueio ?? 0;
  $('#access-active').checked = item?.status_ativo ?? true;
  $('#access-block-message').value = item?.mensagem_motivo_bloqueio || '';
  $('#access-save').textContent = item ? 'Salvar alterações' : 'Cadastrar login';
  profiles = item?.perfis?.map(profile => ({ ...profile })) || [{ nome: '', pin: '1234', avatar_url: '' }];
  renderProfiles(); status();
  $('#access-editor').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderList() {
  const query = $('#access-search').value.trim().toLocaleLowerCase('pt-BR');
  const filtered = logins.filter(item => `${item.login} ${item.nome} ${item.whatsapp}`.toLocaleLowerCase('pt-BR').includes(query));
  $('#access-count').textContent = `${filtered.length} de ${logins.length} logins`;
  const root = $('#access-list'); root.replaceChildren();
  for (const item of filtered) {
    const row = document.createElement('article'); row.className = 'access-row';
    const login = document.createElement('div');
    const strong = document.createElement('strong'); strong.textContent = item.login;
    const email = document.createElement('small'); email.textContent = item.email;
    login.append(strong, email);
    const client = document.createElement('div');
    const name = document.createElement('span'); name.textContent = item.nome || 'Sem nome';
    const phone = document.createElement('small'); phone.textContent = item.whatsapp;
    const deviceIds = new Set((item.dispositivos || []).map(device => device.id));
    const devices = document.createElement('small'); devices.className = 'access-device-count';
    devices.textContent = `${deviceIds.size} dispositivo${deviceIds.size === 1 ? '' : 's'} cadastrado${deviceIds.size === 1 ? '' : 's'} · ${(item.sessoes || []).length} perfil${item.sessoes?.length === 1 ? '' : 's'} em uso`;
    client.append(name, phone, devices);
    const validity = document.createElement('span'); validity.textContent = item.data_validade
      ? new Date(item.data_validade).toLocaleDateString('pt-BR', { timeZone: SP_TIMEZONE }) : 'Sem validade';
    const account = document.createElement('div');
    const type = document.createElement('strong'); type.textContent = item.tipo_conta;
    const badge = document.createElement('small'); badge.className = `access-badge${item.status_ativo ? '' : ' inactive'}`;
    badge.textContent = item.status_ativo ? 'Ativo' : 'Inativo'; account.append(type, badge);
    const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'secondary'; edit.textContent = 'Editar';
    edit.addEventListener('click', () => showEditor(item));
    row.append(login, client, validity, account, edit); root.append(row);
  }
  if (!filtered.length) $('#access-list-status').textContent = logins.length ? 'Nenhum login corresponde à busca.' : 'Nenhum login cadastrado.';
  else $('#access-list-status').textContent = '';
}

async function refreshList() {
  $('#access-list-status').textContent = 'Carregando logins…';
  const data = await requestApi('/api/admin/logins');
  logins = Array.isArray(data.logins) ? data.logins : [];
  renderList();
}

export function setupAccessManagement(request) {
  requestApi = request;
  $('#access-new').addEventListener('click', () => showEditor());
  $('#access-cancel').addEventListener('click', () => { $('#access-editor').hidden = true; status(); });
  $('#access-search').addEventListener('input', renderList);
  $('#access-add-profile').addEventListener('click', () => {
    collectProfiles();
    if (profiles.length < 7) { profiles.push({ nome: '', pin: '1234', avatar_url: '' }); renderProfiles(); }
  });
  $('#access-form').addEventListener('submit', async event => {
    event.preventDefault();
    const button = $('#access-save'); button.disabled = true; status('Salvando…');
    try {
      collectProfiles();
      const payload = {
        login: $('#access-login').value.trim().toLowerCase(), senha: $('#access-password').value,
        nome: $('#access-name').value.trim(), whatsapp: $('#access-whatsapp').value.trim(),
        data_pagamento: isoFromSaoPaulo($('#access-payment').value),
        data_validade: isoFromSaoPaulo($('#access-validity').value),
        dia_fatura: Number($('#access-billing-day').value), tipo_conta: $('#access-account-type').value,
        tipo_bloqueio: Number($('#access-block-type').value), status_ativo: $('#access-active').checked,
        mensagem_motivo_bloqueio: $('#access-block-message').value.trim(), perfis: profiles,
      };
      await requestApi(editing ? `/api/admin/logins/${encodeURIComponent(editing)}` : '/api/admin/logins', {
        method: editing ? 'PATCH' : 'POST', body: JSON.stringify(payload),
      });
      await refreshList();
      $('#access-editor').hidden = true;
      $('#access-list-status').textContent = editing ? 'Login atualizado com sucesso.' : 'Login cadastrado no Auth e Firestore.';
    } catch (error) { status(error.message, 'error'); }
    finally { button.disabled = false; }
  });
}

export async function loadAccessManagement() {
  $('#page-title').textContent = 'Gestão de Acessos';
  $('#access-management-panel').hidden = false;
  await refreshList();
}

export function resetAccessManagement() {
  logins = []; editing = ''; profiles = [];
  $('#access-search').value = '';
  $('#access-list').replaceChildren();
  $('#access-editor').hidden = true;
  $('#access-list-status').textContent = '';
  status();
}
