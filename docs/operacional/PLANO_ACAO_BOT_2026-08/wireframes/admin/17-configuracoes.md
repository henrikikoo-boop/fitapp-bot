# Admin — Configurações

> Telas 3.18, 3.18.1 e 3.18.2. Telas originais `3.x` do plano.

*Parte do [Plano de Ação 2026-08](../../../PLANO_ACAO_BOT_2026-08.md) — índice das telas em [README.md](../README.md).*

---

## 3.18 Configurações

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Configurações                                                                       │
├──────────────────┬─────────────────────────────────────────────────────────────────┤
│ Organização      │ ORGANIZAÇÃO                                                     │
│ Usuários e acesso│                                                                 │
│ Planos e preços  │ Nome do produto                                                 │
│ Pagamentos       │ [Cadia____________________________________________________]    │
│ Canais           │                                                                 │
│ Coach IA         │ Plataforma web                                                  │
│ Privacidade      │ [Ascenda__________________________________________________]    │
│ Retenção de dados│                                                                 │
│ Integrações      │ Fuso padrão                                                     │
│ Segurança        │ [America/Sao_Paulo ▾]                                           │
│ Ambientes        │                                                                 │
│                  │ Idioma padrão                                                   │
│                  │ [Português do Brasil ▾]                                         │
│                  │                                                                 │
│                  │ Suporte                                                         │
│                  │ [suporte@cadia.com________________________________________]    │
│                  │                                                                 │
│                  │ [Salvar alterações]                                             │
└──────────────────┴─────────────────────────────────────────────────────────────────┘
```

## 3.18.1 Usuários e permissões

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Configurações › Usuários e acesso                         [+ Convidar usuário]    │
│ [Usuários] [Funções] [Permissões] [Sessões] [Políticas]                           │
├────────────────────────────────────────────────────────────────────────────────────┤
│ 🔍 Buscar usuário                  [Função ▾] [Status ▾] [MFA ▾]                  │
├──────────────────┬────────────────────┬─────────────────────┬──────────┬────────────┤
│ USUÁRIO          │ FUNÇÃO             │ ÚLTIMO ACESSO       │ MFA      │ STATUS     │
├──────────────────┼────────────────────┼─────────────────────┼──────────┼────────────┤
│ Mariana Costa    │ Produto · Admin    │ Hoje, 15:42         │ ✓ Ativo  │ ● Ativo    │
│ Rafael Lima      │ Plataforma         │ Hoje, 15:38         │ ✓ Ativo  │ ● Ativo    │
│ Fernanda Alves   │ Financeiro         │ Hoje, 15:24         │ ✓ Ativo  │ ● Ativo    │
│ Bruno Martins    │ Dados e relatórios │ Hoje, 14:18         │ ✓ Ativo  │ ● Ativo    │
│ Carla Souza      │ Suporte            │ Ontem, 18:42        │ ⚠ Pendente│ 🟠 Convite │
└──────────────────┴────────────────────┴─────────────────────┴──────────┴────────────┘
```

## 3.18.2 Retenção e privacidade

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Configurações › Retenção de dados                              [Salvar alterações]│
├───────────────────────────────────────────┬────────────────────────────────────────┤
│ CATEGORIA                               │ POLÍTICA                                 │
│                                         │                                          │
│ Logs operacionais                      │ [30 dias ▾]                              │
│ Logs de segurança                      │ [12 meses ▾]                             │
│ Eventos financeiros                    │ [5 anos ▾]                               │
│ Conversas com o Coach                  │ [90 dias ▾]                              │
│ Fotos de refeições                     │ [Enquanto a conta estiver ativa ▾]       │
│ Fotos corporais                        │ [Enquanto houver consentimento ▾]         │
│ Dados de anamnese                      │ [Enquanto a conta estiver ativa ▾]       │
│ Backups                                │ [30 dias após exclusão ▾]                 │
├────────────────────────────────────────────────────────────────────────────────────┤
│ REGRAS DE PROTEÇÃO                                                                 │
│ [✓] Mascarar dados pessoais nos logs                                               │
│ [✓] Impedir conteúdo de saúde em logs operacionais                                 │
│ [✓] Exigir justificativa para acesso a dados sensíveis                             │
│ [✓] Registrar toda exportação de dados na auditoria                                │
│ [✓] Aplicar exclusão automática ao fim da retenção                                 │
│                                                                                    │
│ ⚠ Alterações nestas políticas exigem aprovação de Segurança e Privacidade.         │
│                                                                                    │
│ [Solicitar alteração]                                                              │
└────────────────────────────────────────────────────────────────────────────────────┘
```
