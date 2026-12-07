# 02 — Cobertura no Fluxo de caixa e na DRE (`cash-flow`)

Status: resolved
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

## Comments
2026-12-07 — Feita (commit no ramo `financeiro-aviso-mes-incompleto`).
- Tipos `StatementCoverage` / `CoverageSummary` (`domain/entities/statement-coverage.ts`); regra em `domain/services/statement-coverage.service.ts` (`expectedCoverageWindow` — mês corrente até ontem; `summarizeCoverage` — `none`/`info`/`warning`).
- Porta de saída `StatementCoverageReadPort` + `BankStatementsCoverageAdapter` → `GetStatementCoveragePort`; `CashFlowModuleDeps.getStatementCoverage` (opcional); ligação em `src/server.ts`.
- `CashFlowReport.coverage { current, previous }` e `DreReport.coverage` (só o mês — Q6); sem a porta → `null`. Campos acrescentados, nada removido; sem rota nova nem migração.
- Testes: `cash-flow` 15 suítes / 102 testes OK (11 novos); `npm run test:unit` com o env fictício da CI → 507 suítes / 4097 testes OK; `typecheck` e `lint:deps` sem erros.
- Contrato com o frontend: compatível para trás; os tipos do frontend são atualizados na fase 3.
