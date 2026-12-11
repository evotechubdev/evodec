'use strict';

const status = document.querySelector('#status');
const extensionCompat = globalThis.EvotvExtensionCompat;

async function refreshStatus() {
  if (!extensionCompat?.storage?.kind) throw new Error('WEBEXTENSION_STORAGE_UNAVAILABLE');
  const health = await extensionCompat.sendMessage({ type: 'evotv-extension-health' });
  if (health?.ok !== true) throw new Error(String(health?.error || 'ORION_BACKGROUND_UNAVAILABLE'));
  const session = await extensionCompat.storage.get([
    'providerLogin', 'providerPassword', 'providerProfile',
    'providerCredentialsExpiresAt', 'providerCredentialSource',
  ]);
  const automatic = session.providerCredentialSource === 'backend-grant'
    && Number(session.providerCredentialsExpiresAt || 0) > Date.now()
    && session.providerLogin && session.providerPassword;
  if (automatic) {
    status.textContent = `Ponte Orion 1.12.4 ativa para o perfil ${Number(session.providerProfile)}.`;
    return;
  }
  if (session.providerCredentialSource === 'backend-grant'
    && Number(session.providerCredentialsExpiresAt || 0) <= Date.now()) {
    status.textContent = 'A autorização expirou. Entre novamente no perfil pelo PWA.';
    return;
  }
  status.textContent = 'Ponte Orion 1.12.4 pronta. Entre no PWA e selecione um perfil para autorizá-la.';
}

void refreshStatus().catch(() => {
  status.textContent = 'O background da extensão não respondeu. Desative e ative a extensão, feche o Orion e abra novamente.';
});
