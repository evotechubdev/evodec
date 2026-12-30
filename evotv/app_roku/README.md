# EVOTV para Roku

Aplicativo Roku em BrightScript/SceneGraph que segue o fluxo dos clientes Android e PWA: autentica??o Firebase, valida??o da conta no backend, sele??o de perfil com PIN, registro e valida??o do dispositivo, valida??o da vers?o do cliente e renova??o da autentica??o Firebase. Ap?s abrir o perfil, o aplicativo inicia no menu Home e mant?m a sess?o ativa com heartbeat. A reprodu??o usa o player nativo do Roku e os tickets do backend.

## Release Firebase

Cadastre estes campos em `config/versao` e publique o backend que reconhece a plataforma Roku:

- `app_roku`: `1.0`
- `app_roku_cod_versao`: valor de 64 caracteres em `release-config.json`

## Sideload

1. Ative Developer Mode no Roku com o controle.
2. Abra o endere?o IP do dispositivo, entre como `rokudev` e selecione o ZIP.
3. Escolha **Install with zip**.

O menu do Roku chama cada app instalado de canal; ao abrir, este app deve permanecer na interface EVOTV, come?ando pela tela de login.
