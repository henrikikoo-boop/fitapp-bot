# Admin — Relatórios

> Tela 3.10 e 3.10.1–3.10.7. Telas originais `3.x` do plano.

*Parte do [Plano de Ação 2026-08](../../../PLANO_ACAO_BOT_2026-08.md) — índice das telas em [README.md](../README.md).*

---

## 3.10 Relatórios

## 3.10.1 Biblioteca de relatórios

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Relatórios                                              [+ Criar relatório]       │
│ Indicadores de produto, retenção, operação e receita                               │
├────────────────────────────────────────────────────────────────────────────────────┤
│ RELATÓRIOS FAVORITOS                                                               │
│                                                                                    │
│ ┌─────────────────────┐ ┌─────────────────────┐ ┌─────────────────────┐            │
│ │ Retenção por coorte │ │ Receita e MRR       │ │ Aderência dos alunos│            │
│ │ Atualizado há 2h    │ │ Atualizado há 1h    │ │ Atualizado há 34min │            │
│ │ [Abrir]             │ │ [Abrir]             │ │ [Abrir]             │            │
│ └─────────────────────┘ └─────────────────────┘ └─────────────────────┘            │
│                                                                                    │
│ BIBLIOTECA                                                                         │
│                                                                                    │
│ Produto                                                                            │
│ › Ativação e conclusão da anamnese                                                 │
│ › Uso do Coach IA                                                                  │
│ › Aderência a refeições, treinos e check-ins                                       │
│ › Funil de geração dos planos                                                      │
│                                                                                    │
│ Negócio                                                                            │
│ › Receita, MRR e ticket médio                                                      │
│ › Churn voluntário e involuntário                                                  │
│ › Conversão de trial                                                               │
│ › Desempenho de afiliados                                                          │
│                                                                                    │
│ Operação                                                                           │
│ › Disponibilidade e latência                                                       │
│ › Falhas por serviço                                                               │
│ › Volume e custo de IA                                                             │
│ › Entrega de mensagens                                                             │
│                                                                                    │
│ AGENDADOS                                                                          │
│ Resumo executivo semanal     Segunda, 08:00    Diretoria          ● Ativo          │
│ Financeiro mensal            Dia 1, 07:00      Financeiro         ● Ativo          │
│ Saúde dos serviços           Diário, 09:00     Tecnologia        ● Ativo          │
│ Afiliados e comissões        Sexta, 16:00      Marketing         ○ Pausado         │
│                                                                                    │
│ [Gerenciar relatórios agendados]                                                   │
└────────────────────────────────────────────────────────────────────────────────────┘
```

## 3.10.2 Retenção por coorte

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ ← Relatórios     Retenção por coorte                                               │
│                   Atualizado em 08/08/2026 às 14:32                                │
│                                       [Salvar visualização] [Agendar] [Exportar ▾] │
├────────────────────────────────────────────────────────────────────────────────────┤
│ Período de aquisição   [Janeiro a agosto de 2026 ▾]                                │
│ Agrupamento            [Mensal ▾]                                                   │
│ Segmento               [Todos os alunos ▾]                                         │
│ Plano                  [Todos ▾]   Canal [Todos ▾]   Origem [Todas ▾]             │
├────────────────────────────────────────────────────────────────────────────────────┤
│ RESUMO                                                                             │
│                                                                                    │
│ Retenção em 30 dias       82,4%        ↑ 3,2 pp                                    │
│ Retenção em 90 dias       68,1%        ↑ 1,8 pp                                    │
│ Retenção em 180 dias      54,7%        ↓ 0,6 pp                                    │
│ Tempo médio ativo         8,4 meses    ↑ 0,7 mês                                   │
├──────────────┬────────┬────────┬────────┬────────┬────────┬────────┬────────┬────────┤
│ COORTE       │ ALUNOS │ MÊS 0  │ MÊS 1  │ MÊS 2  │ MÊS 3  │ MÊS 4  │ MÊS 5  │ MÊS 6  │
├──────────────┼────────┼────────┼────────┼────────┼────────┼────────┼────────┼────────┤
│ Jan/2026     │ 482    │ 100%   │ 84%    │ 76%    │ 69%    │ 63%    │ 59%    │ 55%    │
│ Fev/2026     │ 524    │ 100%   │ 85%    │ 77%    │ 70%    │ 65%    │ 61%    │ —      │
│ Mar/2026     │ 618    │ 100%   │ 83%    │ 75%    │ 68%    │ 64%    │ —      │ —      │
│ Abr/2026     │ 684    │ 100%   │ 86%    │ 78%    │ 71%    │ —      │ —      │ —      │
│ Mai/2026     │ 742    │ 100%   │ 84%    │ 76%    │ —      │ —      │ —      │ —      │
│ Jun/2026     │ 821    │ 100%   │ 82%    │ —      │ —      │ —      │ —      │ —      │
│ Jul/2026     │ 914    │ 100%   │ —      │ —      │ —      │ —      │ —      │ —      │
├──────────────┴────────┴────────┴────────┴────────┴────────┴────────┴────────┴────────┤
│ Quanto mais escura a célula, maior a retenção.                                     │
│ [Visualizar tabela acessível]                                                      │
├───────────────────────────────────────────┬────────────────────────────────────────┤
│ RETENÇÃO POR PLANO                      │ RETENÇÃO POR ORIGEM                     │
│                                         │                                          │
│ Evolução mensal           73,4% em 90d  │ Orgânico                 71,8% em 90d   │
│ Essencial mensal          62,1% em 90d  │ Afiliados                66,4% em 90d   │
│ Plano anual               91,8% em 90d  │ Cupons                   61,2% em 90d   │
│ Gifts e testers           48,7% em 90d  │ Gifts                    52,8% em 90d   │
└───────────────────────────────────────────┴────────────────────────────────────────┘
```

