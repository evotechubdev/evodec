# EVOTV Link Bridge

Pasta oficial da extensao EVOTV Link Bridge. A versao usa o padrao `N.N` (por exemplo, `0.1`), definido no campo `version` do `manifest.json`.

## Instalacao no Chrome ou Edge

1. Extraia o arquivo ZIP baixado do site EVOTV.
2. No Chrome, abra `chrome://extensions`. No Edge, abra `edge://extensions`.
3. Ative o **Modo do desenvolvedor**.
4. Clique em **Carregar sem compactacao** e selecione a pasta extraida que contem o `manifest.json`.
5. Abra o PWA EVOTV e entre em um perfil para ativar a ponte.

## Se a pasta da extensao for movida

Uma extensao carregada sem compactacao continua vinculada ao caminho local escolhido
no passo 4. Se a pasta for movida de unidade (por exemplo, de `C:` para `E:`), o
Chrome pode exibir "Pode ter sido movido, editado ou eliminado" porque nao encontra
mais `player.html`; essa mensagem nao se refere ao arquivo de video do servidor.

Remova a entrada antiga em `chrome://extensions` (ou `edge://extensions`), carregue
novamente a pasta `evotv/app/extension` no caminho atual e reabra todas as janelas do
PWA. As midias continuam sendo resolvidas no servidor; somente os arquivos do player
da propria extensao ficam na pasta local instalada.

O campo `app_pwa_ext_versao` no documento `config/versao` do Firebase deve ser igual ao campo `version` do `manifest.json`. Esta e a unica versao da extensao exibida no PWA e no site.
