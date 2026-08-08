# Fase A — Limpeza do modelo "aluno × professor" + remoção do `/convite`
> Escopo: limpeza do modelo aluno×professor + remoção do `/convite` (sem migração destrutiva).


**Escopo:** eliminar o código morto do módulo de convite e toda a
referência a ele no produto (docs e código).

| Tarefa | Arquivos | Critério de aceite |
|---|---|---|
| A1. Eliminar `repos/invites.ts` (verificado: nenhuma importação em qualquer outra parte do app; API/web/mobile não usam convites) | `apps/server/src/repos/invites.ts` | `grep -r "invites" apps/server/src` sem hits fora de migrações/testes de schema |
| A2. Remover o convite dos documentos de produto (`docs/comandos-aluno.md`, `docs/ESCOPO.md`) | docs | `/convite` ausente de toda a doc (exceto este plano) |
| A3. Manter *intactas* as migrações `0003_invites.sql` e colunas `students.invite_*`/`coach_id` — **sem DROP em produção**; marcação `deprecated` no schema de próxima revisão | `db/drizzle/schema.ts` (próxima edição) | Nenhuma regressão em `db schema.test.ts` |
| A4. Revisar fluxos que citam "convite" como queda de peso/medidas (não são convites de coach — são sugestões cruzadas; **não remover**) | `flows/tracking.ts:222-323` | Sem mudança de comportamento |
| A5. Auditar rotas de `apps/web` (`agenda`, `alunos`, `financeiro`, `revisao`, `inbox`): mapear o que ainda serve o Admin da plataforma vs. o que é resíduo do modelo antigo de coach; remover o que não serve mais | `apps/web/app/*` | `apps/web` só expõe rotas de Admin (afiliados, financeiro da plataforma, cupons/gift, relatórios); nenhuma tela de "meus alunos" ou agenda de atendimento por coach |

**Esforço:** S–M (1 dia, com a A5). **Não bloqueia outras fases.**