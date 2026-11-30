# EVOTV Link Bridge

Extensão Manifest V3 que obtém o URL temporário `/vauth/...` e entrega a mídia ao
player incorporado usando a mesma conexão do navegador.

## Teste local

1. Abra `chrome://extensions`.
2. Ative o **Modo do desenvolvedor**.
3. Escolha **Carregar sem compactação** e selecione esta pasta `extension`.
4. Abra o ícone **EVOTV Link Bridge**, informe o login e a senha IPTV e clique em **Ativar nesta sessão**.
5. Abra `https://evotechub.com.br/evotv/app/`, entre no PWA e reproduza um filme.

O `teste.html` continua disponível para diagnóstico manual. No PWA publicado,
a ponte é detectada automaticamente: ela obtém o `/vauth/`, transmite a mídia por
uma rota interna segura da extensão e incorpora o EVOTV Player no modal do filme.
Assim, o PWA HTTPS não recebe nem tenta abrir diretamente o endereço HTTP.
O ID e o formato do filme são obtidos de cada item do catálogo; quando o provedor
não aceita o formato informado, a ponte tenta novamente com `.mp4`.
O endereço devolvido pelo próprio provedor no cabeçalho `Location` é executado
diretamente pela rota interna do player, sem aplicar regras ao host ou ao caminho.
Para canais, a ponte solicita `/live/login/senha/id.ts`. Se o provedor responder
com o fluxo diretamente, usa esse endereço; se devolver outro endereço, usa o
endereço capturado. O player incorporado processa MPEG-TS com a cópia local do
`mpegts.js` já utilizada pelo PWA.
Episódios IPTV usam `/series/login/senha/id.ext`, com o ID e o formato de cada
episódio fornecidos pelo catálogo.
Os shows originados de canais usam `/live/login/senha/id.ts`, mas são tratados
como gravações pelo player MPEG-TS incorporado.

As credenciais e o URL temporário ficam em `chrome.storage.session`, somente na
sessão do Chrome. A página recebe apenas o endereço interno do player e nunca o
URL inicial com login e senha nem o `/vauth/`.
