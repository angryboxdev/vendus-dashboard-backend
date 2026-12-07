# 02 — Cobertura no Fluxo de caixa e na DRE (`cash-flow`)

Status: open
Spec: ../spec.md §4.3, §5.2
Blocked by: 01

## Tarefa
- Porta de saída `StatementCoverageReadPort` + adapter `bank-statements-coverage.adapter.ts`.
- Serviço de domínio da severidade (mês corrente → janela até ontem, `info`; mês fechado → `warning`).
- `CashFlowReport.coverage { current, previous }` e `DreReport.coverage`; composição em `cash-flow.module.ts` / `src/server.ts`.

## Critérios de aceitação
- Respostas de `GET /reports/dre/fluxo-caixa` e `GET /reports/dre/resultado` com o campo novo; nada removido.
- Testes unitários com fake da porta (severidade, período anterior, mês sem contas).
- README do `cash-flow` e `docs/modulos/cash-flow.md` atualizados (retirar o problema conhecido).
