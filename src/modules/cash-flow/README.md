# Módulo: cash-flow

> Status: active
> Última atualização: 2026-12-08 (Fluxo de caixa V2: atividades — operacional | real —, saldos das contas, por classificar e passagens; spec `.scratch/fluxo-caixa-v2/spec.md`). Antes: 2026-12-07 (aviso de mês incompleto, fase 2: `coverage` no Fluxo de caixa e na DRE — cobertura dos extratos por conta, pelo `bank-statements`; spec `.scratch/aviso-mes-incompleto/spec.md`). Antes: 2026-12-02 (DRE: vendas do delivery pela Análise de Vendas — só o já guardado; ads e mercadoria oferecida lançados à mão no fim do mês, ADR-0048). Antes: 2026-10-28 (DRE: plataformas pelos extratos importados quando os há no mês — `delivery-platforms`, F3b; faturas do mês por pagar nos gastos; faturas do mês por pagar nos gastos; gastos pelo mês da fatura; bloco «Fora da operação»; pagamentos por rubrica em `GET /reports/dre/pagamentos`; comissão do TPA; juros dos empréstimos). Antes: 2026-10-27 (DRE: delivery em bruto sem AirMenu, parâmetros mensais, IVA estimado dos gastos; conferência de vendas Vendus × banco). Antes: 2026-10-26 (fluxo de caixa só a partir do banco; «Para tratar»; DRE F1 pela conciliação bancária)

---

## O que é e para que serve (perspetiva de negócio)

O ecrã «Fluxo de caixa» do Mapa de rentabilidade: num mês, quanto entrou e saiu das contas
bancárias, o resultado, em que é que se gastou (por centro de custo) e quanto das saídas já está
justificado.

**O problema que resolve:**
Os movimentos estão espalhados pelos extratos de cada conta, e a categoria das despesas está nas
faturas conciliadas. Sem este módulo não há uma vista única do mês nem se sabe quanto das saídas
ainda está por explicar.

**O fluxo do ponto de vista do negócio:**

```
Gerente                                   Sistema
──────────────────────                    ──────────────────────
1. Abre Mapa → Fluxo de caixa         →   2. Junta entradas e saídas de todas as contas
                                          3. Categoriza cada saída (movimento → faturas → recorrência)
4. Vê «Transferência enviada» por     ←   5. Mostra as saídas sem categoria pelo tipo do banco
   classificar
6. Concilia-a com a fatura de salários →  7. Na próxima leitura conta em Pessoal · Salários
```

**Conceitos-chave para o negócio:**

- **Entradas** — créditos de todas as contas bancárias da organização (vendas TPA, plataformas, transferências recebidas…).
- **Saídas** — débitos de todas as contas.
- **Resultado** — entradas − saídas. **Margem** — resultado ÷ entradas.
- **Despesas por categoria** — por grupo de centro de custo (ex.: Pessoal), com o detalhe por categoria (Salários, Encargos).
- **Por classificar** — saídas sem categoria, agrupadas pelo tipo genérico do banco (ex.: «Transferência enviada»).
- **% justificada** — valor das saídas conciliadas/justificadas ÷ valor total das saídas.

---

## Propósito técnico

Expõe um relatório só de leitura, `GET /api/reports/dre/fluxo-caixa?year&month`. Não grava nada:
não altera movimentos, faturas nem categorias. A conciliação e a classificação continuam em
`bank-statements`. Não usa o Vendus (as vendas por canal ficam para a DRE).

## Conceitos de domínio

- `BankDebit` / `BankCredit` — saída / entrada do banco com o tipo genérico; a saída tem ainda a categoria própria (se tiver) e as ligações a documentos.
- `ExpenseSources` — faturas (cabeçalho, linhas, repartições), contas a pagar e ocorrências de recorrência com a respetiva categoria.
- `CashFlowReport` — período, séries diárias (atual e anterior), totais, entradas por tipo, categorias e justificação.

**Regras:**

- **Categoria de uma saída**, por prioridade (`categorizeDebit`):
  1. a do próprio movimento (classificação manual ou regra recorrente);
  2. a dos documentos conciliados (`bank_movement_entity_links`), na proporção do valor ligado a cada um. Na fatura: «Por valores» → repartições; «Por artigo» → linhas (sem categoria → cabeçalho); «Única» → cabeçalho. Conta a pagar → a fatura dela, senão o grupo;
  3. o documento do match único (`matched_entity_type`): fatura, conta a pagar ou ocorrência de recorrência (→ fatura da ocorrência, senão a categoria do contrato);
  4. nenhuma → «por classificar», pelo tipo genérico do banco.
