# Spec — Aviso de mês incompleto (Fluxo de caixa, DRE e Controle geral)

Status: rascunho — por aprovar pelo utilizador
Data: 2026-12-07
Módulos: `bank-statements` (dono da cobertura), `cash-flow` (expõe), `bank-accounts` (lista de contas); frontend `cash-flow`.

## 1. Problema
O Fluxo de caixa, a DRE e o Controle geral partem dos movimentos bancários de **todas** as contas. Se faltar importar o extrato de uma conta (ou parte do mês), os números saem errados **sem aviso** — entradas/saídas a menos, resultado e margem enganadores, % justificada inflacionada. Está registado como problema conhecido em `docs/modulos/cash-flow.md` («Mês incompleto se faltar importar o extrato de alguma conta (sem aviso)»).

## 2. Objetivo
Quem abre um destes ecrãs sabe, sem ter de ir aos Bancos, se o mês está completo e, se não estiver, **que conta e que dias faltam**, com um atalho para importar.

**Fora de âmbito:** bloquear o relatório; avisar por notificação/email; validar se o extrato importado está certo (saldos — já é feito na importação); faturas e Vendus em falta (outras fontes da DRE).

## 3. O que já existe (factos do código)
- `monthCoverage(periods, year, month)` — `src/modules/bank-statements/domain/services/account-month-stats.service.ts`: dias do mês cobertos pelos períodos (`periodStart`/`periodEnd`) dos extratos; devolve `covered`, `partial`, `coveredDays`, `daysInMonth`. Usado pelo calendário da conta (`GetAccountCalendarUseCase` → `partialPeriod`).
- `computeMonthFigures` considera o mês «importado» também quando há movimentos, mesmo sem extrato que o cubra.
- `BankAccount` tem `isActive` e `type` (`account` | `credit_card`).
- `cash-flow` lê os movimentos por SQL próprio (`BankMovementReadPort`) e não sabe que contas existem nem que extratos há.
- Janelas: Fluxo de caixa = mês até hoje (mês corrente) ou mês inteiro (fechado), comparado com o período homólogo do mês anterior (`cashFlowPeriod`). DRE = o mês, com pagamentos lidos numa janela de vários meses (`drePaymentsWindow`).

## 4. Comportamento proposto

### 4.1 Regra de cobertura (domínio puro, `bank-statements`)
Para uma janela `[from, to]` e cada conta considerada:
- **Completa** — todos os dias da janela cobertos pelo período de algum extrato da conta.
- **Parcial** — alguns dias cobertos; devolve os **intervalos em falta** (ex.: 16/12–31/12).
- **Sem extrato** — nenhum dia coberto.

Generalizar `monthCoverage` numa função `rangeCoverage(periods, from, to)` que devolve também `missingRanges: {from, to}[]`; `monthCoverage` passa a usá-la (sem mudar o seu resultado — testes atuais continuam verdes).

**Cobertura pelo período do extrato, não pelos movimentos:** um dia sem movimentos dentro do período do extrato está coberto; um movimento fora de qualquer período (importação antiga sem período fiável) — ver pergunta Q4.

### 4.2 Contas consideradas
Proposta (ver Q1/Q2): contas **ativas** da organização, de todos os tipos (conta e cartão de crédito); contas inativas só se tiverem extrato que toque a janela.

### 4.3 Mês corrente
Os extratos chegam com atraso. Proposta (Q3): no mês corrente, a janela esperada termina **ontem**, e o aviso é **informativo** («Extratos até 05/12; faltam 06/12–07/12 em Conta X»); num mês fechado é **aviso** (âmbar).

### 4.4 Onde aparece (frontend)
- **Fluxo de caixa** (`CashFlowView`), **DRE** (`DreView`) e **Controle geral** (`ControleGeralView`): faixa no topo, só quando incompleto:
  «Mês incompleto — falta o extrato de: **Millennium ···1234** (16/12–31/12), **CGD** (todo o mês). Os valores podem estar abaixo do real.» + botão «Importar extrato» por conta (vai para Bancos → conta → mês).
- Fluxo de caixa: se o **período de comparação** (mês anterior) estiver incompleto, nota curta junto à comparação («Comparação com mês incompleto»).
- Mês completo: nada (ou um ✓ discreto «Extratos completos» — Q5).

## 5. Desenho técnico (hexagonal)

