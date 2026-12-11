# EVOTV Link Bridge para Orion 1.12.4

Edição exclusiva para o Orion no iPhone/iPad. O fluxo de autorização por perfil
e de resolução da mídia é o mesmo da extensão de desktop, mas esta edição usa o
modelo WebExtension mais compatível com o Orion:

- Manifest V2;
- background persistente;
- namespace `browser` com fallback para `chrome`;
- chamadas compatíveis com Promise e callback;
- `storage.session` com fallback para `storage.local` quando necessário.

## Instalação limpa no iPhone

1. Remova todas as edições anteriores do EVOTV da lista de extensões do Orion.
2. Apague os pacotes EVOTV antigos da pasta Downloads.
3. Baixe `extensao-de-compartilhamento-orion.xpi` e salve em **No Meu iPhone**.
4. No Orion, abra **Extensões**, toque em **+** e selecione o XPI.
5. Feche completamente o Orion pelo seletor de aplicativos e abra-o novamente.
6. Abra o PWA em uma aba normal do Orion, nunca pelo ícone independente da Tela
   de Início durante este teste.
7. Toque no ícone da extensão. Antes de entrar no perfil, o popup deve mostrar
   **Ponte Orion 1.12.4 pronta**.
8. Entre no PWA e selecione o perfil. Depois disso, o popup deve mostrar
   **Ponte Orion 1.12.4 ativa para o perfil N**.

Se o popup informar que o background não respondeu, desative e ative a extensão
e reinicie completamente o Orion. Isso identifica uma falha do processo de fundo
do navegador, antes de qualquer comunicação com o PWA ou com o servidor de mídia.

Enquanto o PWA estiver no modo de teste `Marte-09`, a versão 1.12.4 pode ser
testada sem alterar `app_pwa_ext_versao` no Firebase.