- O grupo sai sempre da categoria quando esta é conhecida. Um grupo fora do catálogo conta como sem categoria.
- **Fora do relatório:** transferências internas e empréstimos (entradas e saídas: estado, justificação ou tipo) e as saídas do grupo «Fora da DRE» (`FDR`).
- **Justificada:** estados resolvidos contam inteiros; `conciliado_parcial` conta o valor ligado a documentos.
- **Período:** mês corrente até hoje, comparado com os mesmos dias do mês anterior; mês fechado inteiro, comparado com o mês anterior inteiro. Mês futuro → 400.

- **Para tratar** (estado atual, não depende do mês): contas a pagar em aberto e em atraso (resumo de `payable-entries`) e faturas por rever (`pendingReviewCount` dos alertas de `invoices`).

### DRE (pela conciliação bancária)

Decisões do utilizador (2026-10-26, revistas a 2026-10-27): a DRE parte da conciliação bancária,
tudo **sem IVA**; o objetivo é saber se a empresa dá lucro. Sem AirMenu.

- **Receita — restaurante:** Vendus (canais salão/take-away/Eatz, sem o antigo «apps»), com o IVA exato dos documentos; repartida em «Venda restaurante cartão / dinheiro / outros» na proporção do bruto por classe de pagamento (`restaurantByPayment`).
- **«Controle geral» (2026-10-28):** cada linha da DRE (`expenses.sections`) traz também o `vatCents` (IVA dedutível dessa linha), para o «Controle geral» do frontend mostrar as despesas com IVA. Os parâmetros do mês ganham `loanExpenseCents` (DE — prestações de empréstimos fora da operação que não passam pelo banco; lançada à mão, herda-se para os meses seguintes, não entra na DRE) e a renda variável (`rentThresholdCents` + `rentVariablePct`: ex.: 8% da faturação acima de 19 000 €; herda-se; 0% = sem renda variável) — migração `20261208100000_dre_loan_expense`.
- **Receita — plataformas pelos extratos** (F3b, 2026-10-28): quando o módulo `delivery-platforms` tem extratos da plataforma no mês (já repartidos pelo mês), a DRE usa-os — receita = vendas a preço de tabela sem IVA; custos = promoções, comissões, marketing (com o IVA real) e reembolsos/outras taxas; o recebido no banco continua a aparecer. Cada plataforma diz a origem (`source: "statements" | "bank"`); o marketing lançado à mão só conta nas plataformas sem extratos.
- **Receita — plataformas, em bruto** (`platformGross`, sem extratos no mês): a plataforma liquida no banco já sem a comissão (com IVA por cima) e sem o marketing (com IVA). Com R = recebido, M = marketing sem IVA (lançado à mão), c = comissão, t = IVA da comissão, v = IVA médio das vendas, m = IVA do marketing: G = (R + M·(1+m)) ÷ (1 − k), k = c·(1+t) (comissão sobre a venda com IVA) ou c·(1+t)/(1+v) (sem IVA). Receita = G ÷ (1+v). Por plataforma mostra também a **margem** (venda sem IVA − comissão − marketing). Exemplo: R = 631 € → G = 1000 €, receita 869,57 €, comissão 300 € (+69 € IVA). Uma plataforma só com marketing lançado também aparece.
- **Custos das plataformas:** comissão e marketing sem IVA — linha própria, abatida no resultado; o IVA deles conta como dedutível.
- **Comissão do TPA (2026-10-28):** o banco liquida as vendas em cartão já sem a comissão, por isso ela nunca aparece como saída. Estimada pela taxa do mês (`cardFeePct`, a mesma da conferência de vendas) sobre o vendido em cartão no Vendus (com IVA). **Por omissão 0%** (2026-10-28): em setembro a taxa implícita foi −0,1% — o banco credita o TPA em bruto e cobra a comissão num débito à parte, que já está nos gastos bancários; com 1% contava duas vezes. Só se põe uma taxa se o TPA liquidar com desconto. `cardFees`, abatida no resultado, sem IVA dedutível (serviço financeiro — por validar com a contabilidade). Vem também em `GET /reports/dre/vendas-restaurante` (o Mapa mostra-a com as vendas). No pedido rápido é zero.
- **Juros dos empréstimos (2026-10-28):** um movimento justificado como empréstimo conta na DRE só na parte com categoria de tipo `financial` fora do grupo «Fora da DRE» (os juros, ex.: ADM.03); o capital (FDR.04) e os empréstimos sem categoria vão para «Fora da operação». O fluxo de caixa continua a excluir os empréstimos por inteiro.
- **Parâmetros mensais** (`dre_monthly_parameters`; `GET|PUT /reports/dre/parametros`): IVA médio do delivery (15), comissão (30), IVA da comissão (23), comissão sobre a venda com IVA (sim), IVA do marketing (23), taxa do TPA (1, usada na conferência), IVA teórico dos gastos (23) e marketing por plataforma. Mês sem linha → herda as taxas do último mês com linha (sem o marketing); sem nenhuma → valores de omissão (`source`). A base da comissão e o IVA do marketing ficaram parâmetros por confirmar com um extrato real da Uber.
- **Mês da competência (decisão do utilizador, 2026-10-28):** cada parte de uma saída conta no mês da data do documento conciliado — fatura (`competence_date`, senão `invoice_date`; conta a pagar/ocorrência → a fatura dela), ocorrência de recorrência sem fatura → o seu `period` (dia 1); sem documento, a data do pagamento. Por isso a DRE lê os pagamentos de uma janela (`drePaymentsWindow`: 1 mês antes a 3 meses depois, sem passar de hoje) e os documentos também das saídas com categoria própria (`collectExpenseReferences(..., { withOwnCategory })`) — a categoria não muda, só a data. O fluxo de caixa continua pela data do banco.
- **Fora da operação (2026-10-28):** o grupo «Fora da DRE» (retiradas de sócios, capital de empréstimos, cauções) e empréstimos sem categoria financeira ficam em `expenses.offOperation`, pelo valor pago, fora dos gastos e do resultado; sem transferências internas nem IVA (tipos `internal_transfer` / `fiscal` — o IVA tem o seu painel). O frontend mostra-os abaixo do lucro, com o CAPEX, e o «Saldo depois de investimentos e retiradas».
- **Pagamentos por rubrica** (`GET /reports/dre/pagamentos`, `GetDreEntriesPort`, `buildDreEntries`): cada parte de cada saída com a linha e o item onde entra (`section`/`itemKey`), descrição do extrato, documento, data do pagamento e da competência, de onde vem a categoria e o IVA. Permissão `finance.banking` (READ), porque mostra o descritivo dos movimentos; sem ela o Mapa esconde o botão.
- **Faturas do mês por pagar (2026-10-28):** faturas com competência no mês e estado `pending`/`overdue` entram nos gastos **pelo valor ainda não coberto por movimentos associados** (desde 2026-12-11; antes exigia `reconciliation_status = none`, e uma fatura reaberta ou paga em parte pelo banco desaparecia da DRE) como uma saída ainda por fazer conciliada com a própria fatura (`withUnpaidInvoices`): mesma categoria, IVA da fatura e linha da DRE. `expenses.unpaidInvoices` diz quantas e quanto; nos pagamentos, `paidOn = null`. Se a fatura já foi paga mas o pagamento não está conciliado, conta duas vezes (fatura + saída «pelo extrato») até se conciliar.
- **Gastos:** as mesmas saídas e categorias do fluxo de caixa (mesmas exclusões), no mês da competência, mais as faturas do mês por pagar. Sem IVA, pelo melhor que se sabe: (1) categoria sem IVA (tipos financeiros `personnel`, `financial`, `fiscal`; grupo isento se todas as suas categorias o forem) → tudo; (2) **real** — fatura conciliada (linhas «Por artigo» com o seu; repartições com o da fatura), na parte ligada a ela, ou IVA posto no movimento; (3) **estimado** — rácio das últimas 10 faturas da categoria (ex.: Ingredientes ≈ Makro; ponderado pelo valor, sem rascunhos nem anuladas) ou, sem histórico, o IVA teórico do mês para qualquer saída com categoria/grupo; (4) sem categoria → valor total, **«IVA por confirmar»**. Conciliar com a fatura altera logo o valor (calculado na leitura).
- **Só o extrato bancário (decisão do utilizador, 2026-10-27).** Os custos fixos/variáveis lançados à mão (`dre_custos_fixos` / `dre_custos_variaveis`) deixaram de entrar: duplicavam pagamentos do banco (os fixos foram apagados, com cópia). Gastos pelas **linhas da DRE** (`expenses.sections`): com fatura conciliada (ou categoria no movimento), o tipo financeiro da categoria — CMV, custos variáveis, pessoal, estrutura, administrativo, marketing, financeiro, CAPEX; sem fatura, a classificação genérica do extrato (`SECTION_BY_MOVEMENT_KIND`: mercadoria — Makro, Dream Plus — → CMV, com o IVA por apurar até à fatura; vencimentos → pessoal, energia/água/telecom → estrutura, seguros → administrativo, taxas bancárias → financeiro; o resto em «Outros gastos pelo extrato», pelo tipo do banco). **CAPEX** aparece mas fica fora do resultado.
- **Resultado** = receita − custos das plataformas − comissão do TPA − gastos (sem CAPEX); antes de amortizações e IRC; **margem** = resultado ÷ receita. A cascata (receita bruta → líquida → lucro bruto → margem de contribuição → resultado operacional → lucro líquido) é montada no frontend com as secções.
- **Plataformas sem extrato pelo SAF-T do AirMenu (2026-11-02):** sem extratos, a venda era reconstituída só pelo que já entrou no banco — no fim do mês faltam as liquidações que chegam no mês seguinte. Com o SAF-T do mês, as plataformas sem extrato ficam com o faturado menos o que os clientes pagaram nas que têm extrato, repartido pelo recebido no banco (`source: "saft"`); IVA pela taxa do SAF-T; comissão pela taxa dos parâmetros sobre essa venda. Com extratos que já cobrem o SAF-T (nada sobra), nada muda.
- **Plataformas pela Análise de Vendas (2026-12-02, ADR-0048):** sem extrato, a venda de cada plataforma é o faturado da AirMenu **já guardado** na Análise de Vendas (`PlatformSalesReadPort`, dias fechados guardados; nunca chama a AirMenu — o Mapa só muda quando a Análise de Vendas é atualizada). Basta um dia guardado no mês para mandar sobre o SAF-T e o banco; prioridade: extratos → Análise de Vendas → SAF-T → banco (`source: "sales_analysis"`). IVA = faturado − líquido guardado; comissão pela taxa dos parâmetros sobre o faturado. `revenue.salesAnalysis` diz dias guardados / dias fechados (null sem a ligação).
- **Ads e mercadoria oferecida (lançados à mão no fim do mês):** `PUT /reports/dre/plataformas-extras` (`SaveDreDeliveryExtrasPort`) grava, por plataforma, o marketing (ads, já existente) e a **mercadoria oferecida** (`offeredNetCents`, a preço de venda sem IVA) e marca o mês `deliveryExtrasConfirmed`; sem linha do mês, grava com as taxas herdadas. Não se herdam. Nas plataformas sem extrato, a oferecida soma-se à venda (preço de tabela) e sai como promoção (`promotionsNetCents`): o faturado já vem sem ela e o custo dos ingredientes está nas compras, por isso o resultado não muda. Gravar as taxas em `PUT /parametros` sem estes campos mantém os do mês. Migração `20261225100000_dre_delivery_extras`.
- **Vendas do restaurante à parte** (`GET /reports/dre/vendas-restaurante`, `GetDreRestaurantSalesPort`): só o Vendus do mês (sem IVA, por cartão/dinheiro/outros) — o Mapa pede-o em paralelo com a DRE rápida e mostra cada parte quando chega.
- **Pedido rápido** (`?restaurante=0`, `withRestaurantSales: false`): sem as vendas do Vendus (≈ 4 s em vez de até um minuto); `restaurantSalesLoaded: false`, `resultCents` e `marginPct` = null. O Mapa pede os dois em paralelo e mostra os custos enquanto as vendas carregam.
- **IVA:** das vendas (Vendus + plataformas reconstituídas) − dedutível (gastos real + estimado, comissões e marketing) = estimativa a entregar; `purchasesEstimatedCents` diz quanto é estimado.

