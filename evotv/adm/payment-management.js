const $ = selector => document.querySelector(selector);
const TIMEZONE = 'America/Sao_Paulo';
const money = value => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value) || 0);
let requestApi;
let payments = [];
let accounts = [];
let editingPayment = null;

function localDateTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit',
    minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
}

function isoFromLocal(value, optional = false) {
  if (!value && optional) return '';
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(value)) throw new Error('Preencha as datas obrigatórias.');
  const iso = `${value.length === 16 ? `${value}:00` : value}-03:00`;
  if (!Number.isFinite(Date.parse(iso))) throw new Error('Informe datas válidas.');
  return iso;
}

function formattedDate(value, dateOnly = false) {
  if (!value) return 'Não registrada';
  const date = new Date(dateOnly ? `${value}T12:00:00-03:00` : value);
  if (!Number.isFinite(date.getTime())) return 'Não registrada';
  return date.toLocaleString('pt-BR', { timeZone: TIMEZONE, day: '2-digit', month: '2-digit', year: 'numeric',
    ...(dateOnly ? {} : { hour: '2-digit', minute: '2-digit', second: '2-digit' }) });
}

function message(selector, text, type = '') {
  const node = $(selector);
  node.textContent = text;
  node.className = type;
}

function field(label, value) {
  const root = document.createElement('div');
  const caption = document.createElement('small'); caption.textContent = label;
  const content = document.createElement('strong'); content.textContent = value;
  root.append(caption, content);
  return root;
}

function printReceipt(item) {
  const values = {
    '#receipt-name': item.customerName || 'Cliente não informado',
    '#receipt-login': item.login, '#receipt-plan': item.accountType,
    '#receipt-base': money(item.baseValue), '#receipt-discount': money(item.discount),
    '#receipt-value': money(item.value), '#receipt-profiles': `${item.profileCount} perfil${item.profileCount === 1 ? '' : 's'}`,
    '#receipt-download-pc': ['FREE', 'PREMIUM'].includes(item.accountType) ? 'Disponível' : 'Não disponível',
    '#receipt-download-android': ['FREE', 'PREMIUM'].includes(item.accountType) ? 'Disponível' : 'Não disponível',
    '#receipt-blocked': formattedDate(item.blockedAt), '#receipt-paid': formattedDate(item.paymentAt),
    '#receipt-released': formattedDate(item.releasedAt), '#receipt-validity': formattedDate(item.validUntil),
    '#receipt-invoice': formattedDate(item.invoiceDate, true), '#receipt-billing-day': `Dia ${item.billingDay}`,
    '#receipt-reference': item.reference ? `Referência: ${item.reference}` : '',
    '#receipt-issued': `Documento emitido em ${new Date().toLocaleDateString('pt-BR', { timeZone: TIMEZONE })}`,
  };
  for (const [selector, value] of Object.entries(values)) $(selector).textContent = value;
  $('#payment-receipt').hidden = false;
  window.print();
}

