# Módulo: cash-flow

**Área:** Financeiro · **Estado (README):** active · **Código:** `src/modules/cash-flow/`

## Objetivo
«Fluxo de caixa» do Mapa de rentabilidade, só a partir do banco: entradas contra saídas de todas as contas, resultado e margem, despesas por centro de custo e % das saídas justificada.

## Estado atual
Em produção: Fluxo de caixa (`/dre/fluxo-caixa`), painel «Para tratar», DRE (`GET /reports/dre/resultado`), conferência de vendas e parâmetros mensais (`dre_monthly_parameters`, incl. `loanExpenseCents` — prestação de empréstimo).
- 2026-12-02 (#195, ADR-0048): as vendas do delivery no Mapa vêm da Análise de Vendas; ads e mercadoria oferecida lançam-se à mão («Lançar ads e oferecidas»; migração `20261225100000_dre_delivery_extras`).
- 2026-12-07 (ADR-0049): devoluções e estornos abatem à categoria do gasto no fluxo de caixa.
- 2026-12-07 (#226/#198, `.scratch/aviso-mes-incompleto/`): **aviso de mês incompleto** — a API do Fluxo de caixa e da DRE devolve `coverage`; o frontend mostra o ✓ «Extratos completos» ou o aviso com as contas e dias em falta.
- 2026-12-07 (#227, módulo [loans](loans.md)): a prestação de um empréstimo reparte-se em capital (fora da DRE), juros, comissões e imposto do selo.
- 2026-12-08 (#229–#230 / #207, `.scratch/fluxo-caixa-v2/spec.md`): **Fluxo de caixa V2** — `flows` com atividades (Operacional = operação; Real = operação + investimento + financiamento + por classificar), dia a dia, saldos das contas e passagens prováveis; Stripe conta como «Vendas online (site)».

## Arquitetura
- Código: `src/modules/cash-flow/`; composição: `cash-flow.module.ts`; documentação: `src/modules/cash-flow/README.md`.
- Endpoints (sob `/api`): `GET /reports/dre/fluxo-caixa?year&month`, `GET /reports/dre/resultado?year&month` e `GET /reports/dre/conferencia-vendas?year&month` — permissão `dre.statement`; `GET /reports/dre/fluxo-caixa/para-tratar` — permissão `finance.payables`; `GET /reports/dre/fluxo-caixa/por-classificar` e `POST /reports/dre/fluxo-caixa/passagens` — permissão `finance.banking`.

## Dependências
Porta de [delivery-platforms](delivery-platforms.md) (`GetPlatformMarginReportPort`: a DRE usa os extratos das plataformas quando os há no mês — F3b). Portas de [bank-statements](bank-statements.md) (`DescribeMovementPort`), [payable-entries](payable-entries.md) (`GetPayableSummaryPort`) e [invoices](invoices.md) (`GetInvoiceAlertsPort`), [vendus](vendus.md) (`GetSummaryPort`; o AirMenu deixou de entrar na DRE em 2026-10-27). Lê (só leitura) tabelas de bank-statements, invoices, payable-entries, payable-recurrences e financial-base; escreve só `dre_monthly_parameters`.

## Regras de negócio
Ver «Conceitos de domínio» e «Decisões de design» no README do módulo.

## Problemas conhecidos
Contas sem saldo no extrato (importações XLSX sem saldo) aparecem «sem saldo» no Fluxo de caixa V2. Aviso de mês incompleto depende do período dos extratos importados; extratos antigos com período errado podem dar avisos falsos.

## Próximos trabalhos
- Passagens que atravessam o fim do mês (hoje não são sugeridas).
- Validar a DRE e o fluxo de caixa com dados reais.
