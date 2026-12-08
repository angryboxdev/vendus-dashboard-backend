# 01 — Cobertura dos extratos por conta (`bank-statements`)

Status: resolved
Spec: ../spec.md §4.1, §4.2, §5.1
Blocked by: —

## Tarefa
- `rangeCoverage(periods, from, to)` em `domain/services/account-month-stats.service.ts` (ou ficheiro próprio), com `missingRanges` e `lastCoveredDate`; `monthCoverage` passa a delegar nela sem mudar o resultado.
- Tipos `AccountCoverage` / resultado da porta.
- Porta de entrada `GetStatementCoveragePort` + `GetStatementCoverageUseCase` (extratos por `BankStatementImportRepositoryPort.findAll`; contas por nova porta de saída `CoverageAccountsReadPort`).
- Adapter da porta de saída → porta de entrada do `bank-accounts`; ligação em `src/server.ts`; exposição no `bank-statements.module.ts`.

## Critérios de aceitação
- Testes unitários da spec §6 (domínio e caso de uso com fakes) verdes; testes atuais do calendário inalterados.
- `npm run lint:deps` sem violações.
- README do `bank-statements` atualizado (porta nova, decisão «cobertura pelo período do extrato»).

## Comments
2026-12-07 — Feita (commit local no ramo `financeiro-aviso-mes-incompleto`, sem push).
- `rangeCoverage` + `coverageStatus` + `monthBounds` em `domain/services/statement-coverage.service.ts`; `monthCoverage` delega (resultado igual).
- `GetStatementCoveragePort` / `GetStatementCoverageUseCase`; portas de saída `CoverageAccountsReadPort` (adapter → `ListBanksPort` do bank-accounts) e `MovementDaysReadPort` (adapter Supabase, paginado).
- `createBankAccountsModule()` devolve `listBanks`; `createBankStatementsModule(..., listBanks)` devolve `getStatementCoverage`; ligação em `src/server.ts`.
- Sem migração, sem rota (matriz de permissões inalterada).
- Testes: `npx jest --config jest.config.cjs src/modules/bank-statements` → 56 suítes, 472 testes OK; `npm run test:unit` com o env fictício da CI → 505 suítes, 4086 testes OK; `npm run typecheck` e `npm run lint:deps` sem erros.
- Sem teste de integração do adapter Supabase (não há stack local nesta máquina).
