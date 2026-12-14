# Regras do repositório

## Versão do PWA EVOTV

- A configuração de versão fica em `evotv/app/release-config.js`.
- `version` deve seguir estritamente o padrão `Marte-NN`, com dois dígitos (por exemplo, `Marte-11`).
- `versionCode` deve seguir estritamente o padrão já usado pelo projeto: hash SHA-256 em hexadecimal minúsculo, com exatamente 64 caracteres (`^[0-9a-f]{64}$`). Não usar nomes descritivos, datas, UUIDs ou formatos diferentes.
- Antes de concluir uma alteração nesses campos, validar os dois padrões.
- Sempre informar explicitamente ao usuário os valores finais de `version` e `versionCode`, para atualização no Firebase.
- Não alterar o padrão de versão ou de código de versão sem solicitação explícita do usuário.
