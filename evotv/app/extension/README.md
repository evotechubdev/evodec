# EVOTV Link Bridge

Extensão Manifest V3 usada somente para obter o URL temporário `/vauth/...` pela conexão do navegador.

## Teste local

1. Abra `chrome://extensions`.
2. Ative o **Modo do desenvolvedor**.
3. Escolha **Carregar sem compactação** e selecione esta pasta `extension`.
4. Abra o ícone **EVOTV Link Bridge**, informe o login e a senha IPTV e clique em **Ativar nesta sessão**.
5. Abra `https://evotechub.com.br/evotv/app/`, entre no PWA e reproduza um filme.

O `teste.html` continua disponível para diagnóstico manual. No PWA publicado,
a ponte é detectada automaticamente: ela obtém o `/vauth/` e abre o EVOTV
Player em uma janela do Chrome, preservando a mesma conexão que gerou o token.

As credenciais são mantidas em `chrome.storage.session`, somente na memória da sessão do Chrome. A página recebe apenas o URL temporário validado, nunca o URL inicial com login e senha.