### Conferência de vendas (Vendus × banco)

Decisões do utilizador (2026-10-27; spec `.scratch/conferencia-vendas-dre/spec.md`): a venda do
restaurante tem competência no Vendus; o banco serve para conferir, e um dia de diferença é normal.

- **Entradas do restaurante no banco** (`restaurantSale` do leitor do extrato): «Venda restaurante cartão» = créditos TPA e Unicre; «Venda restaurante dinheiro» = todos os depósitos.
- **Cartão — liquidações:** os créditos TPA somam-se por dia; cada um cobre as vendas em cartão do Vendus desde o dia do crédito anterior até à véspera do seu (venda em D, crédito em D+1; o crédito de segunda junta o fim de semana). Taxa implícita = (vendido − recebido) ÷ vendido; «ok» se a ±0,5 p.p. da taxa esperada (1%), senão «check»; crédito sem vendas → «no_sales». Uma liquidação conta no mês do seu **último dia de venda** (o crédito de dia 1 paga o mês anterior).
- **Janela:** vendas desde 7 dias antes do mês; créditos até 7 dias depois do fim (sem passar de hoje). O primeiro crédito da janela não tem anterior — cobre desde o início da janela.
- **Por liquidar:** vendas em cartão depois do último crédito, até ao fim do período.
- **Numerário:** vendido no mês × depósitos do mês (positivo = por depositar). Como no cartão, um depósito conta no mês do último dia com vendas em numerário que cobre (2026-10-28: o depósito de 1–2 do mês seguinte leva o fim do mês). Cada depósito mostra o numerário vendido desde o depósito anterior até à véspera.
- **Fora:** créditos excluídos do fluxo de caixa (transferências internas, empréstimos); Eatz, Apps e outros métodos do Vendus (MB Way…).

