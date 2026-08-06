# Branding oficial

## Decisão

A marca dos produtos móveis e da experiência web é **Ascenda**:

- **Ascenda** — aplicativo do aluno.
- **Ascenda Coach** — aplicativo do profissional.
- **Ascenda — Painel do Coach** — painel web profissional.

O backend, os pacotes internos e os identificadores técnicos ainda podem conter
`fitapp` ou `Cadia` durante a migração. Esses nomes não devem aparecer em telas,
metadados públicos, descrições de loja ou materiais de suporte novos.

Os bots e integrações existentes permanecem operacionais durante a transição.
Uma eventual troca do nome visível nos canais deve ser feita separadamente, com
atualização de usernames, templates, links e materiais de suporte; não se deve
alterar comandos ou identificadores externos apenas por substituição textual.

## Identificadores móveis atuais

Os identificadores técnicos definidos na fundação permanecem estáveis até a
configuração real das contas de publicação:

| Produto | Scheme | iOS/Android identifier |
|---|---|---|
| Ascenda | `ascenda` | `com.fitapp.student` |
| Ascenda Coach | `ascenda-coach` | `com.fitapp.coach` |

Esses identificadores não devem ser trocados depois de um primeiro build
distribuído sem uma decisão específica de migração de aplicativo nas lojas.

## Regras de uso

- Usar **Ascenda** em títulos, login, onboarding, convites e telas do aluno.
- Usar **Ascenda Coach** em títulos, login, onboarding e telas do profissional.
- Usar **Ascenda** no painel web, com o subtítulo **Painel do Coach** quando
  necessário para diferenciar o produto.
- Não usar `Fitapp`, `Cadia` ou nomes internos em elementos visíveis novos.
- Manter `fitapp` em nomes de pacotes e paths técnicos somente até existir uma
  migração coordenada de imports, package names, CI e lockfile.
