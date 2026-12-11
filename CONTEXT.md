# Angry Box Hub Backend

Back-office platform for restaurant businesses — cash closings, bank
reconciliation, supplier invoices, stock. Built single-tenant for one
pizzeria (Angrybox); moving to a multi-tenant SaaS (see
`docs/MULTI_TENANCY_SAAS_DESIGN.md`).

## Language

**Tenant**:
The architectural role the data-isolation boundary is enforced on. Not an
entity itself — see Organization for the concrete row that plays this role.

**Organization**:
The concrete tenant entity: one row per legal entity (one NIF), the customer
that signed the contract. The boundary for data isolation, billing, users and
integration credentials. `org_id` on a table means "which organization owns
this row."
_Avoid_: Tenant (for the concrete row — use Organization; Tenant is only the
architectural concept), Company, Account.

**Location**:
A physical store or operating unit belonging to one Organization. The
operational boundary — cash drawer, register, shift, stock and daily closing
all belong to a location, not directly to the organization.
Not everything is attributable to one: a cost can belong to the Organization
and to no store — digital marketing, the accountant's fee, group insurance.
"Which store" is a question with a legitimate empty answer, so an unallocated
cost is a real state and not missing data.
_Avoid_: Store, Branch.

**Location Token**:
An opaque, DB-backed credential scoped to one Location, issued by pairing an
unattended screen (kiosk, till-closing, kitchen display) that has no user to
authenticate as. Proves "this caller is a screen paired to Location X" —
nothing about which physical screen, and nothing about which employee is
using it. Several tokens can exist for one Location (one per paired screen),
each individually revocable; there is no separate row identifying the
physical device itself.
Deliberately unrestricted across features: a single token authorizes kiosk,
till-closing and KDS requests equally, so one physical screen that serves
more than one of those pages pairs once, not once per page. There is no
feature-scoped variant.
Carries an optional, nullable, write-once `description` copied from the
`PairingCode` that minted it — a plain opaque label (e.g. "Kitchen monitor")
with no identity or lookup semantics: it cannot be used to look anything up,
is not unique, and nothing branches on its value. Not the Device entity
below; fixing a typo means revoking and re-pairing, not editing the field.
_Avoid_: Device (this codebase does not model a Device entity — the
credential is per-Location, not per-device), Device Token, Device Identity
(the deferred register's name for this concept, kept for historical
cross-reference but not accurate: nothing here is scoped to a device).

**Pairing Code**:
A short-lived, single-use code an org admin generates for a specific
Location, entered once on an unpaired screen to redeem a Location Token. Not
itself a credential — it authorizes exactly one redemption, then is burned
whether it succeeded or expired.
Carries the same optional, nullable, write-once `description` set by the
admin at generation time — the only channel that value has to reach the
`LocationToken` minted later, since generation and redemption are separate
requests, possibly by different actors minutes apart.

**Jornada** (workday):
One shift = one jornada, counted by the day the shift **starts**
(`workDate`). Time after midnight (closing/cleaning) belongs to that same
jornada — never a second day or shift. Two shifts on the same day are two
jornadas (decision 2026-10-07: the "dupla" / 1,5 classification is suspended;
its limits stay stored in the attendance rules, unused).
_Avoid_: counting by the calendar day of the clock time.

## Sales analytics

**Sales Period**:
A calendar month (year + month pair) — the unit of revenue analysis in the
sales-summary module. Free date ranges are not supported; the calendar month
boundary is the only granularity the module accepts.
_Avoid_: Reporting period, date range, interval.

**Sales Summary**:
A consolidated revenue view for one Sales Period, aggregating Vendus
(in-person channels) and AirMenu (delivery platform channels) into a single
result.
_Avoid_: Dashboard, report.

**Unified Channel**:
One entry in the channel breakdown of a Sales Summary: Salão, Take Away,
Eatz, Uber Eats, Glovo, Bolt Food. The legacy Apps channel (pre-AirMenu
platform deliveries billed directly in Vendus) is also a Unified Channel,
present only when historical data exists for the period.
_Avoid_: Source (use for the two data-source systems — Vendus and AirMenu —
not for individual channels).

