# EVOTV Link Bridge para Orion

Edição exclusiva para testar o PWA EVOTV no Orion do iPhone. Ela usa a mesma
autorização temporária por perfil e a mesma resolução de mídia da extensão de
desktop, mas possui o identificador de variante `orion` exigido pelo PWA no iOS.

## Instalação no iPhone

1. Baixe `extensao-de-compartilhamento-orion.zip` pelo Orion.
2. No Orion, abra **Configurações > Extensões > Instalar a partir do arquivo**.
3. Selecione o ZIP e mantenha **EVOTV Link Bridge para Orion** ativada.
4. Abra o endereço do PWA em uma aba normal do próprio Orion e entre novamente.

Não use a edição Chrome/Edge no iPhone. O PWA ignora essa edição no iOS, mesmo
quando sua versão é igual. Em computadores acontece o inverso: apenas a edição
Chrome/Edge é aceita.

O player é aberto em uma nova aba do Orion. Isso evita depender da incorporação
de uma página `chrome-extension://` dentro do PWA, recurso incompatível em parte
das versões do Orion para iOS.

O campo `app_pwa_ext_versao` no Firebase continua correspondendo ao campo
`version` deste `manifest.json` e ao da extensão de desktop.
