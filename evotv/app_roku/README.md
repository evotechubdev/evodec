# EVOTV para Roku

Aplicativo BrightScript/SceneGraph com login Firebase, validação da conta pelo backend, seleção de perfil, PIN, validação do dispositivo e Home. Login e senha podem ser mantidos no Roku; cada perfil também tem uma opção independente para manter o PIN. As validações exibem a tela de carregamento e, em caso de falha, mostram o motivo na tela anterior.

A Home exibe destaques e listas de filmes e séries. O menu lateral abre Canais, Filmes, Séries, Shows, Conteúdo Extra e Adulto 18+ conforme a autorização do perfil. O menu do avatar permite trocar de perfil e sair. Filmes, canais, Shows e episódios de séries e extras solicitam tickets ao backend e abrem o player nativo do Roku.

Ainda é necessário testar a reprodução na TV. Controle parental, gerenciamento de perfis, pagamento, filtros, busca e demais recursos avançados do PWA ainda não foram portados para Roku.

## Build e versão

Execute `python build-release.py` nesta pasta para atualizar o ZIP e o código de versão. O script incrementa `build_version` no `manifest`, calcula `app_roku_cod_versao` em `release-config.json` e cria `EVOTV-Roku-1.0-sideload.zip`.

No Firebase, em `config/versao`, configure `app_roku` e `app_roku_cod_versao` com os valores de `release-config.json` antes de testar a build.

## Instalação na TV

Na página Developer Installer do Roku, selecione `EVOTV-Roku-1.0-sideload.zip` e clique em **Install with zip**. Após instalar, abra EVOTV na tela inicial do Roku.
