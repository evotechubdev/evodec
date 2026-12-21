const $ = selector => document.querySelector(selector);
const SP_TIMEZONE = 'America/Sao_Paulo';
let logins = [];
let editing = '';
let profiles = [];
let requestApi;
let uploadAvatarImage;
let avatarUploads = 0;
let parentalEdit = null;
let refreshTimer = 0;
let refreshTask = null;
let refreshGeneration = 0;
let nicknameEdit = null;

function sessionOnline(session) {
  return Boolean(session && Date.parse(session.presence_until || '') > Date.now());
}

function deviceLabel(device, session) {
  return device?.nickname || device?.device_name || session?.device_name || device?.platform || session?.platform || 'Dispositivo sem nome';
}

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
      ['Nome', 'name', 'text', 60], ['PIN de entrada', 'pin', 'password', 128], ['URL da foto (i.ibb.co)', 'avatar', 'url', 1000],
    ]) {
      const wrapper = document.createElement('label'); wrapper.textContent = label;
      if (field === 'pin') wrapper.className = 'access-profile-pin-field';
      const input = document.createElement('input'); input.type = type; input.maxLength = max;
      input.dataset[`profile${field[0].toUpperCase()}${field.slice(1)}`] = '';
      input.value = profile[field === 'name' ? 'nome' : field === 'pin' ? 'pin' : 'avatar_url'] || '';
      input.required = field !== 'avatar';
      if (field === 'pin') input.minLength = 4;
      wrapper.append(input); row.append(wrapper);
    }
    const pinInput = row.querySelector('[data-profile-pin]');
    const revealPin = document.createElement('button'); revealPin.type = 'button'; revealPin.className = 'secondary'; revealPin.textContent = 'Mostrar PIN';
    revealPin.addEventListener('click', () => {
      pinInput.type = pinInput.type === 'password' ? 'text' : 'password';
      revealPin.textContent = pinInput.type === 'password' ? 'Mostrar PIN' : 'Ocultar PIN';
    });
    pinInput.parentElement.append(revealPin);
    const avatarInput = row.querySelector('[data-profile-avatar]');
    const photo = document.createElement('div'); photo.className = 'access-profile-photo';
    const preview = document.createElement('img'); preview.className = 'access-avatar-preview'; preview.alt = `Foto do perfil ${index + 1}`;
    const updatePreview = () => {
      const url = avatarInput.value.trim();
      preview.hidden = !/^https:\/\//i.test(url);
      if (preview.hidden) preview.removeAttribute('src'); else preview.src = url;
    };
    avatarInput.addEventListener('input', updatePreview); updatePreview();
    const fileLabel = document.createElement('label'); fileLabel.textContent = 'Enviar foto do perfil';
    const file = document.createElement('input'); file.type = 'file'; file.accept = 'image/jpeg,image/png,image/webp';
    fileLabel.append(file);
    const uploadStatus = document.createElement('small'); uploadStatus.textContent = 'JPEG, PNG ou WebP. A foto será ajustada para o perfil.';
    file.addEventListener('change', async () => {
      const selected = file.files?.[0];
      if (!selected) return;
      avatarUploads++; file.disabled = true; $('#access-save').disabled = true;
      uploadStatus.textContent = 'Enviando foto…';
      try {
        avatarInput.value = await uploadAvatarImage(selected);
        updatePreview();
        uploadStatus.textContent = 'Foto enviada. Clique em Salvar alterações para aplicar ao perfil.';
      } catch (error) { uploadStatus.textContent = error.message; }
      finally {
        avatarUploads--; file.disabled = false; file.value = '';
        $('#access-save').disabled = avatarUploads > 0;
      }
    });
    const clearPhoto = document.createElement('button'); clearPhoto.type = 'button'; clearPhoto.className = 'secondary'; clearPhoto.textContent = 'Remover foto';
    clearPhoto.addEventListener('click', () => { avatarInput.value = ''; updatePreview(); uploadStatus.textContent = 'Foto removida. Salve o login para aplicar.'; });
    photo.append(preview, fileLabel, uploadStatus, clearPhoto);
    const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'secondary'; remove.textContent = 'Remover';
    remove.disabled = profiles.length === 1;
    remove.addEventListener('click', () => { collectProfiles(); profiles.splice(index, 1); renderProfiles(); });
    row.prepend(number); row.append(remove, photo);
    if (editing) {
      const session = currentLogin?.sessoes?.find(item => item.profile === index + 1);
      const registered = (currentLogin?.dispositivos || []).filter(item => item.profile === index + 1);
      const activeDevice = registered.find(item => item.id === session?.device_id);
      const info = document.createElement('div'); info.className = 'access-session-info';
      const headline = document.createElement('strong'); headline.textContent = `${registered.length}/4 dispositivos cadastrados · ${sessionOnline(session) ? 'ONLINE' : 'OFFLINE'}`;
      info.append(headline);
      if (session) {
        const activeName = document.createElement('span'); activeName.textContent = `${sessionOnline(session) ? 'Dispositivo conectado' : 'Último dispositivo da sessão'}: ${deviceLabel(activeDevice, session)}`;
        const id = document.createElement('span'); id.textContent = `ID do dispositivo: ${session.device_id || 'não informado pelo aplicativo'}`;
        const ip = document.createElement('span'); ip.textContent = `IP de rede: ${session.ip_address || 'não registrado'}`;
        const platform = document.createElement('span'); platform.textContent = `Plataforma: ${session.platform || 'não informada'}${session.client_version ? ` · Versão ${session.client_version}` : ''}`;
        const started = document.createElement('span'); started.textContent = `Conectado em: ${session.started_at ? new Date(session.started_at).toLocaleString('pt-BR', { timeZone: SP_TIMEZONE }) : 'não informado'}`;
        const lastSeen = document.createElement('span'); lastSeen.textContent = `Última presença: ${session.last_seen_at ? new Date(session.last_seen_at).toLocaleString('pt-BR', { timeZone: SP_TIMEZONE }) : 'não informada'}`;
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
        info.append(activeName, id, ip, platform, started, lastSeen, expires, agent, disconnect);
      }
      for (const device of registered) {
        const card = document.createElement('div'); card.className = 'access-registered-device';
        const deviceOnline = sessionOnline(session) && session.device_id === device.id;
        const heading = document.createElement('div'); heading.className = 'access-registered-device-heading';
        const deviceName = document.createElement('strong'); deviceName.textContent = deviceLabel(device);
        const deviceStatus = document.createElement('span'); deviceStatus.className = `access-presence${deviceOnline ? ' online' : ''}`;
        deviceStatus.textContent = deviceOnline ? 'ONLINE' : 'OFFLINE';
        heading.append(deviceName, deviceStatus);
        const id = document.createElement('span'); id.textContent = `ID: ${device.id}`;
        const reportedName = document.createElement('span'); reportedName.textContent = `Nome informado pelo aplicativo: ${device.device_name || 'não informado'}`;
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
        card.append(heading, id, reportedName, network, when, agent, removeDevice); info.append(card);
      }
      row.append(info);
    }
    root.append(row);
  });
  $('#access-add-profile').disabled = profiles.length >= 7;
}

