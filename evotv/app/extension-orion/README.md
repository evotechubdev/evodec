# EVOTV Link Bridge para Orion

Edição exclusiva para testar o PWA EVOTV no Orion do iPhone. Ela usa a mesma
autorização temporária por perfil e a mesma resolução de mídia da extensão de
desktop, mas possui o identificador de variante `orion` exigido pelo PWA no iOS.

## Instalação no iPhone

1. Remova a edição comum do EVOTV da lista de extensões do Orion.
2. Apague da pasta Downloads qualquer tentativa anterior e baixe novamente
   `extensao-de-compartilhamento-orion.crx`.
3. Salve o arquivo em **No Meu iPhone**, evitando o iCloud Drive durante o teste.
4. No Orion, abra **Extensões**, toque em **+** e selecione o arquivo CRX.
5. Mantenha **EVOTV Link Bridge para Orion** ativada.
6. Abra o endereço do PWA em uma aba normal do próprio Orion e entre novamente.

Se o Orion disser que a extensão é inválida depois de uma tentativa anterior,
não reutilize o mesmo arquivo: exclua-o e faça um download novo. Como alternativa,
use o pacote `EVOTV-Link-Bridge-Orion-1.12.3-r2.zip`, também salvo localmente no
iPhone.

Não use a edição Chrome/Edge no iPhone. O PWA ignora essa edição no iOS, mesmo
quando sua versão é igual. Em computadores acontece o inverso: apenas a edição
Chrome/Edge é aceita.

O player é aberto em uma nova aba do Orion. Isso evita depender da incorporação
de uma página `chrome-extension://` dentro do PWA, recurso incompatível em parte
das versões do Orion para iOS.

O campo `app_pwa_ext_versao` no Firebase continua correspondendo ao campo
`version` deste `manifest.json` e ao da extensão de desktop.
