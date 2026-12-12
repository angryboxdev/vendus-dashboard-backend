# Módulo: financial-base

> Status: ativo
> Última atualização: 2026-09-29

---

## O que é e para que serve (perspectiva de negócio)

A Angrybox tem custos que vêm de muitos sítios diferentes — fornecedores de
ingredientes, serviços de limpeza, rendas, plataformas de marketing, software.
Sem uma estrutura que organize esses custos, é impossível responder a perguntas
simples como "quanto gastámos em operações este mês?" ou "este custo entra na
DRE ou é CAPEX?".

**O problema que resolve:**
Sem centros de custo, todos os gastos caem num balde único — o manager vê o
total mas não percebe onde o dinheiro vai. Sem fornecedores catalogados, cada
fatura que chega exige ir à procura do NIF, do IBAN e das condições de
pagamento. Este módulo cria e mantém essa estrutura base.

**O fluxo do ponto de vista do negócio:**

```
Manager (backoffice)
────────────────────────────────────────────────────
1. Seed inicial carrega os 7 grupos, 28+ subcategorias e 7 canais padrão
   (ou manager cria manualmente novos grupos/subcategorias)
2. Cada subcategoria tem regras financeiras:
   afeta DRE? afeta fluxo de caixa? afeta rentabilidade?
   requer canal? (ex: comissões de marketplace obrigam a indicar
   de qual plataforma veio — Uber Eats, Glovo, Bolt…)
3. Manager cria fornecedores com grupo+subcategoria por defeito
   (ex: Makro → OPD / CMV / Ingredientes)
4. À medida que entram faturas, o sistema usa a classificação
   do fornecedor para sugerir o centro de custo
5. Quando a subcategoria exige canal, o manager indica em que
   plataforma foi gerada a despesa
6. DRE, Fluxo de Caixa e Rentabilidade filtram por affects_dre,
   affects_cashflow, affects_profitability; análise por canal
   permite saber quanto custou cada plataforma de delivery
7. No detalhe do fornecedor, o manager consulta o histórico de faturas
   e pode exportar um extrato PDF formal (filtrado por período)
   para enviar ao fornecedor como comprovativo de conta corrente
```

**Conceitos-chave para o negócio:**

- **Grupo de Centro de Custo** — agrupamento gerencial de alto nível.
  Exemplos: "OPD" (Operação Direta), "PES" (Pessoal), "FDR" (Fora da DRE).
  São 7 grupos fixos no MVP, mas podem ser criados manualmente.
- **Subcategoria** — classificação específica dentro de um grupo.
  Exemplos: "OPD.01 — CMV / Ingredientes", "EST.01 — Renda / Aluguel".
  Cada subcategoria tem tipo financeiro, três flags de impacto (DRE/
  Fluxo de Caixa/Rentabilidade) e, desde o módulo `accounting`,
  `vatDeductible` (dedutibilidade de IVA — decisão manual do gestor,
  nunca uma regra fiscal automática; default `true`).
- **Tipo financeiro** — natureza da despesa: `cmv`, `variable_cost`,
  `fixed_opex`, `personnel`, `administrative`, `marketing`, `financial`,
  `capex`, `fiscal`, `off_dre`, `internal_transfer`, `transitory`.
- **Fornecedor** — entidade externa que emite faturas. Pode ter grupo e
  subcategoria por defeito para acelerar a classificação automática.
  O detalhe inclui resumo financeiro e histórico de faturas exportável em PDF.
- **Extrato de fornecedor** — documento PDF formal com identificação do fornecedor,
  período selecionado, resumo financeiro (total faturado, pago, pendente) e tabela
  de faturas. Gerado a pedido para enviar ao fornecedor como conta corrente.
- **Canal** — canal de venda ou distribuição onde uma despesa ocorre.
  Exemplos: Salão, Take Away, Uber Eats, Glovo. Obrigatório em subcategorias
  com `requiresChannel=true` (ex: MKT.05). 7 canais seed com UUIDs fixos
  (`80000000-0000-0000-0000-00000000000X`).

---

## Propósito técnico

Gere os **master data financeiros** da Angrybox: grupos de centros de custo,
subcategorias com regras financeiras e fornecedores. É a fundação de que todos
os outros módulos financeiros dependem — faturas, contas a pagar, conciliação
bancária e relatórios referenciam entidades deste módulo.

