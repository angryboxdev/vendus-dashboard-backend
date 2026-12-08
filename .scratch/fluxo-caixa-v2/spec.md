# Fluxo de caixa V2 — operacional e real

Status: em produção (backend #229 + #230, frontend #207 — 2026-12-08)
Data: 2026-12-08

## Decisões do utilizador (2026-12-08)

1. Desenho: variante A do protótipo («Painel»): indicadores, «Dia a dia», saldo nos bancos, «De onde veio» / «Para onde foi», e «Do operacional ao real».
2. Botão **Operacional | Real**; abre em **Operacional**; o browser lembra-se da última escolha.
3. **Passagens**: entrada e saída por classificar com o mesmo valor e poucos dias de diferença → sugestão «parece uma passagem»; confirmada, não conta em nenhum dos modos.
4. A nova página **substitui** `/dre/fluxo-caixa` atrás do interruptor do novo desenho (`NewScreenOr`), com «Página anterior» (`?anterior=1`).

## Atividades (cada movimento, ou cada parte dele, numa só)

| Atividade | Entradas | Saídas |
|---|---|---|
| Operação | vendas (TPA, plataformas, depósitos, Stripe…), categoria de operação | categoria de operação (incl. juros/encargos do empréstimo e IVA), sem categoria mas com tipo de despesa do banco (cartão, mercadoria, comissões…) |
| Investimento | categoria `capex` ou `transitory` (cauções/adiantamentos) | idem |
| Financiamento | `emprestimo_financiamento`; categoria `financial` (empréstimos) ou `off_dre` (sócios) | capital do empréstimo (repartição da prestação), sócios |
| Por classificar | transferência recebida sem categoria | transferência enviada sem categoria nem conciliação |
| Passagem | categoria «Passagens» | categoria «Passagens» |
| Entre contas próprias | `transferencia_interna` / categoria `internal_transfer` | idem |

- **Operacional** = só Operação. **Real** = Operação + Investimento + Financiamento + Por classificar. Passagens e entre contas próprias nunca contam.
- Devoluções continuam a abater à saída da sua categoria (como hoje).

## Contrato (aditivo; a página anterior não muda)

`GET /api/reports/dre/fluxo-caixa` ganha `flows`:
- `lines[]` — `{ key, direction: in|out, activity, label, kind, groupId, code, amountCents, previousAmountCents, count }`
- `days[]` — por dia, entradas e saídas de cada atividade.
- `passThrough` — `{ candidateCount, confirmedCents }` (sem descritivos: o relatório geral é `dre.statement`).

`GET /api/reports/dre/fluxo-caixa/por-classificar` (`finance.banking`) — `{ unclassified[{ id, direction, date, amountCents, label }], passThroughCandidates[{ creditId, debitId, amountCents, creditDate, debitDate, creditLabel, debitLabel }] }`.
- `balances[]` — por conta à ordem: banco, conta, saldo no início e no fim do período (pelo `balance_after` do extrato).

`POST /api/reports/dre/fluxo-caixa/passagens?year=&month= { creditId, debitId }` (204; 400 se o par não for uma passagem provável) — garante a categoria «Passagens» (grupo «Fora da DRE», tipo `transitory`, criada se faltar) e justifica os dois movimentos com ela (`recibo_comprovativo`, nota «Passagem»). Permissão: a de classificar movimentos (`finance.banking`).

## Fases

- F1 servidor: classificação por atividade, `flows`, saldos.
- F2 servidor: confirmar passagem.
- F3 ecrã: página nova (variante A) atrás do interruptor, «Página anterior».

## Fora de âmbito

- Previsão de tesouraria (próximos meses).
- Fluxo de caixa como módulo à escolha do produto (fica para quando os módulos forem selecionáveis).