## Portas

### Entrada (casos de uso)

- `GetDrePort` — DRE do mês (`{ organizationId, year, month }`).
- `GetSalesReconciliationPort` — conferência de vendas do mês (`{ organizationId, year, month }`).
- `GetDreParametersPort` / `SaveDreParametersPort` — parâmetros mensais da DRE (ler resolvidos; gravar validados).
- `GetDreRestaurantSalesPort` — só as vendas do restaurante do mês (Vendus) para a DRE.
- `GetDreEntriesPort` — os pagamentos por trás de cada rubrica da DRE do mês.
- `SaveDreDeliveryExtrasPort` — ads e mercadoria oferecida do mês por plataforma (marca o mês como lançado).

- `GetCashFlowPort` — relatório do mês (`{ organizationId, year, month }`).
- `GetCashFlowToHandlePort` — painel «Para tratar» (`{ organizationId }`).
- `GetCashFlowToClassifyPort` — maiores movimentos por classificar do mês e passagens prováveis, com descritivos (`{ organizationId, year, month }`).
- `ConfirmPassThroughPort` — confirma uma passagem (`{ organizationId, year, month, creditId, debitId }`); recusa pares que não são candidatos (`InvalidPassThroughError`).

### Saída (dependências do domínio)

- `PlatformSalesReadPort` — vendas das plataformas do mês guardadas na Análise de Vendas (dias fechados / guardados e faturado com e sem IVA por plataforma).
- `DeliveryStatementsReadPort` — resultados das plataformas no mês pelos extratos importados (vazio sem extratos) e o SAF-T do AirMenu do mês (`DeliveryMonth.saft`: faturado com IVA menos notas de crédito e a taxa de IVA; null sem ele).
- `BankMovementReadPort` — débitos (com ligações a documentos) e créditos de todas as contas da organização num intervalo.
- `ExpenseSourceReadPort` — categoria das faturas, contas a pagar e ocorrências referidas.
- `CostCenterCatalogReadPort` — grupos e categorias de centro de custo.
- `MovementKindPort` — tipo genérico de um movimento a partir do descritivo do banco.
- `StatementCoverageReadPort` — `coverage(from, to)`: cobertura dos extratos por conta numa janela (estado, dias cobertos, intervalos em falta).
- `PayablesSummaryReadPort` — total a pagar em aberto e em atraso (cêntimos).
- `InvoicesToReviewReadPort` — número de faturas por rever.
- `RestaurantSalesReadPort` — vendas do restaurante (sem IVA + IVA, bruto por classe de pagamento) num intervalo.
- `DreParametersRepositoryPort` — parâmetros do mês e do último mês anterior com valores; gravar.
- `CategoryVatRatioReadPort` — rácio sem IVA das últimas faturas de cada categoria.
- `RestaurantDailyPaymentsReadPort` — vendas do restaurante por dia em cartão e numerário (Vendus).
- `UnpaidInvoicesReadPort` — faturas por pagar com competência num intervalo, pelo valor ainda não coberto pelos movimentos associados.
- `BankBalanceReadPort` — saldo de cada conta à ordem no início e no fim de um período (pelo `balance_after` do extrato).
- `PassThroughCategoryPort` — garante a categoria «Passagens (entra e sai)» (grupo «Fora da DRE», tipo `transitory`).
- `MovementJustifyPort` — justifica um movimento com grupo/categoria e nota.