Não é responsabilidade deste módulo: calcular totais por centro de custo
(isso vive em `financial-reports`), gerir faturas (módulo `invoices`), nem
gerir contas a pagar (módulo `payable-entries`).

## Conceitos do domínio

- **CostCenterGroup** — grupo principal com `id`, `code` (único, maiúsculas),
  `name`, `description`, `sortOrder`, `isActive`. Imutável: `update()`,
  `activate()`, `deactivate()` retornam novas instâncias.
- **CostCenterCategory** — subcategoria com `groupId`, `code` (único,
  maiúsculas), `name`, `financialType`, e cinco flags booleanas:
  `affectsDre`, `affectsCashflow`, `affectsProfitability`,
  `requiresChannel`, `requiresAllocation`. Imutável.
- **FinancialType** — enum fixo de 12 valores (ver `cost-center-category.ts`).
- **DEFAULT_COST_CENTERS** — constante de domínio com os 7 grupos (no ecrã:
  Categorias) e as subcategorias padrão. Usada pelo `SeedDefaultCostCentersUseCase`.
  Catálogo v2 (2026-10-24, migração `20261105100000`): Limpeza & Higiene em
  Operação Direta (OPD.08), novas OPD.09 Consumíveis operacionais e EST.07
  Utensílios e pequeno equipamento; `defaultStockReviewPolicy(code)` dá a
  política de Stock inicial (Ingredientes/Bebidas geram revisão).
- **Supplier** — fornecedor com dados de contacto, IBAN, condições de
  pagamento, `defaultCostCenterGroupId` e `defaultCostCenterCategoryId`
  (sugestão de classificação para novas faturas).
- **Channel** — canal com `id`, `code`, `name`, `sortOrder`, `isActive`.
  Apenas `reconstitute()` (sem `create()` — os canais vêm do seed da migration).
- **OrganizationIdentity** — identidade legal da organização (`id`, `name`,
  `nif`, `address`, `email`) lida da tabela `organizations` (tenant root,
  fora deste módulo). Apenas `reconstitute()`. `email` nunca é lido pelo
  extrato PDF, mas faz parte da linha e é mantido para não truncar o shape.

## Ports

Todos os ports — entrada e saída — recebem a organização como parâmetro
explícito, usando o tipo `OrganizationId` (`src/kernel/`), seguindo o padrão
da spec B2 (D2/D7): nos ports de entrada é o primeiro campo do `command`
(ou o primeiro parâmetro posicional, nos poucos ports sem `command` — ver
"Padrão de conversão B2" abaixo); nos ports de saída é sempre o primeiro
parâmetro posicional. Os controllers lêem-na de `req.auth.orgId` (verificada
pelo middleware de autenticação); não há mais nenhuma organização fixa neste
módulo.

### Entrada (use cases)

- `InvoiceLookupsUseCase` (`InvoiceLookupsPort`, `createInvoiceLookups()` para o módulo invoices) — regras e catálogo das subcategorias, fornecedores (NIF, id, nome, todos, sugestão) e NIF/fuso da organização (F6b-6).
- `GetCostCenterCatalogUseCase` (`GetCostCenterCatalogPort`, `getCostCenterCatalog` para o cash-flow) — grupos e categorias de centros de custo, incluindo inativos (F6b-3).
**Grupos de centros de custo**
- `ListCostCenterGroupsPort` — lista com filtro opcional `isActive`.
- `GetCostCenterGroupPort` — por id; lança `CostCenterGroupNotFoundError`.
- `CreateCostCenterGroupPort` — código único (normalizado); lança `CostCenterGroupCodeAlreadyExistsError`.
- `UpdateCostCenterGroupPort` — actualiza `name`, `description`, `sortOrder`.
- `ToggleCostCenterGroupStatusPort` — activa/desactiva.

**Subcategorias**
- `ListCostCenterCategoriesPort` — lista com filtros `groupId?`, `isActive?`.
- `GetCostCenterCategoryPort` — por id; lança `CostCenterCategoryNotFoundError`.
- `CreateCostCenterCategoryPort` — valida grupo existe + código único; lança erros relevantes.
- `UpdateCostCenterCategoryPort` — actualiza campos editáveis.
- `ToggleCostCenterCategoryStatusPort` — activa/desactiva.
- `SeedDefaultCostCentersPort` — `execute(organizationId)`; popula os 7 grupos e 28 subcategorias padrão; idempotente.

