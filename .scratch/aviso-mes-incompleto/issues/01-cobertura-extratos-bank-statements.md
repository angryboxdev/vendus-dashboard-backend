# 01 — Cobertura dos extratos por conta (`bank-statements`)

Status: open
Spec: ../spec.md §4.1, §4.2, §5.1
Blocked by: aprovação da spec (Q1, Q2, Q4)

## Tarefa
- `rangeCoverage(periods, from, to)` em `domain/services/account-month-stats.service.ts` (ou ficheiro próprio), com `missingRanges` e `lastCoveredDate`; `monthCoverage` passa a delegar nela sem mudar o resultado.
- Tipos `AccountCoverage` / resultado da porta.
- Porta de entrada `GetStatementCoveragePort` + `GetStatementCoverageUseCase` (extratos por `BankStatementImportRepositoryPort.findAll`; contas por nova porta de saída `CoverageAccountsReadPort`).
- Adapter da porta de saída → porta de entrada do `bank-accounts`; ligação em `src/server.ts`; exposição no `bank-statements.module.ts`.

## Critérios de aceitação
- Testes unitários da spec §6 (domínio e caso de uso com fakes) verdes; testes atuais do calendário inalterados.
- `npm run lint:deps` sem violações.
- README do `bank-statements` atualizado (porta nova, decisão «cobertura pelo período do extrato»).