## Adapters

### Entrada

- `CashFlowController` → `GET /reports/dre/fluxo-caixa`, `GET /reports/dre/resultado`, `GET /reports/dre/conferencia-vendas`, `GET /reports/dre/vendas-restaurante` e `GET /reports/dre/parametros` (permissão `dre.statement`, READ), `PUT /reports/dre/parametros` e `PUT /reports/dre/plataformas-extras` (`dre.statement`, MANAGE) `GET /reports/dre/fluxo-caixa/para-tratar` (permissão `finance.payables`, READ) e `GET /reports/dre/pagamentos` (permissão `finance.banking`, READ); `GET /reports/dre/fluxo-caixa/por-classificar` e `POST /reports/dre/fluxo-caixa/passagens` (permissão `finance.banking`; o POST devolve 400 se o par não for uma passagem provável, 501 sem as dependências).

### Saída

- `SalesAnalysisPlatformSalesAdapter` → `GetStoredMonthTotalsPort` do módulo `sales-analysis` (canais da AirMenu; ligado em `server.ts`, que instancia a Análise de Vendas antes do cash-flow).
- `DeliveryPlatformsStatementsAdapter` → `GetPlatformMarginReportPort` do módulo `delivery-platforms` (ligado em `server.ts`).
- **Leituras pelos donos (F6b-3, 2026-12-12)** — `owner-reads.adapters.ts`: este módulo já não lê tabelas de outros módulos. `BankStatementsMovementReadAdapter` → `BankMovementFinanceReadPort` (bank-statements: movimentos paginados + ligações); `OwnersExpenseSourceReadAdapter` (também `UnpaidInvoicesReadPort`) → `InvoiceFinanceReadPort` (invoices: cabeçalho, linhas, repartições, por pagar), `allocatedToInvoices` do bank-statements (desconta o já associado), `PayableFinanceReadPort` (payable-entries) e `OccurrenceFinanceReadPort` (payable-recurrences: ocorrência → contrato); `FinancialBaseCostCenterCatalogAdapter` → `GetCostCenterCatalogPort`; `InvoicesCategoryVatRatioAdapter` → `InvoiceFinanceReadPort.recentNetRatios`; `OwnersBankBalanceReadAdapter` → `ListAccountsForBalancesPort` (bank-accounts) + `lastDayMovements` (bank-statements), saldo do dia por `dayClosingBalance`. Portas em `deps.reads` (ligadas em `server.ts`). O SQL foi movido para cada dono sem alterações; comparação a seco antes/depois (5 organizações, jun–dez 2026) igual byte a byte.
- `BankStatementsMovementKindAdapter` → `DescribeMovementPort` do módulo `bank-statements`.
- `BankStatementsCoverageAdapter` → `GetStatementCoveragePort` do módulo `bank-statements` (opcional em `CashFlowModuleDeps.getStatementCoverage`; sem ela, `coverage: null`).
- `PayableEntriesSummaryAdapter` → `GetPayableSummaryPort` do módulo `payable-entries`.
- `InvoiceAlertsToReviewAdapter` → `GetInvoiceAlertsPort` do módulo `invoices`.
- `VendusRestaurantSalesAdapter` → `GetSummaryPort` do módulo `vendus` (euros → cêntimos; sem o canal «apps»; bruto por classe de `byPaymentMethod`).
- `SupabaseDreParametersRepository` → `dre_monthly_parameters` (a única tabela que este módulo escreve).
- `FinancialBasePassThroughCategoryAdapter` → `listCostCenterCategories` / `createCostCenterCategory` do `financial-base`; `BankStatementsMovementJustifyAdapter` → `classifyMovement` do `bank-statements` (ligados em `server.ts` por `deps.passThrough`).
- `VendusDailyPaymentsAdapter` → `GetSummaryPort` do módulo `vendus` (`analytics.dailyPayments`, euros → cêntimos; Eatz, Apps e outros métodos ficam de fora).