function showEditor(item = null, focus = '') {
  if (avatarUploads > 0) { status('Aguarde o envio da foto antes de trocar de login.', 'error'); return; }
  editing = item?.login || '';
  const dates = initialDates();
  $('#access-editor').hidden = false;
  $('#access-editor-title').textContent = item ? `Editar ${item.login}` : 'Novo login';
  $('#access-login').value = item?.login || '';
  $('#access-login').readOnly = Boolean(item);
  $('#access-password').value = '';
  $('#access-password').required = !item;
  $('#access-password-confirm').value = '';
  $('#access-password-confirm').required = !item;
  $('#access-name').value = item?.nome || '';
  $('#access-whatsapp').value = item?.whatsapp || '';
  $('#access-payment').value = item ? saoPauloLocal(item.data_pagamento) : dates.payment;
  $('#access-validity').value = item ? saoPauloLocal(item.data_validade) : dates.validity;
  $('#access-billing-day').value = item?.dia_fatura || dates.billingDay;
  $('#access-account-type').value = item?.tipo_conta || 'PREMIUM';
  $('#access-discount').value = item?.desconto ?? 0;
  $('#access-block-type').value = item?.tipo_bloqueio ?? 0;
  $('#access-active').checked = item?.status_ativo ?? true;
  $('#access-block-message').value = item?.mensagem_motivo_bloqueio || '';
  $('#access-save').textContent = item ? 'Salvar alterações' : 'Cadastrar login';
  profiles = item?.perfis?.map(profile => ({ ...profile })) || [{ nome: '', pin: '1234', avatar_url: '' }];
  renderProfiles(); status();
  $('#access-editor').scrollIntoView({ behavior: 'smooth', block: 'start' });
  if (focus === 'password') $('#access-password').focus();
  else if (Number.isInteger(focus)) $('#access-profiles').querySelectorAll('.access-profile')[focus - 1]?.querySelector('[data-profile-pin]')?.focus();
}