**Fornecedores**
- `CreateSupplierPort` — cria um novo fornecedor.
- `UpdateSupplierPort` — actualiza campos editáveis.
- `ToggleSupplierStatusPort` — activa ou desactiva.
- `ListSuppliersPort` — lista com filtros `status?` e `search?` (resposta básica, sem stats).
- `ListSuppliersWithStatsPort` — lista com filtros + agregados financeiros por fornecedor (invoiceCount, totalBilled, totalPaid, totalPending).
- `GetSupplierPort` — obtém um fornecedor por id; lança `SupplierNotFoundError`.
- `GetSuppliersKpisPort` — `execute(organizationId)`; KPIs globais da listagem: totalActive, totalInactive, totalWithPending, totalBilledAll.
- `GetSupplierDetailPort` — detalhe completo: dados base + resumo financeiro + lista de faturas + `topItems` (5 «artigos principais»: onde mais se gastou, com código, última compra e preço unitário sem IVA dessa compra — serviço puro `domain/services/top-purchased-items.ts`, agrupa por artigo de stock, senão código do fornecedor, senão descrição normalizada).
- `GetSupplierPlanningSummaryPort` (`GET /financial-base/suppliers/:id/planning-summary`, `finance.suppliers` READ; 2026-10-25, mockup do utilizador) — «Resumo no planeamento» do separador Abastecimento, últimos 12 meses, calculado a cada leitura: artigos de stock comprados, compras s/ IVA dos últimos 3 meses, **frequência de compra** (dias médios entre faturas — não há encomendas para medir um prazo de entrega real; decisão do utilizador), subcategorias financeiras por valor (4 maiores + «Outros») e, por artigo, último preço e preço médio por mês em €/kg, €/l ou €/un (**sempre por artigo**: médias entre artigos misturariam unidades). Serviço puro `domain/services/supplier-planning-summary.ts`; dados por `SupplierPlanningReadPort` → `OwnersSupplierPlanningReadAdapter` (F6b-8; faturas lançadas + linhas + Compras por rever não canceladas/excluídas com linhas conciliadas; custos da revisão em cêntimos por unidade base).
- `GetSupplierStatementPort` — dados filtrados por período (startDate?, endDate?) para geração de extrato PDF.

**Canais**
- `ListChannelsPort` — `execute(organizationId, isActive?)`; lista canais com filtro opcional `isActive?`. Sem `command` — a organização é o primeiro parâmetro posicional porque o port já não tinha um objecto de comando antes desta conversão, e criar um só para carregar `organizationId` seria ceremónia sem outro campo para acompanhá-la.

**Identidade da organização**
- `GetOrganizationIdentityPort` — `execute({ organizationId })`; lança `OrganizationNotFoundError`. Já não recebe um `orgId` à parte — a organização a procurar *é* a organização do pedido (ver port de saída abaixo).

**Calendário de entrega de fornecedores** (novo — módulo Stock — Planeamento, D10)
- `ListSupplierDeliverySchedulesPort` — lista os calendários de um fornecedor em todas as lojas.
- `UpsertSupplierDeliverySchedulePort` — cria ou actualiza o calendário de um par fornecedor×loja (uma linha cada, nunca duplicada); valida dias da semana (1-7). Guarda também `dayRules` (por dia de entrega: dia/hora limite do pedido — `null` = véspera / hora limite geral — e observação ≤ 200 car.; coluna jsonb `day_rules`, migração `20261112100000_supplier_supply_rules`); tirar um dia apaga a sua regra; pedido sem `dayRules` mantém as atuais.
- Fornecedor: `minOrderValue` (encomenda mínima, euros; guardada em cêntimos em `suppliers.min_order_value_cents`; ≥ 0 ou `null`).

### Saída (dependências do domínio)

