# Módulo: loans

**Área:** Financeiro · **Estado (README):** active · **Código:** `src/modules/loans/`

## Objetivo
«Empréstimos»: a gerência regista os empréstimos bancários a partir do contrato. A aplicação calcula o plano de prestações e reparte cada débito da prestação no banco em capital (fora da DRE), juros, comissões e imposto do selo (custo financeiro).

## Estado atual
Em produção desde 2026-12-07: backend #227–#228, frontend #199–#200. A migração `20261231160000_loans` foi aplicada.
- F1–F4 feitas: motor do plano, API, repartição no fluxo de caixa e na DRE, e a página dentro das Recorrências (sem área própria no menu).
- Empréstimo piloto: CGD da Angry Box (65 000 €, carência de 6 meses), registado e reproduzido ao cêntimo.
- Spec, intenção e issues: `.scratch/emprestimos/`. As issues 01–04 estão resolvidas; a 05 (leitura do contrato) e a 06 (piloto CGD) estão abertas.

## Arquitetura
- Código: `src/modules/loans/`. Composição: `loans.module.ts`. Documentação: `src/modules/loans/README.md`.
- Endpoints (sob `/api`), todos com a permissão `finance.banking`: `GET /loans`, `GET /loans/:id`, `POST /loans/preview`, `POST /loans` e `PATCH /loans/:id`.
- Tabelas: `loans` e `loan_rate_changes`. O plano não se grava: calcula-se na leitura.

## Dependências
- [bank-statements](bank-statements.md): débitos da conta e crédito do desembolso; movimento recorrente na conta.
- [payable-recurrences](payable-recurrences.md): recorrência «Prestação» e previsto por mês.
- [financial-base](financial-base.md): categorias de capital (FDR.04) e de «Juros e encargos de financiamento».
- O [cash-flow](cash-flow.md) usa o `LoanSplitsPort` para repartir as prestações.

## Regras de negócio
O extrato manda (ADR-0047): os juros de um mês são o débito real menos o capital e os encargos do plano. Para as restantes regras, ver «Design decisions» no README do módulo.

## Problemas conhecidos
- Os feriados não entram no vencimento; a ligação ao débito tolera até 5 dias.
- As fórmulas foram validadas só com a CGD.

## Próximos trabalhos
- F5: ler as Condições Particulares do contrato e propor os campos, que o utilizador confirma.
- Validar com empréstimos de outros bancos.