### 5.1 `bank-statements`
- Domínio: `rangeCoverage` (serviço puro) + tipo `AccountCoverage { accountId, label, type, status: "complete" | "partial" | "missing", coveredDays, totalDays, missingRanges, lastCoveredDate | null }`.
- Porta de entrada nova: `GetStatementCoveragePort.execute({ organizationId, from, to }) → { complete: boolean; accounts: AccountCoverage[] }`.
- Caso de uso `GetStatementCoverageUseCase`: lê os extratos (`BankStatementImportRepositoryPort.findAll`, já existe) e a lista de contas por uma porta de saída nova (`CoverageAccountsReadPort`) cujo adapter chama a porta de entrada do `bank-accounts` (ligação em `src/server.ts`, regra 3 do CLAUDE.md).
- Sem rota HTTP nova (uso interno). Se mais tarde a página Bancos quiser o mesmo resumo, expõe-se então.

### 5.2 `cash-flow`
- Porta de saída nova `StatementCoverageReadPort`; adapter `bank-statements-coverage.adapter.ts` → `GetStatementCoveragePort`.
- `GetCashFlowUseCase`: pede a cobertura de `period` e de `period.previous` em paralelo com o resto; `CashFlowReport` ganha `coverage: { current: CoverageSummary; previous: CoverageSummary }`.
- `GetDreUseCase`: cobertura do mês da DRE; `DreReport` ganha `coverage: CoverageSummary`. (A janela alargada de pagamentos fica fora — Q6.)
- `CoverageSummary = { complete, severity: "none" | "info" | "warning", expectedTo, accounts: AccountCoverage[] }` — a severidade (regra do mês corrente) é decidida no domínio do `cash-flow`.
- Campos **acrescentados** às respostas existentes (`GET /reports/dre/fluxo-caixa`, `GET /reports/dre/resultado`) — compatível para trás; sem rota nova → sem alteração à matriz de permissões.

### 5.3 Frontend
- Tipos do contrato atualizados em `src/modules/cash-flow` (adapter HTTP e domínio).
- Componente partilhado `IncompleteMonthBanner` em `adapters/in`, usado nas três vistas.

### 5.4 Base de dados
Sem migração (usa `bank_statement_imports.period_start/period_end` e `bank_accounts.is_active`, que já existem).

## 6. Testes
- `rangeCoverage`: janela toda coberta; buracos no início/meio/fim; extratos sobrepostos; extrato que começa antes/acaba depois da janela; janela de um dia; ano bissexto.
- `monthCoverage`: testes atuais inalterados.
- `GetStatementCoverageUseCase` com fakes: conta sem extratos; conta inativa com e sem extrato na janela; cartão de crédito com ciclo a meio do mês.
- `cash-flow`: severidade (mês corrente vs. fechado, janela até ontem), cobertura do período anterior, `GetCashFlowUseCase`/`GetDreUseCase` com fake da porta.
- Frontend: typecheck (`npx tsc -p tsconfig.app.json --noEmit`); faixa visível/ausente.

## 7. Perguntas para o utilizador (com proposta)
- **Q1** Cartões de crédito contam para «mês completo»? Proposta: **sim** (as despesas do cartão entram no fluxo de caixa).
- **Q2** Contas inativas: proposta **só se tiverem extrato na janela**. Alternativa: ignorar sempre.
- **Q3** Mês corrente: janela esperada até **ontem**, aviso só informativo? Ou até ao último dia útil?
- **Q4** Movimentos importados sem período de extrato fiável (importações antigas): contam como cobertura desses dias? Proposta: **sim**, o dia com movimentos conta como coberto (alinhado com `computeMonthFigures`).
- **Q5** Mês completo mostra um ✓ discreto, ou nada?
- **Q6** DRE: avisar também se faltar extrato nos meses vizinhos da janela de pagamentos (faturas pagas adiantadas/a prazo)? Proposta: **não** nesta fase.

## 8. Fases (uma de cada vez, com relatório e autorização)
1. `issues/01` — Backend `bank-statements`: `rangeCoverage` + `GetStatementCoveragePort` + caso de uso + ligação ao `bank-accounts`.
2. `issues/02` — Backend `cash-flow`: cobertura no Fluxo de caixa e na DRE (contrato).
3. `issues/03` — Frontend: faixa nas três vistas + atalho para importar.

## 9. Riscos
- Extratos com `periodStart/periodEnd` errados (importações antigas) podem gerar falsos avisos → Q4 e verificação com dados reais antes do deploy.
- Desempenho: uma leitura extra de extratos e contas por relatório (volumes pequenos; sem N+1 — uma consulta por tabela).