- `CostCenterGroupRepositoryPort` — `save(organizationId, group)`, `findById(organizationId, id)`, `findByCode(organizationId, code)`, `findAll(organizationId, filter?)`, `update(organizationId, group)`.
- `CostCenterCategoryRepositoryPort` — `save(organizationId, category)`, `findById(organizationId, id)`, `findByCode(organizationId, code)`, `findByGroupId(organizationId, groupId)`, `findAll(organizationId, filter?)`, `update(organizationId, category)`.
- `SupplierRepositoryPort` — `save(organizationId, supplier)`, `findById(organizationId, id)`, `findAll(organizationId, filter?)`, `update(organizationId, supplier)`.
- `SupplierInvoiceStatsPort` — `getSummariesForSuppliers(organizationId, ids)`, `listInvoicesBySupplier(organizationId, id, filter?)`, `listPurchasedLinesBySupplier(organizationId, id)` (linhas das faturas confirmadas — sem notas de crédito, anuladas, rascunhos nem em revisão). Lê da tabela `invoices` para agregar dados financeiros por fornecedor. `SupplierInvoiceRow` inclui `totalWithoutVat`, `vatAmount`, `totalWithVat`; `filter` aceita `startDate?`/`endDate?`.
- `ChannelRepositoryPort` — `findAll(organizationId, isActive?)`, `findById(organizationId, id)`.
- `OrganizationIdentityPort` — `findById(organizationId)`. Um único parâmetro: a tabela `organizations` está registada no `TABLE_REGISTRY` (`src/infra/scoped-db/`) com a sua própria PK (`id`) como coluna de organização, pelo que escopar por `organizationId` já é a própria consulta — não há um id de organização separado a passar (ver decisão de design abaixo).
- `SupplierDeliveryScheduleRepositoryPort` — `findAllForSupplier(organizationId, supplierId)`, `findOne(organizationId, supplierId, locationId)`, `upsert(organizationId, schedule)`.

## Adapters

### Entrada

- `FinancialBaseController` → expõe todos os use cases via REST em `/api/financial-base/...`
  (requer role `manager`). Todas as rotas lêem a organização de `req.auth!.orgId`.

### Saída

- **`SupabaseInvoiceLookupsAdapter`** → `cost_center_groups`, `cost_center_categories`, `suppliers` e `organizations` (só leitura) para as Faturas (SQL vindo do invoices, F6b-6).
- **`SupabaseCostCenterCatalogAdapter`** → `cost_center_groups` + `cost_center_categories` (só leitura) para o Fluxo de caixa / DRE (SQL vindo do cash-flow, F6b-3).
- `SupabaseCostCenterGroupRepository` → implementa `CostCenterGroupRepositoryPort` na tabela `cost_center_groups`, via `ScopedQuery`.
- `SupabaseCostCenterCategoryRepository` → implementa `CostCenterCategoryRepositoryPort` na tabela `cost_center_categories`, via `ScopedQuery`.
- `SupabaseSupplierRepository` → implementa `SupplierRepositoryPort` na tabela `suppliers`, via `ScopedQuery`.
- **Faturas e pagamentos do fornecedor pelos donos (F6b-8, 2026-12-12)** — `owner-reads.adapters.ts`, com as portas passadas a `createFinancialBaseModule(owners)` em `server.ts`:
  - `OwnersSupplierInvoiceStatsAdapter` (`SupplierInvoiceStatsPort`) ← `SupplierInvoicesReadPort` do invoices (`createSupplierInvoicesRead()`): totais, lista e linhas compradas (euros; a agregação e o SQL passaram para lá sem alterações). O nome do artigo de stock junta-se aqui pela `SupplierStockReadPort`.
  - `OwnersSupplierPlanningReadAdapter` (`SupplierPlanningReadPort`) ← faturas e linhas pelo invoices, nome da subcategoria em `cost_center_categories` (tabela deste módulo), compras de stock pela `SupplierStockReadPort` com a data da fatura.
  - `BankStatementsInvoicePaymentReadAdapter` (`InvoicePaymentReadPort`) ← `InvoicePaymentLinksPort` do bank-statements (`createInvoicePaymentLinks()`): pagamentos reais das faturas no extrato do fornecedor.
  Comparação a seco antes/depois igual byte a byte (5 organizações). Este módulo já não lê tabelas do financeiro de outros módulos.