function parentalStatus(message = '', type = '') {
  const node = $('#access-parental-status'); node.textContent = message; node.className = type;
}

async function openParental(item) {
  const requestState = { login: item.login, revision: '', configured: false, busy: false };
  parentalEdit = requestState;
  $('#access-parental-editor').hidden = false;
  $('#access-parental-title').textContent = `Controle parental · ${item.login}`;
  $('#access-parental-profiles').replaceChildren();
  $('#access-parental-pin').value = '';
  $('#access-parental-save').disabled = true;
  parentalStatus('Carregando permissões…');
  $('#access-parental-editor').scrollIntoView({ behavior: 'smooth', block: 'start' });
  try {
    const data = await requestApi(`/api/admin/logins/${encodeURIComponent(item.login)}/parental`);
    if (parentalEdit !== requestState) return;
    requestState.revision = data.revision;
    requestState.configured = data.configured === true;
    const root = $('#access-parental-profiles');
    for (const profile of data.profiles || []) {
      const label = document.createElement('label'); label.textContent = `Perfil ${profile.profile}: ${profile.name}`;
      const select = document.createElement('select'); select.dataset.profile = String(profile.profile);
      for (const [value, text] of [['free', 'Liberado'], ['pin', 'Pedir PIN'], ['hidden', 'Oculto e bloqueado']]) {
        const option = document.createElement('option'); option.value = value; option.textContent = text; select.append(option);
      }
      select.value = profile.adultMode;
      label.append(select); root.append(label);
    }
    $('#access-parental-pin').required = !requestState.configured;
    $('#access-parental-pin-label').firstChild.textContent = requestState.configured
      ? 'Novo PIN parental (opcional; deixe vazio para manter)' : 'Definir PIN parental (4 a 8 números)';
    $('#access-parental-save').disabled = false;
    parentalStatus(requestState.configured ? 'Permissões carregadas. O PIN atual não é exibido.' : 'Controle parental ainda não cadastrado. Defina um PIN.');
  } catch (error) {
    if (parentalEdit === requestState) parentalStatus(error.message, 'error');
  }
}

