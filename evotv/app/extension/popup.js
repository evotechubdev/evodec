'use strict';

const status = document.querySelector('#status');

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
    return;
  }
  if (session.providerCredentialSource === 'backend-grant'
    && Number(session.providerCredentialsExpiresAt || 0) <= Date.now()) {
    status.textContent = 'A autorização expirou. Entre novamente no perfil pelo PWA.';
    return;
  }
  status.textContent = 'Entre no PWA e selecione um perfil para ativar a ponte automaticamente.';
}

void refreshStatus();
