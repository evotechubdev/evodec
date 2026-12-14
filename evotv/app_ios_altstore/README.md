# EVOTV nativo para iOS via AltStore

Este projeto cria um IPA nativo para iPhone e iPad. O PWA continua sendo a
aplicação principal e a referência de regras, navegação e identidade visual, mas
não é carregado pelo aplicativo iOS.

O aplicativo usa SwiftUI e conversa diretamente com os mesmos serviços do EVOTV.
Não existem `WKWebView`, Service Worker, página web embutida ou extensão de
navegador no IPA.

## Primeira versão testável

- login pelo Firebase com a conta EVOTV;
- carregamento dos perfis e abertura com PIN;
- chave RSA gerada no aparelho e grant de reprodução descriptografado localmente;
- credenciais temporárias protegidas pelo Keychain;
- catálogos paginados de canais, filmes e séries;
- busca por título;
- carregamento de temporadas e episódios;
- resolução da mídia no aparelho e reprodução com AVKit;
- encerramento da sessão do perfil.

A interface nativa segue a base visual escura do PWA. As demais áreas da
aplicação principal poderão ser portadas progressivamente sem mudar a camada de
autorização e reprodução criada aqui.

## Versão e backend

O aplicativo se identifica de forma transparente como plataforma `ios`, versão
`1.0.0`. O backend deve aceitar essa plataforma e associá-la aos campos de versão
do aplicativo iOS no documento de configuração. O app não se apresenta como PWA,
Android, Safari ou extensão.

Valores desta versão:

```text
app_ios = 1.0.0
app_ios_cod_versao = b39932e3cdd91fd4d038984a1a573d97b9ed10fa0c4c4acdbd2f1608772f8bd8
```

## Gerar o IPA

O Windows não possui o SDK do iOS. O workflow
`.github/workflows/ios-altstore.yml` usa um runner macOS do GitHub para compilar
um IPA sem assinatura:

1. envie estes arquivos para a branch `main` do GitHub;
2. abra **Actions > Build EVOTV iOS IPA for AltStore**;
3. execute **Run workflow** ou aguarde o build disparado pelo push;
4. baixe o artefato `EVOTV-iOS-AltStore`;
5. extraia o ZIP para obter `EVOTV-iOS-AltStore.ipa`.

O AltStore assina o IPA com a conta Apple usada no AltServer. Nenhum certificado
ou senha Apple é armazenado no repositório ou no workflow.

## Instalar e renovar

1. mantenha o AltServer aberto no computador;
2. no iPhone, ative o **Modo de Desenvolvedor** se o iOS solicitar;
3. transfira o IPA para o app **Arquivos**;
4. no AltStore, abra **My Apps**, toque em **+** e selecione o IPA;
5. antes de completar sete dias, conecte o iPhone e o AltServer à mesma rede e
   use **Refresh All** no AltStore.

## Segurança

A chave privada de reprodução e as credenciais temporárias nunca são enviadas à
interface. O backend recebe somente a chave pública. O grant vence em até 24
horas e os dados locais ficam no Keychain deste aparelho.
