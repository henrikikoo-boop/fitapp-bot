# Admin — Auditoria

> Telas 3.17 e 3.17.1. Telas originais `3.x` do plano.

*Parte do [Plano de Ação 2026-08](../../../PLANO_ACAO_BOT_2026-08.md) — índice das telas em [README.md](../README.md).*

---

## 3.17 Auditoria

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Auditoria                                                        [Exportar]       │
│ Histórico imutável de ações administrativas                                         │
├────────────────────────────────────────────────────────────────────────────────────┤
│ 🔍 Buscar usuário, ação ou entidade                                                │
│ [Usuário ▾] [Ação ▾] [Área ▾] [Risco ▾] [Período ▾]                            │
├──────────────┬─────────────────┬────────────────────────────┬────────────┬───────────┤
│ DATA E HORA  │ USUÁRIO         │ AÇÃO                       │ ENTIDADE   │ RISCO     │
├──────────────┼─────────────────┼────────────────────────────┼────────────┼───────────┤
│ 15:42:18     │ Mariana Costa   │ Alterou rollout 10% → 25%  │ FLAG-284   │ 🟠 Médio │
│ 15:38:42     │ Rafael Lima     │ Reprocessou job            │ JOB-98412  │ Baixo     │
│ 15:24:08     │ Fernanda Alves  │ Aprovou saque R$ 1.000     │ SAQ-842    │ 🔴 Alto  │
│ 14:58:12     │ Mariana Costa   │ Publicou dieta             │ DIT-29482  │ 🟠 Médio │
│ 14:42:06     │ Sistema         │ Bloqueou resposta do Coach │ EVT-84219  │ Baixo     │
│ 14:18:22     │ Bruno Martins   │ Exportou dados de alunos   │ EXP-1842   │ 🔴 Alto  │
├──────────────┴─────────────────┴────────────────────────────┴────────────┴───────────┤
│ 1–50 de 28.482                                             [‹] 1 2 3 ... 570 [›]   │
└────────────────────────────────────────────────────────────────────────────────────┘
```

## 3.17.1 Detalhe de auditoria

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ ← Auditoria     AUD-2026-84921 · Aprovação de saque              🔴 Alto impacto │
├───────────────────────────────────────────┬────────────────────────────────────────┤
│ RESPONSÁVEL                              │ CONTEXTO                                │
│                                           │                                        │
│ Usuário        Fernanda Alves             │ Ambiente       Produção                │
│ Função         Analista financeiro        │ Origem         Painel administrativo   │
│ E-mail         f•••••••@cadia.com         │ Sessão         ADM-SESSION-284          │
│ Autenticação   MFA confirmado             │ IP             Mascarado               │
│                                           │ Dispositivo     Chrome · macOS          │
├────────────────────────────────────────────────────────────────────────────────────┤
│ AÇÃO                                                                               │
│ Aprovou o saque SAQ-2026-0842 para o afiliado Marina Fit.                          │
│                                                                                    │
│ Valor                         R$ 1.000,00                                           │
│ Método                        PIX                                                   │
│ Status anterior               Em análise                                            │
│ Novo status                   Aprovado                                               │
│ Observação                    “Documentação e titularidade conferidas.”             │
├────────────────────────────────────────────────────────────────────────────────────┤
│ VERIFICAÇÕES                                                                         │
│ ✓ Permissão `affiliate.withdrawal.approve`                                          │
│ ✓ Autenticação multifator válida                                                    │
│ ✓ Titularidade verificada                                                           │
│ ✓ Valor dentro da alçada do usuário                                                 │
│                                                                                    │
│ [Abrir saque] [Ver sessão administrativa] [Reportar ação suspeita]                  │
└────────────────────────────────────────────────────────────────────────────────────┘
```