function deviceOverview(item, profileNumber, device, session) {
  const row = document.createElement('div'); row.className = 'access-overview-device';
  const heading = document.createElement('div'); heading.className = 'access-overview-device-heading';
  const deviceOnline = sessionOnline(session) && session.device_id === device.id;
  const name = document.createElement('strong'); name.textContent = deviceLabel(device);
  const badge = document.createElement('span'); badge.className = `access-presence${deviceOnline ? ' online' : ''}`;
  badge.textContent = deviceOnline ? 'ONLINE' : 'OFFLINE';
  const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'secondary'; edit.textContent = 'Editar apelido';
  edit.setAttribute('aria-label', `Editar apelido de ${deviceLabel(device)} no perfil ${profileNumber}`);
  const key = `${item.login}:${profileNumber}:${device.id}`;
  edit.addEventListener('click', () => {
    nicknameEdit = { key, login: item.login, profile: profileNumber, deviceId: device.id, value: device.nickname || '', busy: false, error: '' };
    renderList();
    $('#access-list [data-access-nickname-input]')?.focus();
  });
  heading.append(name, badge, edit);
  const id = document.createElement('small'); id.textContent = `ID: ${device.id}`;
  row.append(heading, id);
  if (nicknameEdit?.key === key) {
    const editor = document.createElement('div'); editor.className = 'access-inline-nickname';
    const input = document.createElement('input'); input.type = 'text'; input.maxLength = 60;
    input.value = nicknameEdit.value; input.placeholder = 'Ex.: TV da sala';
    input.dataset.accessNicknameInput = '';
    input.setAttribute('aria-label', `Apelido do dispositivo no perfil ${profileNumber}`);
    input.addEventListener('input', () => { nicknameEdit.value = input.value; nicknameEdit.error = ''; });
    const save = document.createElement('button'); save.type = 'button'; save.textContent = 'Salvar'; save.disabled = nicknameEdit.busy;
    save.addEventListener('click', async () => {
      const pending = nicknameEdit;
      if (!pending || pending.busy) return;
      pending.busy = true; save.disabled = true;
      try {
        await requestApi(`/api/admin/logins/${encodeURIComponent(pending.login)}/devices/${pending.profile}/${encodeURIComponent(pending.deviceId)}`, {
          method: 'PATCH', body: JSON.stringify({ nickname: pending.value.trim() }),
        });
        const saved = logins.find(login => login.login === pending.login)?.dispositivos
          ?.find(entry => entry.profile === pending.profile && entry.id === pending.deviceId);
        if (saved) saved.nickname = pending.value.trim();
        nicknameEdit = null;
        renderList();
        await refreshList({ silent: true });
        $('#access-list-status').textContent = 'Apelido salvo no dispositivo deste perfil.';
      } catch (error) {
        pending.busy = false; pending.error = error.message;
        renderList();
        $('#access-list [data-access-nickname-input]')?.focus();
      }
    });
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); save.click(); }
      if (event.key === 'Escape') { nicknameEdit = null; renderList(); }
    });
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'secondary'; cancel.textContent = 'Cancelar';
    cancel.addEventListener('click', () => { nicknameEdit = null; renderList(); });
    editor.append(input, save, cancel);
    row.append(editor);
    if (nicknameEdit.error) {
      const error = document.createElement('small'); error.className = 'access-nickname-error'; error.textContent = nicknameEdit.error;
      row.append(error);
    }
  }
  return row;
}

function profileOverview(item) {
  const root = document.createElement('div'); root.className = 'access-profile-overview';
  for (const [index, profile] of (item.perfis || []).entries()) {
    const profileNumber = index + 1;
    const session = (item.sessoes || []).find(entry => entry.profile === profileNumber);
    const registered = (item.dispositivos || []).filter(entry => entry.profile === profileNumber);
    const latest = [...registered].sort((a, b) => Date.parse(b.last_seen_at || '') - Date.parse(a.last_seen_at || ''))[0];
    const activeDevice = registered.find(entry => entry.id === session?.device_id);
    const online = sessionOnline(session);
    const shownDevice = online ? activeDevice || latest : latest;
    const card = document.createElement('div'); card.className = `access-profile-summary${online ? ' online' : ''}`;
    const heading = document.createElement('div'); heading.className = 'access-profile-summary-heading';
    const avatar = document.createElement('span'); avatar.className = 'access-profile-summary-avatar';
    const fallback = document.createElement('span'); fallback.textContent = (profile.nome || `P${profileNumber}`).trim().charAt(0).toLocaleUpperCase('pt-BR');
    avatar.append(fallback);
    if (/^https:\/\//i.test(profile.avatar_url || '')) {
      const photo = document.createElement('img'); photo.alt = ''; photo.loading = 'lazy'; photo.src = profile.avatar_url;
      photo.addEventListener('error', () => { photo.remove(); });
      avatar.append(photo);
    }
    const name = document.createElement('strong'); name.textContent = `Perfil ${profileNumber}: ${profile.nome || `perfil${profileNumber}`}`;
    const badge = document.createElement('span'); badge.className = `access-presence${online ? ' online' : ''}`; badge.textContent = online ? 'ONLINE' : 'OFFLINE';
    const manage = document.createElement('button'); manage.type = 'button'; manage.className = 'secondary'; manage.textContent = 'PIN e foto';
    manage.setAttribute('aria-label', `Gerenciar PIN e foto do perfil ${profileNumber}`);
    manage.addEventListener('click', () => showEditor(item, profileNumber));
    heading.append(avatar, name, badge, manage);
    const count = document.createElement('small'); count.textContent = `${registered.length}/4 dispositivos cadastrados`;
    const deviceList = document.createElement('div'); deviceList.className = 'access-profile-devices';
    if (!registered.length) {
      const empty = document.createElement('small'); empty.textContent = 'Nenhum dispositivo cadastrado neste perfil.';
      deviceList.append(empty);
    }
    for (const device of registered) deviceList.append(deviceOverview(item, profileNumber, device, session));
    const ip = document.createElement('small'); ip.textContent = `${online ? 'IP atual' : 'Último IP'}: ${online ? session?.ip_address || shownDevice?.last_ip || 'não registrado' : shownDevice?.last_ip || 'não registrado'}`;
    const seenAt = online ? session?.last_seen_at : shownDevice?.last_seen_at;
    const seen = document.createElement('small'); seen.textContent = `${online ? 'Última presença' : 'Última entrada'}: ${seenAt ? new Date(seenAt).toLocaleString('pt-BR', { timeZone: SP_TIMEZONE }) : 'não informada'}`;
    card.append(heading, count, deviceList, ip, seen); root.append(card);
  }
  return root;
}

