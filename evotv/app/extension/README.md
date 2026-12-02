# EVOTV Link Bridge

Extensão Manifest V3 que obtém o URL temporário `/vauth/...` e entrega a mídia ao
player incorporado usando a mesma conexão do navegador.

Versão atual: `1.12.1`.

Esta versão envia ao PWA o tempo assistido e permite retomar filmes e episódios
pela seção Continue Assistindo.

## Teste local

1. Abra `chrome://extensions`.
2. Ative o **Modo do desenvolvedor**.
3. Escolha **Carregar sem compactação** e selecione esta pasta `extension`.
4. Abra `https://evotechub.com.br/evotv/app/`, entre no PWA e selecione um perfil.
5. Abra o ícone **EVOTV Link Bridge** e confirme a mensagem **Ponte automática ativa**.
6. Reproduza um filme, canal, episódio ou show. A ponte não aceita configuração manual.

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

Ao selecionar o perfil, a extensão cria uma chave RSA temporária. O backend
autenticado cifra os dados de reprodução para essa chave e somente o service
worker da extensão consegue instalá-los. A chave privada, as credenciais e o URL
temporário ficam em `chrome.storage.session`, somente na sessão do Chrome. A
página recebe apenas a concessão cifrada e o endereço interno do player; nunca
recebe o login, a senha, o URL inicial nem o `/vauth/`.
