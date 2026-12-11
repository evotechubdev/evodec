# EVOTV para iOS via AltStore

Este projeto cria um IPA nativo para iPhone/iPad. A tela é o PWA oficial do EVOTV,
mas a ponte de reprodução é executada dentro do app. Uma extensão de navegador
não é necessária no iPhone.

## O que o app faz

- carrega `https://evotechub.com.br/evotv/app/` em um `WKWebView`;
- gera uma chave RSA local e envia somente a chave pública ao backend;
- descriptografa no aparelho o grant temporário emitido ao selecionar o perfil;
- guarda as credenciais temporárias no Keychain;
- resolve a mídia usando o User-Agent real do WebView;
- abre a URL autorizada no player nativo do iOS.

O app não mascara o aparelho nem falsifica outro navegador. Ele usa a conexão e a
identificação reais do iPhone. A aceitação final continua dependendo das regras do
provedor IPTV.

## Gerar o IPA

O Windows não possui o SDK do iOS. O workflow
`.github/workflows/ios-altstore.yml` usa um runner macOS do GitHub para compilar um
IPA sem assinatura:

1. envie estes arquivos para a branch `main` do GitHub;
2. abra **Actions > Build EVOTV iOS IPA for AltStore**;
3. execute **Run workflow** ou aguarde o build disparado pelo push;
4. baixe o artefato `EVOTV-iOS-AltStore`;
5. extraia o ZIP do artefato para obter `EVOTV-iOS-AltStore.ipa`.

O AltStore assina o IPA com a conta Apple usada no AltServer durante a instalação.
Nenhum certificado ou senha Apple é armazenado neste repositório ou no workflow.

## Instalar e renovar

1. mantenha o AltServer aberto no computador;
2. no iPhone, ative o **Modo de Desenvolvedor** se o iOS solicitar;
3. transfira o IPA para o app **Arquivos**;
4. no AltStore, abra **My Apps**, toque em **+** e selecione o IPA;
5. antes de completar sete dias, conecte o iPhone e o AltServer à mesma rede e
   use **Refresh All** no AltStore.

Se a renovação automática não ocorrer, conecte o iPhone por USB e atualize o app
manualmente no AltStore antes do vencimento.

## Segurança

O handler nativo aceita mensagens apenas da página HTTPS oficial do EVOTV. A URL
resolvida e as credenciais do provedor não são devolvidas ao JavaScript do PWA. O
grant vence em até 24 horas e os dados locais ficam no Keychain deste aparelho.