- **`SupabaseSupplierStockReadAdapter`** (`SupplierStockReadPort`) — **PROVISÓRIO, «porta aberta» para o Stock** (decisão do utilizador, 2026-12-12): ainda lê `stock_items`, `stock_purchase_reviews` e `stock_review_lines` diretamente. Quando se tratarem as fronteiras do Stock, troca-se só este adapter por um que delegue numa porta de entrada do módulo de Stock; a porta e quem a usa não mudam. `SupabaseLocationReadAdapter` (`locations`) fica igualmente para depois.
- `SupabaseChannelRepository` → implementa `ChannelRepositoryPort` na tabela `channels` (read-only; canais geridos por migration), via `ScopedQuery`.
- `SupabaseOrganizationIdentityRepository` → implementa `OrganizationIdentityPort` na tabela `organizations` (tenant root; read-only aqui), via `ScopedQuery`.
- `SupabaseSupplierDeliveryScheduleRepository` → implementa `SupplierDeliveryScheduleRepositoryPort` na tabela `supplier_delivery_schedules` (nova, módulo Stock — Planeamento), via `ScopedQuery`.

Nenhum destes adapters guarda um `SupabaseClient` — todos recebem o factory
`createScopedQuery` (`ScopedQueryFactory`) injectado pelo composition root
(`financial-base.module.ts`) e constroem um `ScopedQuery` escopado por
chamada (D2). O módulo não importa `@supabase/supabase-js` em lado nenhum.

## Rotas REST

```
GET    /api/financial-base/cost-center-groups                lista (query: isActive?)
GET    /api/financial-base/cost-center-groups/financial-types lista de tipos financeiros válidos
GET    /api/financial-base/cost-center-groups/:id            detalhe
POST   /api/financial-base/cost-center-groups                criar
PATCH  /api/financial-base/cost-center-groups/:id            actualizar
PATCH  /api/financial-base/cost-center-groups/:id/status     activar/desactivar

GET    /api/financial-base/cost-center-categories            lista (query: groupId?, isActive?)
GET    /api/financial-base/cost-center-categories/:id        detalhe
POST   /api/financial-base/cost-center-categories            criar
PATCH  /api/financial-base/cost-center-categories/:id        actualizar
PATCH  /api/financial-base/cost-center-categories/:id/status activar/desactivar

POST   /api/financial-base/cost-centers/seed                 popular com dados padrão (idempotente)

GET    /api/financial-base/suppliers                         lista (query: status?, search?, includeStats?)
GET    /api/financial-base/suppliers/kpis                    KPIs globais (totalActive, totalInactive, totalWithPending, totalBilledAll)
GET    /api/financial-base/suppliers/:id                     detalhe básico
GET    /api/financial-base/suppliers/:id/detail              detalhe completo com resumo financeiro + lista de faturas + artigos principais
GET    /api/financial-base/suppliers/:id/statement-pdf       extrato PDF (query: startDate?, endDate? — formato YYYY-MM-DD)
POST   /api/financial-base/suppliers                         criar
PATCH  /api/financial-base/suppliers/:id                     actualizar
PATCH  /api/financial-base/suppliers/:id/status              activar/desactivar

GET    /api/financial-base/channels                          lista (query: isActive?)

GET    /api/financial-base/suppliers/:id/delivery-schedule   lista o calendário de entrega em todas as lojas (módulo Stock — Planeamento, D10)
PUT    /api/financial-base/suppliers/:id/delivery-schedule   cria/actualiza o calendário de um par fornecedor×loja (body: locationId, weekdays, cutoffTime?, active?, dayRules?)
```

## Tabelas Supabase

```sql
channels (
  id         uuid        PRIMARY KEY,  -- fixo: 80000000-0000-0000-0000-00000000000X
  code       text        NOT NULL UNIQUE,
  name       text        NOT NULL,
  sort_order int         NOT NULL DEFAULT 0,
  is_active  boolean     NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Seed: SALON(1), TAKEAWAY(2), EATZ(3), UBER_EATS(4), GLOVO(5), BOLT(6), INTERNAL(7)
```

## Tabelas Supabase (existentes)

```sql
cost_center_groups (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text        NOT NULL UNIQUE,
  name        text        NOT NULL,
  description text,
  sort_order  int         NOT NULL DEFAULT 0,
  is_active   boolean     NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

cost_center_categories (
  id                    uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id              uuid        NOT NULL REFERENCES cost_center_groups(id),
  code                  text        NOT NULL UNIQUE,
  name                  text        NOT NULL,
  financial_type        text        NOT NULL,
  affects_dre           boolean     NOT NULL DEFAULT false,
  affects_cashflow      boolean     NOT NULL DEFAULT false,
  affects_profitability boolean     NOT NULL DEFAULT false,
  requires_channel      boolean     NOT NULL DEFAULT false,
  requires_allocation   boolean     NOT NULL DEFAULT false,
  is_active             boolean     NOT NULL DEFAULT true,
  description           text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);

suppliers (
  id                           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  name                         text        NOT NULL,
  nif                          text,
  email                        text,
  phone                        text,
  address                      text,
  iban                         text,
  default_cost_center_group_id    uuid REFERENCES cost_center_groups(id),
  default_cost_center_category_id uuid REFERENCES cost_center_categories(id),
  payment_terms_days           int,
  notes                        text,
  status                       text        NOT NULL DEFAULT 'active',
  created_at                   timestamptz NOT NULL DEFAULT now(),
  updated_at                   timestamptz NOT NULL DEFAULT now()
);
```