function renderDashboard() {
  const accountTypes = ['FREE', 'BASIC', 'STANDARD', 'PREMIUM'];
  const byType = new Map(accountTypes.map(type => [type, { total: 0, online: 0 }]));
  let profiles = 0, onlineProfiles = 0, devices = 0, onlineDevices = 0, onlineLogins = 0;
  for (const login of logins) {
    const profileCount = login.perfis?.length || 0;
    const sessions = (login.sessoes || []).filter(session => sessionOnline(session) && session.profile >= 1 && session.profile <= profileCount);
    const registered = login.dispositivos || [];
    const type = byType.get(login.tipo_conta) || byType.get('STANDARD');
    type.total++;
    if (sessions.length) { onlineLogins++; type.online++; }
    profiles += profileCount;
    onlineProfiles += sessions.length;
    devices += registered.length;
    onlineDevices += registered.filter(device => sessions.some(session => session.profile === device.profile && session.device_id === device.id)).length;
  }
  $('#access-kpi-online-logins').textContent = String(onlineLogins);
  $('#access-kpi-devices').textContent = String(devices);
  $('#access-kpi-logins').textContent = String(logins.length);
  $('#access-kpi-profiles').textContent = String(profiles);
  $('#access-kpi-profiles-online').textContent = `${onlineProfiles} online agora`;
  $('#access-device-online').textContent = String(onlineDevices);
  $('#access-device-offline').textContent = String(devices - onlineDevices);
  $('#access-donut-value').textContent = String(onlineDevices);
  const donut = $('#access-device-donut');
  const onlinePercent = devices ? onlineDevices / devices * 100 : 0;
  donut.style.background = devices
    ? `conic-gradient(#27d987 0 ${onlinePercent}%, #53647a ${onlinePercent}% 100%)` : '#313c4c';
  donut.setAttribute('aria-label', `${onlineDevices} dispositivos online e ${devices - onlineDevices} offline`);
  const chart = $('#access-account-chart'); chart.replaceChildren();
  const max = Math.max(1, ...[...byType.values()].map(value => value.total));
  for (const typeName of accountTypes) {
    const values = byType.get(typeName);
    const row = document.createElement('div'); row.className = 'access-account-chart-row';
    const label = document.createElement('span'); label.textContent = typeName;
    const track = document.createElement('div'); track.className = 'access-account-track';
    const online = document.createElement('span'); online.className = 'online'; online.style.width = `${values.online / max * 100}%`;
    const offline = document.createElement('span'); offline.className = 'offline'; offline.style.width = `${(values.total - values.online) / max * 100}%`;
    track.setAttribute('aria-label', `${values.online} logins online e ${values.total - values.online} offline`);
    track.append(online, offline);
    const total = document.createElement('strong'); total.textContent = String(values.total);
    row.append(label, track, total); chart.append(row);
  }
}