## 3.10.3 Aderência dos alunos

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ ← Relatórios     Aderência dos alunos                                              │
│                                        [Salvar visualização] [Agendar] [Exportar]  │
├────────────────────────────────────────────────────────────────────────────────────┤
│ Período [Últimos 90 dias ▾]  Plano [Todos ▾]  Canal [Todos ▾]  Status [Ativos ▾] │
├────────────────┬────────────────┬────────────────┬────────────────┬────────────────┤
│ ADERÊNCIA MÉDIA│ REFEIÇÕES      │ TREINOS       │ CHECK-INS      │ ÁGUA           │
│ 78,2%          │ 72,8%          │ 84,6%          │ 81,4%          │ 68,9%          │
│ ↑ 2,4 pp       │ ↑ 1,2 pp       │ ↑ 4,8 pp       │ ↑ 2,1 pp       │ ↓ 0,7 pp       │
├───────────────────────────────────────────┬────────────────────────────────────────┤
│ EVOLUÇÃO SEMANAL                        │ DISTRIBUIÇÃO DOS ALUNOS                 │
│                                         │                                          │
│ 90% ┤                           ●       │ Excelente · 90%+          842 · 19,7%   │
│ 80% ┤            ●────●─────────╯       │ Boa · 75%–89%           1.928 · 45,0%   │
│ 70% ┤ ●────●─────╯                     │ Atenção · 50%–74%       1.102 · 25,7%   │
│ 60% ┤                                   │ Crítica · abaixo de 50%   412 · 9,6%    │
│     └────────────────────────────       │                                          │
│      Mar  Abr  Mai  Jun  Jul  Ago      │ [Ver lista de alunos]                   │
├────────────────────────────────────────────────────────────────────────────────────┤
│ PRINCIPAIS FATORES ASSOCIADOS À ADERÊNCIA                                          │
│                                                                                    │
│ 1. Alunos que usam lembretes têm aderência 12,8 pp maior                           │
│ 2. Registro por foto aumenta a frequência de refeições em 8,4 pp                   │
│ 3. Primeiro treino nas primeiras 48h aumenta retenção em 30 dias                    │
│ 4. Queda de sono registrado antecede redução de aderência em média por 4 dias       │
│                                                                                    │
│ ℹ Relações observacionais; não representam causalidade comprovada.                 │
├────────────────────────────────────────────────────────────────────────────────────┤
│ SEGMENTOS COM ATENÇÃO                                                              │
│                                                                                    │
│ Alunos no primeiro mês sem treino registrado       184 alunos        [Ver]         │
│ Alunos há 7+ dias sem check-in                     126 alunos        [Ver]         │
│ Alunos com três refeições ou mais ignoradas        294 alunos        [Ver]         │
│ Alunos com queda de aderência superior a 20 pp      82 alunos        [Ver]         │
└────────────────────────────────────────────────────────────────────────────────────┘
```

## 3.10.4 Receita, MRR e churn

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ ← Relatórios     Receita, MRR e churn                                              │
│                                      [Comparar período] [Agendar] [Exportar ▾]     │
├────────────────────────────────────────────────────────────────────────────────────┤
│ Período [Janeiro a agosto de 2026 ▾]   Regime [Competência ▾]                     │
│ Plano [Todos ▾]   Origem [Todas ▾]   Cupom [Todos ▾]                             │
├────────────────┬────────────────┬────────────────┬────────────────┬────────────────┤
│ MRR ATUAL      │ RECEITA BRUTA  │ NOVO MRR       │ CHURN DE MRR   │ LTV ESTIMADO   │
│ R$ 318.420     │ R$ 2.184.820   │ R$ 42.842      │ 3,8%           │ R$ 684,20      │
│ ↑ 11,4%        │ ↑ 18,2%        │ ↑ 8,7%         │ ↓ 0,4 pp       │ ↑ R$ 28,40     │
├────────────────────────────────────────────────────────────────────────────────────┤
│ MOVIMENTO DO MRR — AGOSTO                                                          │
│                                                                                    │
│ MRR inicial                                                    R$ 286.140          │
│ + Novas assinaturas                                             R$  42.842          │
│ + Expansões e upgrades                                          R$   8.214          │
│ − Downgrades                                                    R$   4.282          │
│ − Cancelamentos                                                 R$  10.124          │
│ − Inadimplência                                                 R$   4.370          │
│ ─────────────────────────────────────────────────────────────────────────          │
│ MRR atual                                                      R$ 318.420          │
├───────────────────────────────────────────┬────────────────────────────────────────┤
│ EVOLUÇÃO DO MRR                         │ CHURN POR MOTIVO                        │
│                                         │                                          │
│ 320k ┤                             ●    │ Preço                         28%        │
│ 280k ┤                  ●────●─────╯    │ Não utilizou o suficiente    24%        │
│ 240k ┤       ●────●─────╯              │ Objetivo atingido            14%        │
│ 200k ┤ ●─────╯                         │ Problema com pagamento       12%        │
│      └────────────────────────────     │ Outro ou não informado       22%        │
├───────────────────────────────────────────┴────────────────────────────────────────┤
│ RECUPERAÇÃO DE RECEITA                                                             │
│                                                                                    │
│ Cobranças inicialmente recusadas       284                   R$ 18.482              │
│ Recuperadas automaticamente            112 · 39,4%            R$  8.942              │
│ Recuperadas após mensagem               48 · 16,9%            R$  3.842              │
│ Não recuperadas                         124 · 43,7%            R$  5.698              │
└────────────────────────────────────────────────────────────────────────────────────┘
```

