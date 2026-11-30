'use strict';

const form = document.querySelector('#form');
const login = document.querySelector('#login');
const password = document.querySelector('#password');
const status = document.querySelector('#status');

form.addEventListener('submit', async event => {
  event.preventDefault();
  const providerLogin = login.value.trim();
  const providerPassword = password.value;
  if (!providerLogin || !providerPassword) return;
  await chrome.storage.session.set({ providerLogin, providerPassword });
  password.value = '';
  status.textContent = 'Ponte ativa. O PWA já pode solicitar URLs autenticados nesta sessão.';
});