function renderList() {
  const query = $('#payment-search').value.trim().toLocaleLowerCase('pt-BR');
  const filtered = payments.filter(item => `${item.login} ${item.customerName} ${item.reference}`.toLocaleLowerCase('pt-BR').includes(query));
  $('#payment-count').textContent = `${filtered.length} de ${payments.length} pagamentos`;
  const root = $('#payment-list'); root.replaceChildren();
  for (const item of filtered) {
    const card = document.createElement('article'); card.className = 'payment-history-card';
    const heading = document.createElement('div'); heading.className = 'payment-history-heading';
    const title = document.createElement('div');
    const name = document.createElement('strong'); name.textContent = item.customerName || item.login;
    const login = document.createElement('small'); login.textContent = `${item.login} · ${item.accountType} · ${item.source === 'manual' ? 'Manual' : 'GateGuard'}${item.correctedAt ? ' · Corrigido' : ''}`;
    title.append(name, login);
    const amount = document.createElement('strong'); amount.className = 'payment-history-amount'; amount.textContent = money(item.value);
    heading.append(title, amount);
    const details = document.createElement('div'); details.className = 'payment-history-details';
    details.append(
      field('Pagamento', formattedDate(item.paymentAt)), field('Liberação', formattedDate(item.releasedAt)),
      field('Validade', formattedDate(item.validUntil)), field('Bloqueio', formattedDate(item.blockedAt)),
      field('Fatura', formattedDate(item.invoiceDate, true)), field('Desconto', money(item.discount)),
    );
    const footer = document.createElement('div'); footer.className = 'payment-history-footer';
    const reference = document.createElement('small'); reference.textContent = item.reference ? `Referência: ${item.reference}` : 'Sem referência';
    const actions = document.createElement('div'); actions.className = 'payment-history-actions';
    const correct = document.createElement('button'); correct.type = 'button'; correct.className = 'secondary'; correct.textContent = 'Corrigir dados';
    correct.addEventListener('click', () => openEditor(item));
    const print = document.createElement('button'); print.type = 'button'; print.className = 'secondary'; print.textContent = 'Imprimir comprovante';
    print.addEventListener('click', () => printReceipt(item));
    actions.append(correct, print);
    footer.append(reference, actions);
    card.append(heading, details, footer); root.append(card);
  }
  message('#payment-list-status', filtered.length ? '' : payments.length ? 'Nenhum pagamento corresponde à busca.' : 'Nenhum pagamento confirmado registrado.');
}

function selectedAccount() { return accounts.find(item => item.login === $('#payment-login').value); }

function updateValue() {
  const base = Number($('#payment-base').value);
  const discount = Number($('#payment-discount').value);
  $('#payment-value').value = Number.isFinite(base - discount) && base > discount ? (base - discount).toFixed(2) : '';
}

function fillFromAccount() {
  const item = selectedAccount();
  if (!item) return;
  const currentValidity = Date.parse(item.validUntil || '');
  const nextValidity = new Date(Math.max(Date.now(), Number.isFinite(currentValidity) ? currentValidity : 0) + 30 * 86400_000);
  $('#payment-name').value = item.customerName;
  $('#payment-plan').value = item.accountType === 'FREE' ? 'BASIC' : item.accountType;
  $('#payment-profiles').value = item.profileCount;
  $('#payment-base').value = item.baseValue || '';
  $('#payment-discount').value = item.discount;
  $('#payment-blocked').value = localDateTime(item.blockedAt);
  $('#payment-date').value = localDateTime(new Date());
  $('#payment-released').value = localDateTime(new Date());
  $('#payment-validity').value = localDateTime(nextValidity);
  $('#payment-invoice-date').value = localDateTime(Number.isFinite(currentValidity) && currentValidity > Date.now() ? item.validUntil : new Date()).slice(0, 10);
  $('#payment-billing-day').value = item.billingDay;
  updateValue();
}

