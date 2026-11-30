# EVOTV Link Bridge

Extensão Manifest V3 usada somente para obter o URL temporário `/vauth/...` pela conexão do navegador.

## Teste local

1. Abra `chrome://extensions`.
2. Ative o **Modo do desenvolvedor**.
3. Escolha **Carregar sem compactação** e selecione esta pasta `extension`.
4. Abra o ícone **EVOTV Link Bridge**, informe o login e a senha IPTV e clique em **Ativar nesta sessão**.
5. Em `teste.html`, informe o ID do filme e clique em **Obter URL pela ponte da extensão**.

As credenciais são mantidas em `chrome.storage.session`, somente na memória da sessão do Chrome. A página recebe apenas o URL temporário validado, nunca o URL inicial com login e senha.