**Unified Category**:
One of four product groups used to reconcile Vendus and AirMenu taxonomies
in a Sales Summary: Pizzas, Bebidas Alcoólicas, Bebidas, Outros. AirMenu
"Drinks" maps to Bebidas (known approximation — AirMenu makes no
alcoholic/non-alcoholic distinction; see ADR-0011 note). Vendus "sacos"
maps to Outros.
_Avoid_: Category (ambiguous — qualify as Unified Category, Vendus category,
or AirMenu category when the distinction matters).

**Gross Revenue**:
Revenue that includes VAT (as opposed to Net Revenue, which excludes VAT).
In the Sales Summary module the headline Gross Revenue KPI additionally
subtracts credit note values for the period — see ADR-0011. The
pre-cancellation total (invoices only, before NC subtraction) is called
Faturado Total and is shown as a secondary informative card.
_Avoid_: Total Revenue (ambiguous across contexts).

## Accounting

**VAT Deductible** (`vat_deductible` on `cost_center_categories`):
A manual, per-subcategory flag set by the manager in Centros de Custo
(`financial-base`). It only *suggests* a default (100% or 0%) for a
Document's or invoice line's VAT deductibility — the manager can override
it with an explicit percentage, but only with a justification
(`deductibilityOverrideReason`, both on `accounting_documents` and on
`invoice_lines`). Never inferred from a tax rule by the application, and
never decided by the category alone once a human overrides it. A
line/document with no category and no override counts as deductible by
default, so it never silently vanishes from the balance (it surfaces
instead as a classification pending item).
_Avoid_: Tax-exempt, non-recoverable (use the exact term above so it's
searchable across `financial-base`, `invoices` and `accounting`).

**AccountingDocument ("Documento")**:
Any accounting/fiscal document that doesn't flow through the company's own
bank account/card/cash (`documentType`: fatura paga por sócio, fatura paga
por funcionário, comissão de plataforma, nota de crédito, documento
manual, regularização, outro; `fundingSource`: partner/employee/platform/
other). The one entity the `accounting` module actually creates — regular
invoices and credit notes paid through the company's own funds are
read-only there, authored exclusively in the `invoices` module. Never hard
deleted — `cancel(reason)` is the only way to "remove" one. Duplicate
detection cross-checks NIF+document number+date+total against both this
table and `invoices`.
_Avoid_: Fatura, despesa, Partner Expense (superseded term — qualify as
"Documento"/`AccountingDocument` when referring to this specific entity).