`organizations` é a tabela raiz de tenant (migration
`20260822143602_tenant_root_tables.sql`, fora deste módulo) — este módulo só
a lê, através de `SupabaseOrganizationIdentityRepository`. Shape completo em
`.scratch/org-location-foundation/spec.md` D9.

```sql
-- Nova (módulo Stock — Planeamento, D10) — supabase/migrations/20260930120100_supplier_delivery_schedules.sql
supplier_delivery_schedules (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid        NOT NULL REFERENCES organizations(id),
  supplier_id uuid        NOT NULL REFERENCES suppliers(id),
  location_id uuid        NOT NULL REFERENCES locations(id),
  weekdays    int[],      -- 1=Segunda … 7=Domingo; null = sem calendário configurado
  cutoff_time time,
  active      boolean     NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, supplier_id, location_id)
);
```

## Decisões de design (ADR resumido)

- **Categoria criada pelo módulo loans (2026-12-07).** O composition root expõe `createCostCenterCategory`. O loans usa-o para criar «Juros e encargos de financiamento» (grupo Administrativo & Financeiro, tipo financeiro, sem IVA dedutível) quando falta.

### Calendário de entrega de fornecedores — puramente informativo, nunca um compromisso

`supplier_delivery_schedules` (uma linha por par fornecedor×loja) é
consumida pelo módulo `stock-planning` (D10, via `ListSupplierDeliverySchedulesPort`)
para calcular as próximas janelas de entrega (D1/D2) e sugerir quando
repor stock. Nunca é tratado como um SLA/compromisso rastreado — sem
calendário configurado, `stock-planning` simplesmente não tem essa
informação e usa um lead time por omissão (ver README desse módulo).

### Dois níveis, não um — hierarquia Grupo + Subcategoria

A estrutura anterior tinha um `CostCenter` plano com `category` enum e
`subcategory` texto livre. O novo modelo separa em duas entidades: o grupo
(`OPD`, `PES`…) e a subcategoria (`OPD.01 — CMV`, `OPD.03 — Embalagens`…).
Isso permite que DRE, Fluxo de Caixa e Rentabilidade filtrem por flags
precisas em vez de inferir comportamento a partir de um enum de categoria.

### Regras financeiras na subcategoria, não no grupo

Os flags `affectsDre`, `affectsCashflow`, `affectsProfitability`,
`requiresChannel`, `requiresAllocation`, `vatDeductible` vivem na
subcategoria. O grupo é apenas organização gerencial. Assim,
subcategorias do mesmo grupo podem ter comportamentos diferentes (ex:
`OPD.03 — Embalagens` exige canal, `OPD.01 — CMV` não).

### `vatDeductible` (módulo `accounting`) — decisão manual, nunca uma regra fiscal automática

Adicionado pelo módulo `accounting` (Fase 1) para separar IVA dedutível/
não-dedutível no "Controlo de IVA". Vive aqui (não em `accounting`)
porque é uma propriedade da própria subcategoria, no mesmo espírito dos
outros flags de impacto — mas a decisão de marcar `false` é sempre
manual do gestor. Default `true`; nenhum use case deste módulo nem do
`accounting` infere este valor a partir de uma regra fiscal.

### `stockReviewPolicy` (subcategoria) e `defaultStockPolicy` (fornecedor) — módulo `stock-purchase-review`

Mesmo espírito do `vatDeductible`: propriedades da própria subcategoria/
fornecedor, mas a decisão de impacto físico em stock vive e é lida pelo
módulo `stock-purchase-review` (D10). `stockReviewPolicy`
(`CREATE_REVIEW|NO_STOCK_EFFECT|UNDEFINED`, default `UNDEFINED`) é o sinal
principal — nunca decidido pelo Centro de Custo. `defaultStockPolicy`
(`inherit|usually_creates_review|usually_skips_review`, default
`inherit`) no fornecedor é só uma preferência complementar, nunca capaz de
ignorar um `stockReviewPolicy` explícito de categoria.

