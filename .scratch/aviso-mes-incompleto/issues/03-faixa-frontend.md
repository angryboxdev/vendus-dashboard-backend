# 03 — Faixa «Mês incompleto» no frontend

Status: open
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