function renderList() {
  const activeInput = document.activeElement?.dataset?.accessNicknameInput === '' ? document.activeElement : null;
  const selectionStart = activeInput?.selectionStart;
  const selectionEnd = activeInput?.selectionEnd;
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
    const deviceCount = (item.dispositivos || []).length;
    const devices = document.createElement('small'); devices.className = 'access-device-count';
    const onlineCount = (item.sessoes || []).filter(sessionOnline).length;
    devices.textContent = `${deviceCount} cadastro${deviceCount === 1 ? '' : 's'} de dispositivo · ${onlineCount} perfil${onlineCount === 1 ? '' : 's'} online`;
    client.append(name, phone, devices);
    const validity = document.createElement('span'); validity.textContent = item.data_validade
      ? new Date(item.data_validade).toLocaleDateString('pt-BR', { timeZone: SP_TIMEZONE }) : 'Sem validade';
    const account = document.createElement('div');
    const type = document.createElement('strong'); type.textContent = item.tipo_conta;
    const badge = document.createElement('small'); badge.className = `access-badge${item.status_ativo ? '' : ' inactive'}`;
    badge.textContent = item.status_ativo ? 'Conta ativa' : 'Conta inativa';
    const presence = document.createElement('small'); presence.className = `access-presence${onlineCount ? ' online' : ''}`;
    presence.textContent = onlineCount ? 'ONLINE' : 'OFFLINE';
    account.append(type, badge, presence);
    const actions = document.createElement('div'); actions.className = 'access-row-actions';
    const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'secondary'; edit.textContent = 'Editar dados';
    edit.addEventListener('click', () => showEditor(item));
    const password = document.createElement('button'); password.type = 'button'; password.className = 'secondary'; password.textContent = 'Alterar senha';
    password.addEventListener('click', () => showEditor(item, 'password'));
    const parental = document.createElement('button'); parental.type = 'button'; parental.className = 'secondary'; parental.textContent = 'Controle parental';
    parental.addEventListener('click', () => { void openParental(item); });
    actions.append(edit, password, parental);
    row.append(login, client, validity, account, actions, profileOverview(item)); root.append(row);
  }
  if (!filtered.length) $('#access-list-status').textContent = logins.length ? 'Nenhum login corresponde à busca.' : 'Nenhum login cadastrado.';
  else $('#access-list-status').textContent = '';
  if (activeInput) {
    const replacement = root.querySelector('[data-access-nickname-input]');
    if (replacement) {
      replacement.focus();
      replacement.setSelectionRange(selectionStart, selectionEnd);
    }
  }
}

async function refreshList({ silent = false } = {}) {
  if (refreshTask) {
    if (silent) return refreshTask;
    await refreshTask.catch(() => {});
  }
  const generation = refreshGeneration;
  if (!silent) $('#access-list-status').textContent = 'Carregando logins…';
  const task = (async () => {
    try {
      const data = await requestApi('/api/admin/logins');
      if (generation !== refreshGeneration) return;
      logins = Array.isArray(data.logins) ? data.logins : [];
      renderDashboard();
      renderList();
      if (editing && avatarUploads === 0 && !$('#access-editor').hidden && !$('#access-form').contains(document.activeElement)) {
        collectProfiles(); renderProfiles();
      }
      $('#access-refresh-status').textContent = `Estado atualizado às ${new Date().toLocaleTimeString('pt-BR', { timeZone: SP_TIMEZONE })}. Atualização automática a cada 10 segundos.`;
    } catch (error) {
      if (generation === refreshGeneration) {
        renderList();
        $('#access-refresh-status').textContent = `Falha na atualização automática: ${error.message}`;
      }
      if (!silent) throw error;
    }
  })();
  refreshTask = task;
  try { await task; } finally { if (refreshTask === task) refreshTask = null; }
}