### `isActive` em vez de `status: "active" | "inactive"`

Grupos e categorias usam `isActive: boolean` — mais directo e consistente
com o modelo de dados (boolean na DB). Fornecedores mantêm `status` string
por compatibilidade com o modelo existente.

### Seed idempotente como use case, não script SQL

O `SeedDefaultCostCentersUseCase` é testável, reutilizável e chamável via
API (`POST /cost-centers/seed`). Ao contrário de um script SQL, pode ser
executado em qualquer ambiente sem acesso directo à base de dados.

### Código normalizado para maiúsculas no domínio

`CostCenterGroup.create()` e `CostCenterCategory.create()` aplicam
`.trim().toUpperCase()` ao código. Garante que `"opd"` e `"OPD"` são
tratados como o mesmo código independentemente de onde a validação acontece.

### FinancialType como enum fixo (não entidade persistida)

Os 12 tipos financeiros são um union type em vez de entidade com tabela
própria. Simplifica: os tipos financeiros têm semântica precisa e
estável — mudar um tipo teria impacto em DRE/Fluxo/Rentabilidade. Se no
futuro forem necessários tipos dinâmicos, migra-se para entidade separada.

### Extrato PDF gerado no backend, não no frontend

O endpoint `GET /suppliers/:id/statement-pdf` devolve `application/pdf` gerado com `pdfkit`.
A alternativa (geração no browser com `@react-pdf/renderer`) foi descartada por adicionar
~200 KB ao bundle e produzir documentos menos consistentes.

### Liquidação agrupada aparece como UMA linha no extrato, pelo valor líquido do movimento

`InvoicePaymentReadPort.findByInvoiceIds` devolve um registo por *ligação*
(`bank_movement_entity_links`), não por movimento — mas um único movimento
bancário pode ter liquidado várias faturas + consumido notas de crédito de
uma só vez (módulo `bank-statements`, "Liquidação agrupada"). Mostrar uma
linha de "payment" por ligação faz o extrato parecer N pagamentos separados
do mesmo fornecedor no mesmo dia, e — pior — o saldo calculado ficava errado
(subtraía o valor bruto de cada fatura outra vez, ignorando que as notas de
crédito já tinham sido descontadas mais acima na mesma conta corrente).

`GetSupplierStatementUseCase` agora agrupa por `InvoicePayment.movementId`
antes de gerar as linhas: uma única linha "payment", na data do movimento,
com o valor = soma de todas as alocações desse movimento para este
fornecedor (faturas positivas + notas de crédito negativas, o que já bate
certo com o valor realmente saído do banco). O rótulo mostra o nº da
própria fatura quando é só 1 documento (sem regressão visual do caso
simples, que continua a ser a esmagadora maioria), ou "N documentos" quando
é uma liquidação agrupada.

Para isto, `findByInvoiceIds` passou a ser chamado com os IDs de **todas**
as faturas E notas de crédito do fornecedor (antes só recebia as faturas) —
sem isto, as ligações das notas de crédito que fazem parte da mesma
liquidação agrupada nunca entravam na soma.

### Identidade da organização lida da tabela `organizations`, não de `config/company.ts`

O cabeçalho do extrato (nome, NIF, morada) já foi um ficheiro de constantes
(`src/config/company.ts`), removido na migração da spec A. Agora é lido
através de `OrganizationIdentityPort.findById(organizationId)`
(`GetOrganizationIdentityUseCase`), implementado por
`SupabaseOrganizationIdentityRepository` sobre a tabela `organizations` (ver
spec A, `docs/MULTI_TENANCY_SAAS_DESIGN.md` §2, D9/D10).

Até à conversão da spec B2 (ticket 08), `orgId` vinha de uma constante local
`DEFAULT_ORG_ID`, definida em `financial-base.module.ts`, apontando para a
linha da Angrybox seeded em `20260822143602_tenant_root_tables.sql` — o
módulo já precisava de uma organização antes de existir uma no pedido. Essa
constante **já não existe**: nos caminhos autenticados, `organizationId` vem
de `req.auth.orgId` (a claim verificada, spec B1); o único caminho deste
módulo sem utilizador autenticado — o `FinancialBaseSupplierCreateAdapter`
usado pelo módulo `invoices`, ainda não convertido pela spec B2 — usa o
`UNATTENDED_SCOPE` (`src/infra/scoped-db/unattended-scope.ts`, D6) até esse
módulo ser convertido (ticket 10).

