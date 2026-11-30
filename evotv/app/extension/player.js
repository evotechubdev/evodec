'use strict';

const video = document.querySelector('#player');
const status = document.querySelector('#status');
const mediaLabel = document.querySelector('#media-label');
const closeButton = document.querySelector('#close');

if (window.top !== window) document.body.classList.add('embedded');

function fail(message) {
  status.textContent = message;
  video.pause();
  video.removeAttribute('src');
}

async function start() {
  const token = location.hash.slice(1);
  if (!/^[a-f0-9]{32}$/.test(token)) {
    fail('Sessão de reprodução inválida. Volte ao PWA e abra o filme novamente.');
    return;
  }
  const response = await chrome.runtime.sendMessage({ type: 'evotv-player-target', token });
  if (!response?.ok) {
    fail('O endereço temporário expirou. Volte ao PWA e abra o filme novamente.');
    return;
  }
  const mediaExtension = String(response.mediaExtension || 'mp4').toLowerCase();
  if (!/^[a-z0-9]{2,8}$/.test(mediaExtension)) {
    fail('O formato retornado para este filme é inválido.');
    return;
  }
  mediaLabel.textContent = `Filme ${response.mediaId}`;
  video.src = chrome.runtime.getURL(`media/${token}/${response.mediaId}.${mediaExtension}`);
  video.load();
  try {
    await video.play();
    status.textContent = '';
  } catch {
    status.textContent = 'Filme carregado. Clique em reproduzir para iniciar.';
  }
}

video.addEventListener('playing', () => { status.textContent = ''; });
video.addEventListener('waiting', () => { status.textContent = 'Carregando mídia...'; });
video.addEventListener('error', () => {
  const code = Number(video.error?.code || 0);
  fail(`Não foi possível reproduzir a mídia pela conexão do Chrome${code ? ` (erro ${code})` : ''}.`);
});
closeButton.addEventListener('click', () => window.close());

void start().catch(() => fail('Não foi possível iniciar o player da extensão.'));