## Decisões de design

- **Aviso de mês incompleto (2026-12-07, spec `.scratch/aviso-mes-incompleto/spec.md`).** `GET /reports/dre/fluxo-caixa` devolve `coverage: { current, previous }` e `GET /reports/dre/resultado` devolve `coverage` (só o mês da DRE, não a janela alargada de pagamentos — Q6). Cada `CoverageSummary` traz `complete`, as contas (incompletas primeiro, com `missingRanges`), `expectedFrom`/`expectedTo` e `severity`: `none` (completo → o ecrã mostra um ✓ discreto, Q5), `info` (mês corrente incompleto: os extratos chegam com atraso, Q3) ou `warning` (mês fechado incompleto). No mês corrente a janela esperada acaba **ontem** (`expectedCoverageWindow`); no dia 1 fica vazia e conta como completa. O período de comparação do Fluxo de caixa já é passado: conta como fechado. A cobertura é calculada no `bank-statements` (dono dos extratos) e só a severidade é regra deste módulo. Campos acrescentados — nada removido das respostas.

- **Devoluções abatem à categoria (ADR-0049, 2026-12-07).** Uma entrada justificada como «devolucao» (`domain/services/refunds.ts`) entra como saída NEGATIVA: na DRE na categoria dela, sem IVA (o mesmo `toNet`, sinal trocado), e no fluxo de caixa reduz o gasto da categoria e as saídas (`countedRefunds`), sem contar como entrada nem para a % justificada. Só esta justificação abate — entradas com categoria e outra justificação (Stripe) não.

