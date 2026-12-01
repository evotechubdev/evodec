'use strict';

const form = document.querySelector('#form');
const login = document.querySelector('#login');
const password = document.querySelector('#password');
const status = document.querySelector('#status');
const manual = document.querySelector('#manual');

async function refreshStatus() {
  const session = await chrome.storage.session.get([
    'providerLogin', 'providerPassword', 'providerProfile',
    'providerCredentialsExpiresAt', 'providerCredentialSource',
  ]);
  const automatic = session.providerCredentialSource === 'backend-grant'
    && Number(session.providerCredentialsExpiresAt || 0) > Date.now()
    && session.providerLogin && session.providerPassword;
  if (automatic) {
    status.textContent = `Ponte automática ativa para o perfil ${Number(session.providerProfile)}.`;
    manual.open = false;
    return;
  }
  if (session.providerLogin && session.providerPassword) {
    status.textContent = 'Ponte manual ativa nesta sessão.';
    return;
  }
  status.textContent = 'Entre no PWA e selecione um perfil para ativar a ponte automaticamente.';
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  const providerLogin = login.value.trim();
  const providerPassword = password.value;
  if (!providerLogin || !providerPassword) return;
  await chrome.storage.session.set({
    providerLogin,
    providerPassword,
    providerCredentialSource: 'manual',
  });
  await chrome.storage.session.remove(['providerProfile', 'providerCredentialsExpiresAt']);
  password.value = '';
  status.textContent = 'Ponte manual ativa nesta sessão.';
});

void refreshStatus();