## 3.10.5 Uso e custo do Coach IA

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ ← Relatórios     Uso e custo do Coach IA                                           │
│                                        [Modelos ▾] [Agendar] [Exportar relatório]  │
├────────────────────────────────────────────────────────────────────────────────────┤
│ Período [Últimos 30 dias ▾]  Canal [Todos ▾]  Tipo de interação [Todas ▾]        │
├────────────────┬────────────────┬────────────────┬────────────────┬────────────────┤
│ CONVERSAS      │ MENSAGENS      │ USUÁRIOS       │ CUSTO TOTAL    │ CUSTO/ALUNO    │
│ 82.482         │ 284.194        │ 3.842          │ R$ 18.420      │ R$ 4,79        │
│ ↑ 14,2%        │ ↑ 18,8%        │ ↑ 8,4%         │ ↑ 11,6%        │ ↑ R$ 0,12      │
├───────────────────────────────────────────┬────────────────────────────────────────┤
│ VOLUME POR TIPO DE INTERAÇÃO            │ CUSTO POR RECURSO                      │
│                                         │                                          │
│ Dúvidas sobre dieta          31%        │ Coach no chat             R$ 8.482      │
│ Revisão do dia               24%        │ Geração de dieta          R$ 3.842      │
│ Ajustes no plano             18%        │ Avaliação de refeições    R$ 2.984      │
│ Dúvidas sobre treino         14%        │ Avaliação corporal        R$ 1.842      │
│ Motivação e acompanhamento    8%        │ Geração de treino         R$ 1.270      │
│ Outros                        5%        │ Outros                    R$     0      │
├────────────────────────────────────────────────────────────────────────────────────┤
│ QUALIDADE E SEGURANÇA                                                              │
│                                                                                    │
│ Respostas aprovadas pelos validadores              98,4%                           │
│ Respostas bloqueadas pelos guardrails               1,2%                           │
│ Respostas enviadas para fallback                    0,4%                           │
│ Avaliações negativas dos alunos                     2,8%                           │
│ Encaminhamentos para profissional de saúde           184                           │
│                                                                                    │
│ [Abrir central de qualidade] [Ver eventos bloqueados]                              │
├────────────────────────────────────────────────────────────────────────────────────┤
│ DESEMPENHO POR MODELO                                                              │
│                                                                                    │
│ MODELO              REQUISIÇÕES      P95       ERROS      CUSTO        SATISFAÇÃO  │
│ Coach principal     182.482          4,8 s     0,8%       R$ 11.420    94,2%       │
│ Coach rápido         82.184          1,4 s     0,3%       R$  3.842    91,8%       │
│ Vision refeições     14.282          8,2 s     1,1%       R$  2.984    89,6%       │
│ Fallback              5.246          5,8 s     0,6%       R$    174    87,4%       │
└────────────────────────────────────────────────────────────────────────────────────┘
```

## 3.10.6 Criar relatório personalizado

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ ← Relatórios     Criar relatório personalizado                      [Salvar]       │
├──────────────────────────────┬─────────────────────────────────────────────────────┤
│ CONFIGURAÇÃO                 │ PRÉ-VISUALIZAÇÃO                                    │
│                              │                                                     │
│ Nome                         │ Receita por canal — últimos 6 meses                  │
│ [Receita por canal_______]   │                                                     │
│                              │ R$ 120k ┤                            ███            │
│ Fonte de dados               │ R$  90k ┤              ███     ███   ███            │
│ [Transações financeiras ▾]   │ R$  60k ┤    ███       ███     ███   ███            │
│                              │ R$  30k ┤    ███  ███  ███ ███ ███   ███            │
│ Métricas                     │         └────────────────────────────────           │
│ [✓] Receita bruta            │          Mar   Abr   Mai   Jun   Jul   Ago           │
│ [✓] Receita líquida          │                                                     │
│ [ ] Reembolsos               │ LEGENDA                                             │
│ [ ] Ticket médio             │ ■ Telegram  ■ WhatsApp  ■ Web                      │
│                              │                                                     │
│ Dimensão principal           │                                                     │
│ [Canal de aquisição ▾]       │                                                     │
│                              │                                                     │
│ Agrupamento                  │                                                     │
│ [Mensal ▾]                   │                                                     │
│                              │                                                     │
│ Filtros                      │                                                     │
│ Período [Últimos 6 meses ▾]  │                                                     │
│ Plano   [Todos ▾]            │                                                     │
│ Status  [Pagamentos válidos] │                                                     │
│                              │                                                     │
│ Visualização                 │                                                     │
│ [Barras ▾]                   │                                                     │
│                              │                                                     │
│ [+ Adicionar filtro]         │                                                     │
├──────────────────────────────┴─────────────────────────────────────────────────────┤
│ [Cancelar]                    [Salvar como rascunho] [Salvar e abrir relatório]    │
└────────────────────────────────────────────────────────────────────────────────────┘
```