export function pauseAccessManagement() {
  window.clearInterval(refreshTimer); refreshTimer = 0;
  refreshGeneration++;
}

export function setupAccessManagement(request, uploadAvatar) {
  requestApi = request;
  uploadAvatarImage = uploadAvatar;
  $('#access-new').addEventListener('click', () => showEditor());
  $('#access-cancel').addEventListener('click', () => { $('#access-editor').hidden = true; status(); });
  $('#access-parental-close').addEventListener('click', () => {
    parentalEdit = null; $('#access-parental-editor').hidden = true; parentalStatus();
  });
  $('#access-parental-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (!parentalEdit || parentalEdit.busy) return;
    const pin = $('#access-parental-pin').value;
    if ((pin || !parentalEdit.configured) && !/^\d{4,8}$/.test(pin)) {
      parentalStatus('Use um PIN parental de 4 a 8 números.', 'error'); return;
    }
    const profiles = [...$('#access-parental-profiles').querySelectorAll('select')]
      .map(select => ({ profile: Number(select.dataset.profile), adultMode: select.value }));
    const state = parentalEdit;
    state.busy = true; $('#access-parental-save').disabled = true; parentalStatus('Salvando permissões…');
    try {
      const result = await requestApi(`/api/admin/logins/${encodeURIComponent(state.login)}/parental`, {
        method: 'PATCH', body: JSON.stringify({ profiles, expectedRevision: state.revision, newPin: pin }),
      });
      if (parentalEdit !== state) return;
      state.revision = result.revision; state.configured = true;
      $('#access-parental-pin').value = ''; $('#access-parental-pin').required = false;
      $('#access-parental-pin-label').firstChild.textContent = 'Novo PIN parental (opcional; deixe vazio para manter)';
      parentalStatus('Controle parental salvo. As sessões dos perfis foram encerradas para aplicar as permissões.', 'success');
      await refreshList({ silent: true });
    } catch (error) { if (parentalEdit === state) parentalStatus(error.message, 'error'); }
    finally { state.busy = false; if (parentalEdit === state) $('#access-parental-save').disabled = false; }
  });
  $('#access-search').addEventListener('input', renderList);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !$('#access-management-panel').hidden) void refreshList({ silent: true });
  });
  $('#access-add-profile').addEventListener('click', () => {
    collectProfiles();
    if (profiles.length < 7) { profiles.push({ nome: '', pin: '1234', avatar_url: '' }); renderProfiles(); }
  });
  $('#access-form').addEventListener('submit', async event => {
    event.preventDefault();
    const button = $('#access-save'); button.disabled = true; status('Salvando…');
    try {
      if (avatarUploads > 0) throw new Error('Aguarde o envio da foto terminar.');
      if ($('#access-password').value !== $('#access-password-confirm').value) throw new Error('A confirmação da senha não corresponde à senha nova.');
      collectProfiles();
      const payload = {
        login: $('#access-login').value.trim().toLowerCase(), senha: $('#access-password').value,
        nome: $('#access-name').value.trim(), whatsapp: $('#access-whatsapp').value.trim(),
        data_pagamento: isoFromSaoPaulo($('#access-payment').value),
        data_validade: isoFromSaoPaulo($('#access-validity').value),
        dia_fatura: Number($('#access-billing-day').value), tipo_conta: $('#access-account-type').value,
        desconto: Number($('#access-discount').value),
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
  window.clearInterval(refreshTimer);
  refreshTimer = window.setInterval(() => {
    if (!$('#access-management-panel').hidden && document.visibilityState === 'visible') void refreshList({ silent: true });
  }, 10_000);
}

export function resetAccessManagement() {
  pauseAccessManagement();
  logins = []; editing = ''; profiles = []; nicknameEdit = null; parentalEdit = null;
  renderDashboard();
  $('#access-search').value = '';
  $('#access-list').replaceChildren();
  $('#access-editor').hidden = true;
  $('#access-parental-editor').hidden = true;
  $('#access-list-status').textContent = '';
  $('#access-refresh-status').textContent = '';
  status();
}