- **«Para tratar» num endpoint à parte, com a permissão de Contas a pagar.** São valores de outra área (Financeiro); quem só vê o Mapa (`dre.statement`) recebe 403 e o frontend esconde o painel. Reutiliza os mesmos números de Contas a pagar e dos alertas das faturas — nunca os recalcula.

- **Só o banco (decisão do utilizador, 2026-10-26).** O extrato já mostra as entradas (TPA, plataformas…); o Vendus não entra neste ecrã — fica para a DRE.
- **Categoria calculada na leitura, não gravada no movimento.** Conciliar uma saída muda logo a categoria no relatório, vale para os meses já conciliados e não exige migração. Desfazer uma conciliação também se reflete sem sincronização.
- **Leitura direta das tabelas de outros módulos (só leitura).** É uma vista de relatório que cruza banco, faturas, recorrências e catálogo; ler por portas de entrada exigiria quatro portas novas só para isto. Segue o precedente de `payable-recurrences` (lê `bank_movements`). Nunca escreve nessas tabelas.
- **Tipo genérico pelo `bank-statements`.** As regras do descritivo vivem num só sítio (`normalizeMovement`); este módulo recebe-as pela porta `DescribeMovementPort` e devolve só a chave (`transfer_out`, `sales`…). O nome legível fica no frontend (`MOVEMENT_KIND_LABELS`).
- **Delivery pela Análise de Vendas (ADR-0048, 2026-12-02)** — substitui, para as plataformas sem extrato, a regra seguinte: a AirMenu volta a contar, mas só pelo que a Análise de Vendas já guardou (nunca em direto).
- **Delivery em bruto pelo banco, sem AirMenu (decisão do utilizador, 2026-10-27).** O AirMenu deixa de alimentar a DRE: o banco é a fonte do que entra e as taxas (comissão, IVA) são parâmetros do mês, editáveis. O bruto é uma reconstituição — fica tão certo quanto as taxas; quando a fatura de comissão da plataforma for conciliada, o real pode substituir a estimativa (ainda não feito).
- **IVA estimado em vez de um botão «teórico / aproximado».** Cada saída conta sempre pelo melhor IVA disponível (real → média da categoria → teórico → por confirmar) e o relatório diz quanto é estimado; não há modos a alternar.
- **% justificada por valor, não por número de movimentos** (ao contrário de `reconciledPercent` em `bank-statements`): uma saída grande por explicar pesa mais do que muitas pequenas.

## Como testar

- Domínio e caso de uso: `npx jest --config jest.config.cjs src/modules/cash-flow` (rápido, com fakes; cobertura dos extratos em `__tests__/domain/statement-coverage.test.ts` e `__tests__/use-cases/coverage-in-reports.test.ts`).
- Adapters: sem testes de integração (precisam da stack Supabase local).

## Lacunas conhecidas

- DRE: o bruto das plataformas depende das taxas do mês (comissão sobre a venda com/sem IVA e IVA do marketing por confirmar com um extrato real); a liquidação pode cair no mês seguinte ao da venda. As vendas do Vendus são pedidas ao vivo (sem cache) — pode demorar alguns segundos.
- DRE: o IVA teórico aplica-se a qualquer saída com categoria sem faturas na categoria — categorias com IVA diferente (seguros, rendas isentas) ficam certas só com fatura conciliada ou IVA posto no movimento.
- Ainda sem ecrã para editar os parâmetros nem para a conferência de vendas (F4).
- Faturas parcialmente conciliadas (`partially_reconciled`) não entram como por pagar — a parte em falta só aparece quando for paga. Pagamentos sem documento (ex.: «Pagamento de vencimentos» sem recorrência, TSU) contam pela data do pagamento. Faturas pagas mais de 3 meses depois ficam fora da janela. As plataformas continuam pela data da liquidação no banco.
- Ocorrência de recorrência sem fatura: o mês é o `period` da ocorrência — confirmar que os salários usam o mês do trabalho e não o do pagamento.
- Juros de empréstimos: as prestações de um empréstimo registado no módulo `loans` repartem-se pelo plano (ver «Empréstimos» abaixo). Uma prestação de um empréstimo não registado continua a contar pela categoria do movimento.
- Comissão do TPA estimada pela taxa do mês, não pela taxa implícita real da conferência.