## 3.10.7 Agendar relatório

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Agendar relatório                                                            ×   │
├────────────────────────────────────────────────────────────────────────────────────┤
│ Relatório                                                                          │
│ Retenção por coorte                                                                │
│                                                                                    │
│ Frequência                                                                         │
│ ○ Diariamente                                                                      │
│ ● Semanalmente                                                                     │
│ ○ Mensalmente                                                                      │
│                                                                                    │
│ Enviar toda              [Segunda-feira ▾]                                         │
│ Horário                  [08:00 ▾]                                                  │
│ Fuso                     [America/Sao_Paulo ▾]                                     │
│                                                                                    │
│ Formato                                                                            │
│ [✓] PDF     [✓] XLSX     [ ] CSV                                                   │
│                                                                                    │
│ Destinatários                                                                      │
│ ┌────────────────────────────────────────────────────────────────────────────────┐ │
│ │ diretoria@cadia.com, produto@cadia.com                                        │ │
│ └────────────────────────────────────────────────────────────────────────────────┘ │
│                                                                                    │
│ Assunto                                                                            │
│ [Cadia · Retenção semanal — {{data}}___________________________________________]   │
│                                                                                    │
│ [Cancelar]                                                      [Criar agenda]     │
└────────────────────────────────────────────────────────────────────────────────────┘
```