**Documentos (Accounting)**:
The aggregated, read-only list in the `accounting` module that combines
`invoices` (Faturas/Notas de Crédito) with `AccountingDocument`s. Never a
parallel CRUD for invoices — editing one still happens only in the
`invoices` module.
_Avoid_: Document list, invoice list (ambiguous with the `invoices`
module's own Faturas screen).

**VAT Period / Período de IVA**:
The accounting module's own generalization of "trimestre" to also cover
"mês" — which one applies is a per-organization setting
(`accounting_settings.vat_periodicity`, `monthly`|`quarterly`, default
`quarterly`), never hardcoded. `getVatPeriodRange(periodicity, year,
period)` resolves it to a calendar date range.
_Avoid_: Trimestre (only correct when periodicity is actually quarterly —
use "período" when periodicity is unknown or configurable).

## Stock (integração Financeiro→Stock)

**Compra por rever / Stock Purchase Review**:
The bridge between a finalized invoice and physical stock, owned by the
`stock-purchase-review` module. Never a second invoice, never a second
OCR/import — only a reference to the same `invoice_id` (UNIQUE: one
invoice never has two active reviews). Created only when the decision
engine (category/supplier/override — never Centro de Custo) says the
invoice should affect stock; a human must resolve every line and
explicitly confirm before any `stock_movements` row is written.
_Avoid_: Fatura de stock, segunda fatura (this is never a parallel
invoice — editing an invoice always happens only in `invoices`).

**Categoria / Subcategoria (antes «Centro de Custo» no ecrã)**:
Natureza do gasto de uma fatura ou linha: Categoria = `cost_center_groups`,
Subcategoria = `cost_center_categories`. Desde 2026-10-24 o Financeiro mostra
«Categoria/Subcategoria»; tabelas, campos e rotas mantêm o nome `cost_center_*`
(renomeação só de textos). A imputação organizacional é a loja (`location_id`).
_Avoid_: chamar «centro de custo» a esta classificação em textos novos.

**Origem dos fundos (Funding Source) vs. Centro de Custo**:
"Funding source" (`partner|employee|platform|other` on `accounting`'s
`AccountingDocument`) is who actually paid. Centro de Custo is where the
cost belongs operationally/financially. Neither ever decides whether an
invoice affects physical stock — that's `stockReviewPolicy` (category)
and `defaultStockPolicy` (supplier) alone, both on `financial-base`
entities but read by `stock-purchase-review` (D10). Centro de Custo is
reserved for a possible future location inference, never a stock-impact
signal.
_Avoid_: using "Centro de Custo" or "origem dos fundos" interchangeably
with "decisão de impacto em stock" — they're related concepts owned by
different modules, never the same field.

**Resolução de linha (Line Resolution)**:
Every `StockReviewLine` in a review must end as exactly one of
`existing_item` (mapped to a stock item, with a unit conversion factor),
`new_item` (creates a catalog item starting at quantity 0 — creating the
catalog entry is never the same as adding inventory), or
`no_stock_effect` (service/fee/discount, still auditable and learnable).
_Avoid_: "classificação" (used elsewhere for `invoices`' cost-center
classification — a different concept, don't conflate the two).

## Financeiro — documentos de pagamento e recorrências

**Fornecedor**:
Entidade a quem a empresa compra, partilhada pelo Financeiro e pelo Stock. Identifica-se pelo
NIF: **um NIF = um fornecedor por empresa**. Pode existir sem NIF (estrangeiro, informal), mas
fica assinalado como identidade incompleta. Nunca é a própria empresa.
_Avoid_: «fornecedor duplicado» como estado aceitável; «cadastro» (pt-BR).

**Fatura**:
Documento fiscal de um fornecedor (FT, FS, FR, NC, ND) registado pela empresa. Tem sempre o
ficheiro original anexado (PDF ou fotografia) — não existe fatura sem documento.
_Avoid_: «despesa» (é o efeito, não o documento); «Documento» sozinho (é o AccountingDocument).

**Documento recebido**:
Um ficheiro que entrou para ser lido como fatura — por upload ou por email — antes de ser fatura.
Estados: recebido → a ler → pronto a rever (passou a fatura em rascunho), ou duplicado, não é
fatura, erro de leitura. A leitura acontece no servidor, independente de o utilizador estar na app.
_Avoid_: «import», «upload» (são o canal, não a coisa), «fila» (é a vista, não o termo).

**A pagar**:
Tudo o que a empresa deve e ainda não pagou: faturas em dívida (pelo valor em falta), ocorrências
de recorrência por pagar (incluindo salários e impostos) e compromissos pontuais. É uma pergunta
(«o que vence e quando?»), distinta do registo de faturas («que documentos tenho?»). Mostra sempre
tudo o que está em aberto, sem período; agrupa por urgência (em atraso, sem vencimento, esta semana,
próximos 30 dias, mais tarde) ou por fornecedor. O previsto (estimativas de ocorrências) nunca se
soma ao confirmado. Por fornecedor: «Devo ao fornecedor» = faturas e compromissos em aberto −
notas de crédito por aplicar (se negativo, «crédito a seu favor»). O pago à mão com a conta da
empresa fica num separador próprio, «A confirmar no banco». Substitui as contas a pagar
(`payable-entries`).
_Avoid_: «conta a pagar» como conceito visível ao utilizador (é detalhe interno).

**Compromisso pontual**:
Algo a pagar que não tem fatura nem recorrência (caução, multa, adiantamento), lançado à mão: a
quem (fornecedor ou texto livre, ex.: AT, Segurança Social, senhorio), valor, vencimento e
categoria; documento opcional. Quando chega a fatura, associa-se a ela e deixa de contar a dobrar.
Paga-se como uma fatura; cancela-se enquanto não estiver pago.
_Avoid_: «conta a pagar manual»; «despesa avulsa».

**Estado de pagamento**:
O único estado de pagamento que o utilizador vê numa fatura (e numa ocorrência ou compromisso),
sempre derivado: Por pagar / Em atraso, Paga parcialmente (falta X €), Paga · a confirmar no banco,
Paga ✓ (movimento do banco associado), Paga fora do banco (numerário ou meio sem extrato), Paga por
compensação (notas de crédito cobrem o total, sem dinheiro a sair). O extrato bancário é a prova do
pagamento: associar o movimento **é** pagar. Anular a associação devolve a fatura ao estado anterior
(Por pagar, ou a confirmar se o pagamento já tinha sido registado). Uma ocorrência com fatura
associada não tem pagamento próprio: **a fatura manda** — pagar a ocorrência paga a fatura e a
ocorrência mostra o estado dela.
_Avoid_: «marcar como paga» e «conciliar» como duas tarefas; «conciliada» nas faturas (o termo
fica para os movimentos bancários).

**Associação (movimento ↔ documento)**:
A ligação entre um movimento bancário e o documento cujo pagamento prova — fatura, ocorrência de
recorrência ou parcela —, com o valor alocado (parcial possível; um movimento pode pagar vários
documentos e um documento vários movimentos). Associar é pagar; enquanto um movimento tiver
documento associado, vale a categoria do documento na DRE, não a classificação do movimento. Ver ADR-0051.
_Avoid_: «conciliar» para documentos (conciliado é estado do movimento); «match».

**Registar pagamento**:
Declaração manual de que uma fatura foi paga, sempre com o meio. O valor vem preenchido com o
que falta e pode baixar (pagamento parcial), nunca subir. Em lote: uma transferência para tudo (só
do mesmo fornecedor; espera-se um movimento com a soma) ou uma por documento. Notas de crédito por
aplicar do mesmo fornecedor podem entrar: paga-se o líquido. Conta da empresa → «a confirmar
no banco» até o movimento aparecer; se o extrato que cobre a data chegar sem movimento compatível,
há alerta. Meio sem extrato → «paga fora do banco», final.
_Avoid_: «marcar paga» (sem meio).

**Documento de pagamento (grupo de pagamento)**:
Um PDF com várias faturas fiscais — cada uma com o seu QR, número e emitente — pagas num só
débito (ex.: águas: água/saneamento da empresa das águas + resíduos de outra entidade). Desde a
revisão da ADR-0041 a importação lança-o como **uma só fatura** no emitente do 1.º QR, com a soma de
todos; as outras faturas ficam nas notas (antes: uma fatura por QR ligadas por `invoices.payment_group_id`). Para a
recorrência e para a conciliação o documento conta como **um pagamento** (real = soma; o débito
concilia as faturas todas de uma vez); para a contabilidade continuam a ser faturas distintas,
cada uma com o seu emitente e IVA. Ver ADR-0041.
_Avoid_: «fatura agrupada», juntar as faturas numa só (mistura emitentes e IVA).

**Associação fatura → recorrência**:
Ao lançar uma fatura (criação manual ou confirmação da importação), o módulo
`payable-recurrences` procura a ocorrência a que pertence: recorrências ativas do mesmo
fornecedor (de qualquer fatura do documento de pagamento), desempate pela sub-categoria e
categoria, mês da emissão ou o anterior em aberto; sem nenhuma pelo fornecedor, as de mesma
categoria e nome parecido (só como sugestão). Nunca pelo valor — o previsto é estimado. Um único
candidato pelo fornecedor → associa e o previsto passa a real; nos outros casos → sugestões na fatura. Desvio ≥ 20 % face ao previsto → associa e avisa.
_Avoid_: «vincular» automático sem candidato único (nunca se adivinha entre recorrências).