### Organização como parâmetro explícito (spec B2, D2/D7)

Este módulo foi o oitavo convertido pela spec B2 (`.scratch/scoped-access/spec.md`,
ticket 08). Não havia ainda nenhum módulo hexagonal convertido pelo seu
pilot (`bank-accounts`, ticket 02, ainda não feito quando este ticket
correu) — o padrão abaixo foi derivado directamente da spec e do único
precedente concreto que já existia, o módulo `locations` (ticket 01):

- **Ports de saída**: `organizationId: OrganizationId` como primeiro
  parâmetro de cada método, seguido dos parâmetros de negócio.
- **Ports de entrada com `command`**: `organizationId` é o primeiro campo
  do `command`. Nos poucos casos sem `command` (`ListChannelsPort`,
  `GetSuppliersKpisPort`, `SeedDefaultCostCentersPort`), `organizationId` é
  o primeiro parâmetro posicional — criar um `command` só para um campo
  seria ceremónia.
- **Adapters**: recebem `ScopedQueryFactory` (`src/infra/scoped-db/scoped-query.js`)
  no construtor em vez de `SupabaseClient`, e constroem um `ScopedQuery`
  por chamada (`this.scopedQuery(organizationId).table(name)...`). Nenhum
  adapter deste módulo guarda ou importa `SupabaseClient`.
- **Controller**: lê `req.auth!.orgId` em cada rota e inclui-o no `command`
  (ou passa-o como argumento posicional, nos ports acima).
- **Composition root**: injecta `createScopedQuery` nos adapters em vez de
  `getSupabaseServiceRole()`.

### Supplier migrado de `defaultCostCenterId` para `defaultCostCenterGroupId` + `defaultCostCenterCategoryId`

O campo antigo `defaultCostCenterId` apontava para a tabela `cost_centers`
(plana). Com a nova estrutura de dois níveis, o fornecedor precisa de dois
campos FK para indicar grupo e subcategoria padrão. Ambos são opcionais
(`null`) — fornecedores existentes não perdem dados.

### Um NIF = um fornecedor por organização (2026-12-01)

O NIF é guardado normalizado (`normalizeSupplierNif`: sem espaços, pontos nem hífens, maiúsculas;
vazio → sem NIF). Criar ou editar um fornecedor com um NIF já usado por outro (ativo ou inativo) dá
`SupplierNifAlreadyExistsError` → **409** `{ code: "supplier_nif_exists", existingSupplierId,
existingSupplierName }`, para o ecrã propor o existente. Fornecedores sem NIF não colidem. A base de
dados garante o mesmo com o índice único parcial `suppliers_org_nif_unique` (migração
`20261226100000_suppliers_nif_unique`, que juntou o único par duplicado existente); uma corrida entre
dois pedidos é traduzida pelo repositório no mesmo erro. Porta de saída nova: `findByNif`.
Ver CONTEXT.md «Fornecedor».

## Como testar

- Domínio/use cases: `npm test -- --testPathPattern=financial-base` (rápido, sem banco nem rede).
- Todos os testes: `npm test`.

## Pontos de atenção / dívidas conhecidas

- O módulo `invoices` tem `ClassificationRule.defaultCostCenterId` (legado) que
  ainda referencia a antiga tabela `cost_centers`. O campo novo
  `defaultCostCenterCategoryId` foi adicionado (migração 057), mas o campo
  legado mantém-se por compatibilidade com dados existentes. Remoção total
  quando a tab "Aplicação em Faturas" for implementada no frontend.
- A tabela `cost_centers` antiga não foi removida automaticamente na migração
  `055_cost_center_groups.sql` — o DROP está comentado para ser feito
  manualmente após confirmar que nenhuma FK activa depende dela.
- O `GetCostCenterGroupPort` e `GetCostCenterCategoryPort` devolvem dados sem
  totais financeiros (total faturado, por pagar). Esses totais virão de
  `financial-reports` quando esse módulo for implementado.
