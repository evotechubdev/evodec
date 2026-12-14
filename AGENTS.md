# Regras do repositório

## Versão do PWA EVOTV

- A configuração de versão fica em `evotv/app/release-config.js`.
- `version` deve seguir estritamente o padrão `Marte-NN`, com dois dígitos (por exemplo, `Marte-11`).
- `versionCode` deve seguir estritamente o padrão já usado pelo projeto: hash SHA-256 em hexadecimal minúsculo, com exatamente 64 caracteres (`^[0-9a-f]{64}$`). Não usar nomes descritivos, datas, UUIDs ou formatos diferentes.
- Antes de concluir uma alteração nesses campos, validar os dois padrões.
- Sempre informar explicitamente ao usuário os valores finais de `version` e `versionCode`, para atualização no Firebase.
- Não alterar o padrão de versão ou de código de versão sem solicitação explícita do usuário.

## Versão da extensão EVOTV Link Bridge

- A versão da extensão usa apenas o campo `version` de `evotv/app/extension/manifest.json`, no padrão numérico `N.N` (iniciado em `0.1`).
- O valor de `app_pwa_ext_versao` em `config/versao` no Firebase deve ser idêntico a esse campo. Não usar `version_name` nem uma segunda versão da extensão.
- Ao alterar a extensão, atualizar o ZIP de download e informar ao usuário o valor de `app_pwa_ext_versao`.
