# EVOTV Link Bridge 1.12.1

Pasta limpa para compartilhar e instalar a extensão no Chrome ou Edge. O arquivo
`manifest.json` fica na raiz e a pasta inclui os arquivos necessários para rodar.

## Instalação

1. Extraia a pasta compartilhada, se ela estiver em um ZIP.
2. Abra `chrome://extensions` no Chrome ou `edge://extensions` no Edge.
3. Ative o **Modo do desenvolvedor**.
4. Clique em **Carregar sem compactação** e selecione esta pasta, que contém o `manifest.json`.
5. Abra o PWA EVOTV e selecione um perfil para ativar a ponte.

O Firebase precisa exigir a versão `1.12.1` no campo `app_pwa_ext_versao` do
documento `config/versao`.