- Aviso de mês incompleto: depende do período (`periodStart`/`periodEnd`) dos extratos importados; extratos antigos com período errado podem dar avisos falsos (confirmar com dados reais).
- Contas a pagar só têm grupo (sem categoria): sem fatura, ficam no grupo sem detalhe.

## Empréstimos (módulo `loans`, 2026-12-07)

- **Ligação ao loans:** `LoanSplitReadPort`, implementada por `LoansSplitReadAdapter` sobre o `LoanSplitsPort` do loans (D10, ligado em `server.ts` por `deps.loanSplits`).
- **Fontes:** `LoanAwareExpenseSourceRead` decora as fontes. Cada débito ligado a uma ocorrência (`ExpenseReferences.occurrenceDebits`, recolhido mesmo com categoria própria) cuja recorrência é de um empréstimo recebe `ExpenseSources.loanSplits`: capital (Fora da DRE › Empréstimos) e encargos («Juros e encargos de financiamento»), em cêntimos, calculados sobre o débito real.
- **`categorizeDebit`:** usa essa repartição antes da categoria do movimento, sem IVA (`netRatio` 1). O capital, sendo do grupo FDR, sai das despesas do fluxo de caixa e da operação na DRE.
- **Encargos da contratação** (só DRE): `LoanChargesBankMovementRead` decora a leitura de movimentos dos casos de uso da DRE e acrescenta uma saída virtual na data da contratação, com a categoria dos encargos. O fluxo de caixa não a vê: esse dinheiro foi descontado no crédito do desembolso.

## Fluxo de caixa V2 — operacional e real (2026-12-08)

Spec: `.scratch/fluxo-caixa-v2/spec.md`. Tudo aditivo: o ecrã anterior continua a funcionar.

- **Atividades** (`domain/services/cash-flow-activities.service.ts`): cada movimento (ou cada parte da prestação de um empréstimo) cai numa só — `operating`, `investing` (grupo CAP / `capex`, e `transitory` em Fora da DRE), `financing` (`emprestimo_financiamento`, `financial` / `off_dre` em Fora da DRE, capital do empréstimo), `unclassified` (transferência sem categoria nem conciliação), `pass_through` (categoria «Passagens») ou `internal` (entre contas próprias). Juros e encargos (ADM.07) ficam na operação.
- **Modos:** Operacional = só `operating`; Real = `operating` + `investing` + `financing` + `unclassified`. Passagens e entre contas próprias nunca contam. O modo é escolha do ecrã — o servidor devolve tudo em `flows`.
- **`flows`** no `GET /reports/dre/fluxo-caixa`: `lines` (por atividade e direção; a operação agrupa por grupo de centro de custo, o resto por categoria), `days` (por dia e atividade), `passThrough` (`candidateCount`, `confirmedCents`) e `balances` (saldo por conta à ordem).
- **Privacidade:** o relatório geral (`dre.statement`) não traz descritivos dos movimentos. Os descritivos (lista «por classificar» e passagens prováveis) vêm só por `GET …/fluxo-caixa/por-classificar`, com a permissão de classificar movimentos (`finance.banking`).
- **Vendas online (site) — Stripe (2026-12-08):** as liquidações da Stripe são vendas do site próprio (já no Vendus). O `bank-statements` marca-as `onlineSale` e, sem categoria, contam na operação como «Vendas online (site)». A DRE não usa estas entradas (as vendas do restaurante vêm do Vendus), por isso não há dupla contagem.
- **Passagem provável:** entrada e saída por classificar com o mesmo valor até 7 dias de distância; cada movimento entra num só par (o mais próximo). Confirmar justifica os dois com a categoria «Passagens (entra e sai)» (criada se faltar) e uma nota com o outro lado.
- **Lacunas:** passagens que atravessam o fim do mês não são sugeridas; contas sem saldo no extrato (importações XLSX sem saldo) aparecem sem saldo.
