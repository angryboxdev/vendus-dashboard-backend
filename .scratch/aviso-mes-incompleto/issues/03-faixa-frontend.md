# 03 — Faixa «Mês incompleto» no frontend

Status: resolved
Spec: ../spec.md §4.4, §5.3
Blocked by: 02

## Tarefa
- Tipos do contrato no módulo `cash-flow` do frontend (adapter HTTP + domínio).
- Componente `IncompleteMonthBanner` (contas em falta, intervalos em DD/MM, botão «Importar extrato» → Bancos → conta → mês).
- Usar em `CashFlowView`, `DreView` e `ControleGeralView`; nota «Comparação com mês incompleto» no Fluxo de caixa.

## Critérios de aceitação
- `npx tsc -p tsconfig.app.json --noEmit` sem erros.
- Faixa só aparece com `complete = false`; `info` (neutra) no mês corrente, `warning` (âmbar) em mês fechado.
- Revisto no browser pelo utilizador antes do PR.

## Comments
2026-12-07 — Feita (frontend, ramo `financeiro-aviso-mes-incompleto`, commit `f6a35e0`).
- `StatementCoverageNotice` (+ regras puras `statement-coverage-view.ts`) no Fluxo de caixa, na DRE e no Controle geral; ✓ discreto quando completo (Q5); nota no Fluxo de caixa quando a comparação usa um mês incompleto.
- Backend: `bankId` acrescentado à cobertura (commit `53e44325`) para o atalho abrir a conta → mês nos Bancos.
- Testes: `vitest` 225 ficheiros / 1322 testes OK; `tsc -p tsconfig.app.json` e `eslint` sem erros. Capturas de ecrã com dados fictícios enviadas ao utilizador.