function openEditor(item = null) {
  editingPayment = item;
  $('#payment-editor').hidden = false;
  $('#payment-form').reset();
  $('#payment-editor-title').textContent = item ? `Corrigir pagamento · ${item.login}` : 'Registrar pagamento';
  $('#payment-save').textContent = item ? 'Salvar correção' : 'Salvar pagamento';
  $('#payment-login').replaceChildren(new Option('Selecione um cliente', ''), ...accounts.map(account => new Option(`${account.login} · ${account.customerName}`, account.login)));
  if (item) {
    if (!accounts.some(account => account.login === item.login)) $('#payment-login').append(new Option(item.login, item.login));
    $('#payment-login').value = item.login;
    $('#payment-name').value = item.customerName;
    $('#payment-plan').value = item.accountType;
    $('#payment-profiles').value = item.profileCount;
    $('#payment-base').value = item.baseValue;
    $('#payment-discount').value = item.discount;
    $('#payment-value').value = item.value;
    $('#payment-blocked').value = localDateTime(item.blockedAt);
    $('#payment-date').value = localDateTime(item.paymentAt);
    $('#payment-released').value = localDateTime(item.releasedAt);
    $('#payment-validity').value = localDateTime(item.validUntil);
    $('#payment-invoice-date').value = item.invoiceDate;
    $('#payment-billing-day').value = item.billingDay;
    $('#payment-method').value = item.method || 'PIX';
    $('#payment-reference').value = item.reference || '';
    $('#payment-notes').value = item.notes || '';
  }
  $('#payment-login').disabled = Boolean(item);
  message('#payment-form-status', '');
  $('#payment-editor').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export async function loadPaymentManagement() {
  $('#page-title').textContent = 'Gestão de Pagamentos';
  $('#payment-management-panel').hidden = false;
  message('#payment-list-status', 'Carregando pagamentos…');
  const [history, clients] = await Promise.all([
    requestApi('/api/admin/payment-history'), requestApi('/api/admin/payment-accounts'),
  ]);
  payments = Array.isArray(history.payments) ? history.payments : [];
  accounts = Array.isArray(clients.accounts)
    ? clients.accounts.filter(account => String(account.accountType || '').trim().toUpperCase() !== 'FREE')
    : [];
  renderList();
}

export function setupPaymentManagement(request) {
  requestApi = request;
  $('#payment-search').addEventListener('input', renderList);
  $('#payment-new').addEventListener('click', () => openEditor());
  $('#payment-cancel').addEventListener('click', () => { $('#payment-editor').hidden = true; editingPayment = null; });
  $('#payment-login').addEventListener('change', fillFromAccount);
  for (const selector of ['#payment-base', '#payment-discount']) $(selector).addEventListener('input', updateValue);
  $('#payment-form').addEventListener('submit', async event => {
    event.preventDefault();
    const button = $('#payment-save'); button.disabled = true;
    message('#payment-form-status', 'Salvando…');
    try {
      const payload = {
        login: $('#payment-login').value, customerName: $('#payment-name').value.trim(),
        accountType: $('#payment-plan').value, profileCount: Number($('#payment-profiles').value),
        baseValue: Number($('#payment-base').value), discount: Number($('#payment-discount').value),
        value: Number($('#payment-value').value), blockedAt: isoFromLocal($('#payment-blocked').value, true),
        paymentAt: isoFromLocal($('#payment-date').value), releasedAt: isoFromLocal($('#payment-released').value),
        validUntil: isoFromLocal($('#payment-validity').value), invoiceDate: $('#payment-invoice-date').value,
        billingDay: Number($('#payment-billing-day').value), method: $('#payment-method').value,
        reference: $('#payment-reference').value.trim(), notes: $('#payment-notes').value.trim(),
        applyAccount: $('#payment-apply-account').checked,
      };
      const edit = editingPayment;
      if (edit) payload.source = edit.source;
      await requestApi(edit ? `/api/admin/payment-history/${encodeURIComponent(edit.id)}` : '/api/admin/payment-history', {
        method: edit ? 'PATCH' : 'POST', body: JSON.stringify(payload),
      });
      await loadPaymentManagement();
      $('#payment-editor').hidden = true;
      editingPayment = null;
      message('#payment-list-status', edit ? 'Pagamento corrigido com sucesso.' : 'Pagamento registrado com sucesso.', 'success');
    } catch (error) { message('#payment-form-status', error.message, 'error'); }
    finally { button.disabled = false; }
  });
  window.addEventListener('afterprint', () => { $('#payment-receipt').hidden = true; });
}

export function resetPaymentManagement() {
  payments = []; accounts = []; editingPayment = null;
  $('#payment-editor').hidden = true;
  $('#payment-list').replaceChildren();
  $('#payment-search').value = '';
  $('#payment-receipt').hidden = true;
}
