# Módulo: payable-recurrences

> Status: ativo
> Última atualização: 2026-10-26 (fatura → recorrência automática, sugestões, desassociar, aviso de desvio; documento de pagamento com várias faturas — ADR-0041)

---

## O que é e para que serve (perspectiva de negócio)

A Angrybox tem despesas que se repetem todos os meses — aluguel da loja, energia,
internet, contabilidade, salários. Quando estas obrigações só aparecem no sistema
depois de uma fatura importada ou de um movimento bancário conciliado, o gestor
perde previsibilidade e o sistema fica reativo.

Este módulo resolve esse problema criando **recorrências**: regras permanentes que
descrevem um compromisso financeiro e geram automaticamente uma **ocorrência mensal**
por cada período. A ocorrência percorre um ciclo de vida claro até ser paga.

**O problema que resolve:**
Sem recorrências, o gestor não sabe o que vai pagar no próximo mês antes de receber
as faturas. O fluxo de caixa previsto fica vazio ou manual. Uma conta de energia pode
ser esquecida até chegar a carta de aviso.

**O fluxo do ponto de vista do negócio:**

*Caminho A — contrato fixo (valor conhecido, sem fatura obrigatória):*
```
Gestor                                  Sistema
──────────────────────────────          ────────────────────────────────────────
1. Cria recorrência
   (ex: Contabilidade, fixo,
    dia 10, 250 EUR)
                                    →   2. Regista contrato. Status: activa.

3. Gera ocorrência para Set 2026
                                    →   4. Cria ocorrência 2026-09.
                                           Status: previsão.
                                           Due: 10/09/2026 (estimado: 250 EUR)

5. Paga e regista no sistema
                                    →   6. Ocorrência: paga. Ciclo completo.
```

*Caminho B — fatura variável (valor confirmado pela fatura):*
```
Gestor                                  Sistema
──────────────────────────────          ────────────────────────────────────────
1. Cria recorrência
   (ex: Energia - Gold Energy,
    variável, dia 20, 261,75 EUR est.)
                                    →   2. Regista contrato. Status: activa.

3. Gera ocorrência para Set 2026
                                    →   4. Cria ocorrência 2026-09.
                                           Status: a aguardar fatura.
                                           Due: 20/09/2026 (estimado: 261,75 EUR)

5. Recebe fatura PDF, importa e
   vincula à ocorrência
                                    →   6. Ocorrência: fatura vinculada.
                                           Valor real: 310,50 EUR.

7. Paga e regista no sistema
                                    →   8. Ocorrência: paga. Ciclo completo.
```

*Caminho C — contrato fixo justificado pelo extrato bancário (sem fatura obrigatória):*
```
Gestor                                  Sistema
──────────────────────────────          ────────────────────────────────────────
1. Cria recorrência
   (ex: Renda, fixo,
    dia 5, 1.000 EUR)
                                    →   2. Regista contrato. Status: activa.

3. Gera ocorrência para Ago 2026
                                    →   4. Cria ocorrência 2026-08.
                                           Status: previsão.
                                           Due: 05/08/2026 (estimado: 1.000 EUR)

5. Importa extrato de Agosto.
   Vê débito de 1.000 EUR → clica
   em "Justificar despesa" →
   escolhe "Contrato recorrente" →
   selecciona a recorrência "Renda"
   e a ocorrência de Agosto
                                    →   6. Movimento: Justificado.
                                           Ocorrência 2026-08 recebe badge "Banco"
                                           na lista de recorrências, confirmando
                                           que o pagamento bancário foi identificado.
```

**Conceitos-chave para o negócio:**

- **Recorrência / Contrato** — regra permanente que define o compromisso: quem paga,
  a quem, quando, quanto (estimado) e como. Pode estar activa, pausada ou encerrada.
- **Ocorrência mensal** — instância da recorrência num mês específico. Tem o seu
  próprio valor real (quando a fatura chega), data de vencimento e estado no ciclo.
- **Fatura / documento real** — documento recebido que confirma valor e datas.
  Vinculado à ocorrência, nunca ao contrato.
- **Conta a pagar** — obrigação financeira em `payable-entries` que pode ser criada automaticamente na geração (contratos fixos com `autoCreatePayable=true`) ou gerida independentemente em `financial-obligations`. O pagamento pode também ser registado directamente na ocorrência sem passar por uma conta a pagar explícita.
- **Movimento bancário vinculado** — quando um débito do extrato bancário é justificado como "Contrato recorrente", fica ligado à ocorrência correspondente. A partir desse momento, a ocorrência exibe um badge "Banco" na lista (com o valor e a data do débito), indicando que o pagamento já está identificado no extrato — mesmo que a ocorrência não esteja marcada como paga formalmente.
- **Paga** — significa que o pagamento foi registado no sistema (estado terminal da ocorrência).

---

## Propósito técnico

Gere recorrências financeiras (contratos/compromissos periódicos) e as suas ocorrências
mensais (com suporte a frequências mensal, trimestral e anual). Alimenta o fluxo de caixa
previsto com valores estimados e substitui esses valores pelos reais quando uma fatura
é vinculada. Sincroniza automaticamente o estado da ocorrência quando a conta a pagar
correspondente é marcada como paga.

**Não é responsabilidade deste módulo:** criar ou gerir faturas de fornecedores
(`invoices`), gerir contas a pagar directamente (`payable-entries`), conciliar
movimentos bancários (`bank-statements`). Comunica com esses módulos apenas por ports
cross-módulo, nunca importando o seu código.

---

## Conceitos do domínio

### `Recurrence`

Entidade principal. Representa o contrato/compromisso recorrente. Invariantes:

- `estimatedAmountCents` > 0.
- `dayOfMonth` entre 1 e 31.
- `endDate` ≥ `startDate` quando definido.
- `variable_invoice` e `fiscal` forçam `requireInvoice = true` (não editável).
- `autoCreatePayable` é sempre `false` quando `requireInvoice = true`.
- Só transita `active → paused`, `paused → active`, `active | paused → closed`.
- `closed` não pode ser editada, reaberta, nem ter documentos anexados.
- `pausedAt` — data da pausa: `pause()` grava-a, `resume()` limpa-a; encerrar uma pausada mantém-na. Pausadas antes da migração `20261128100000` ficam sem data.
- `employeeId` — colaborador do RH (`hr_employees`) a quem se paga (recorrências de salários). O nome do beneficiário continua em `supplierName` (D13).
- Edição afeta apenas campos futuros — ocorrências já existentes não são retroativamente
  alteradas (invariante de negócio; aplicado pelo use case de geração).
- `documentUrl` — URL do contrato/documento base, armazenado no bucket `recurrence-documents`.

**`RecurrenceType`:** `fixed_contract | variable_invoice | recurring_service | payroll | bank_auto | fiscal`

**`RecurrenceStatus`:** `active | paused | closed`

**`RecurrenceFrequency`:** `monthly | quarterly | annual`

**`PaymentMethod`:** `bank_transfer | direct_debit | mb | card | manual`

### `RecurrenceOccurrence`

Instância mensal (ou trimestral/anual) de uma recorrência. Identificada por
`(recurrenceId, period)` — par único na base de dados (UNIQUE constraint).

- `period` — string `YYYY-MM` (ex: `"2026-09"`).
- `estimatedAmountCents` — copiado da recorrência no momento da geração.
- `realAmountCents` — definido quando a fatura é vinculada.
- `effectiveAmountCents` — `real` quando disponível, `estimado` caso contrário.
  Usado para alimentar previsão de caixa.
- `documentUrl` — URL do documento da ocorrência (ex: PDF da fatura mensal).
- Não pode ter duas contas a pagar (`OccurrencePayableAlreadyCreatedError`).
- `paid` não pode ser cancelada.

**`OccurrenceStatus`:** `forecast | awaiting_invoice | invoice_linked | paid | cancelled`

Transições válidas: `forecast → paid` (pagamento directo), `forecast → awaiting_invoice` (quando `requireInvoice=true`), `awaiting_invoice → invoice_linked` (ao vincular fatura), `invoice_linked → paid`, `awaiting_invoice → paid` (exige fatura mas foi paga antes de ela chegar: `missingInvoice` = «falta a fatura», desde 2026-12-11), `paid` sem fatura `→ paid` com fatura (a fatura chega depois e fica paga na mesma data, pela porta das faturas), qualquer estado não-pago → `cancelled`.

### `OccurrenceGeneratorService`

Serviço de domínio puro. Dada uma recorrência e um mês `(year, month)`, calcula:
- Se a recorrência está em scope (ativa, dentro de `startDate`/`endDate`).
- Se a frequência da recorrência corresponde ao mês pedido (monthly sempre, quarterly
  a cada 3 meses desde `startDate`, annual a cada 12 meses desde `startDate`).
- A `dueDate` do mês — `dayOfMonth` capped ao último dia do mês (ex: dia 31 em Fevereiro → dia 28).
- O status inicial da ocorrência (`forecast` ou `awaiting_invoice` conforme `requireInvoice`).

Retorna `null` se a recorrência não está em scope ou se a frequência não corresponde
ao mês pedido.

---

## Isolamento por organização (spec B2)

Este módulo foi convertido na spec B2, ticket 06 (`.scratch/scoped-access/spec.md`,
D2, D7, D13), seguindo à letra o padrão que o módulo `bank-accounts` (ticket 02,
pilot) estabeleceu — ver o README daquele módulo para a justificação de design.
Resumo aplicado aqui:

- **Output ports**: `organizationId: OrganizationId` é sempre o **primeiro
  parâmetro, separado**, em todos os métodos — incluindo os ports cross-módulo
  (`InvoiceReadPort`, `PayableEntryWritePort`, `BankMovementLinkReadPort`), que
  leem/escrevem tabelas de outros módulos mas continuam a passar pelo mesmo
  helper escopado.
- **Input ports (use cases)**: `organizationId` viaja como **campo dentro do
  objecto de comando/query**. Um port que antes recebia um primitivo isolado
  (`execute(id: string)`, `execute()`) passou a receber um objecto nomeado
  `<Verbo><Entidade>Command`/`Query` com esse campo mais `organizationId` — ex.:
  `GetRecurrenceQuery = { organizationId, id }`, `CancelOccurrenceCommand =
  { organizationId, id }`. `ListRecurrencesQuery`/`ListOccurrencesQuery`
  estendem o filtro de negócio já existente (`RecurrenceFilter`/
  `OccurrenceFilter`) com `organizationId` como campo próprio, não aninhado.
  Os quatro use cases de documento (sem port formal) seguem o mesmo padrão:
  `UploadRecurrenceDocumentCommand`, `DeleteRecurrenceDocumentCommand`, etc.
- **Controller**: lê de `req.auth!.orgId` e coloca-o em cada comando/query —
  nunca do body ou de params.
- **Adapters**: recebem o `ScopedQueryFactory` (`createScopedQuery`) no
  construtor, não um `SupabaseClient`, e chamam
  `this.scopedQuery(organizationId).table(...)` por operação — ver
  `SupabaseRecurrenceRepository`/`SupabaseOccurrenceRepository` (as leituras de
  outros módulos passaram para as portas dos donos na F6b-5 — ver Adapters).
- **Geração em lote** (`GenerateBatchOccurrencesUseCase`): chama
  `occurrenceRepo.save(organizationId, …)` uma vez por ocorrência gerada; cada
  chamada passa pelo mesmo helper escopado, que stampa `org_id`, pelo que
  nenhuma linha do lote carrega um campo de organização escrito à mão.
- **`DocumentStoragePort.store` ganhou `organizationId` como último
  parâmetro** (ADR-0015, ticket 03 de `kiosk-pin-storage-prefix`) — não o
  primeiro, ao contrário da convenção D2 acima. `recurrence-documents` não
  optou por prefixação (ADR-0015 DB4: deliberadamente deixado fora deste
  bucket), por isso o adapter passa a organização ao wrapper `objectStorage`
  sem que o caminho mude. `delete` continua sem organização. Ver o comentário
  em `src/infra/scoped-db/object-storage.ts`.
- **`PayableEntryWritePort`/`SupabasePayableEntryWriteAdapter`** ganharam
  `organizationId` como qualquer outro output port, mas continuam por ligar a
  qualquer use case (dívida pré-existente ao ticket 06, ver "Pontos de
  atenção" abaixo) — nenhum comportamento novo foi acrescentado.
- **Domínio**: as entities (`Recurrence`, `RecurrenceOccurrence`) não ganharam
  um campo `organizationId` — é uma preocupação de acesso, não um invariante
  de negócio da entidade.

---

## Ports

### Entrada (use cases)

- `SupplierCategoryHintUseCase` (`SupplierCategoryHintPort`, `supplierCategoryHint` para o módulo invoices) — subcategoria sugerida pela recorrência ativa do fornecedor (F6b-6).
- `OccurrenceBankMatchReadUseCase` (`OccurrenceBankMatchReadPort`, `occurrenceBankMatchRead` para o bank-statements) — ocorrências sem fatura para associar a um movimento (pesquisa e por id). F6b-4.
- `OccurrenceFinanceReadUseCase` (`OccurrenceFinanceReadPort`, `occurrenceFinanceRead` para o cash-flow) — fatura, categoria do contrato, mês e nome das ocorrências conciliadas (F6b-3).
**Recorrências:**
- `CreateRecurrencePort` — cria nova recorrência. `CreateRecurrenceCommand` inclui `organizationId`.
- `UpdateRecurrencePort` — edita campos (não altera ocorrências existentes). `UpdateRecurrenceCommand = { organizationId, id, ... }`.
- `PauseRecurrencePort` — pausa recorrência activa. `PauseRecurrenceCommand = { organizationId, id }`.
- `ResumeRecurrencePort` — retoma recorrência pausada. `ResumeRecurrenceCommand = { organizationId, id }`.
- `CloseRecurrencePort` — encerra recorrência definitivamente; exige uma data de finalização (spec §10). `CloseRecurrenceCommand = { organizationId, id, closedAt }` (`closedAt` obrigatório, YYYY-MM-DD).
- `ListRecurrencesPort` — lista com filtros opcionais (status, type, supplierId). `ListRecurrencesQuery = { organizationId, status?, type?, supplierId? }`.
- `GetRecurrencePort` — detalhe de uma recorrência. `GetRecurrenceQuery = { organizationId, id }`.
- `ListRecurrenceEmployeesPort` — colaboradores do RH (só `id`, `fullName`, `status`; ativos e inativos) para associar a uma recorrência de salários. `ListRecurrenceEmployeesQuery = { organizationId }`.
- `CreateRecurrencePort`/`UpdateRecurrencePort` aceitam `employeeId`: tem de existir na organização (`RecurrenceEmployeeNotFoundError` → 404); sem `supplierName` escrito, o beneficiário passa a ser o nome do colaborador. Na edição só se valida quando o colaborador muda.

**Ocorrências:**
- `GenerateOccurrencePort` — gera ocorrência para um mês específico. Se `autoCreatePayable=true`, cria conta a pagar imediatamente. `GenerateOccurrenceCommand` inclui `organizationId`.
- `ListOccurrencesPort` — lista com filtros (recurrenceId, period, status). Cada DTO inclui `linkedBankMovements[]` (fluxo B, pode ter mais de um — pagamentos parciais), `paidAmountCents`, `differenceCents` e `displayState`, todos calculados ao vivo (ver `enrichOccurrencesWithPayments` em `application/use-cases/shared.ts`). `ListOccurrencesQuery = { organizationId, recurrenceId?, period?, status?, invoiceId? }`.
- `GetOccurrencePort` — detalhe de uma ocorrência. Mesmo enriquecimento que `ListOccurrencesPort`. `GetOccurrenceQuery = { organizationId, id }`.
- `LinkInvoiceToOccurrencePort` — vincula fatura à ocorrência e regista valor real. `LinkInvoiceCommand` inclui `organizationId`.
- `MarkOccurrenceAsPaidPort` — marca ocorrência como paga. **Com fatura associada ainda por pagar, paga a fatura** pela porta de saída `OccurrenceInvoicePaymentPort` (ligada em `server.ts` ao «Registar pagamento» do módulo invoices; numerário → «fora do banco», outros meios → «a confirmar no banco») e a ocorrência acompanha pela sincronização das faturas — a fatura manda (CONTEXT.md «Estado de pagamento»). Sem fatura, ou com a fatura já paga, paga só a ocorrência. `MarkOccurrenceAsPaidCommand` inclui `organizationId`.
- `CancelOccurrencePort` — cancela ocorrência (não permite cancelar `paid`). `CancelOccurrenceCommand = { organizationId, id }`.
- `GenerateBatchOccurrencesPort` — gera ocorrências para todas as recorrências activas num mês; silencia duplicados (`skippedAlreadyExists`) e fora de scope (`skippedOutOfScope`). `GenerateBatchCommand` inclui `organizationId`.
- `GetRecurrenceSummaryPort` — retorna contagem de ocorrências por estado relevante (ex: `awaitingInvoiceCount`). `GetRecurrenceSummaryQuery = { organizationId }`.
- `GetMonthlySummaryPort` — KPIs agregados cross-recorrência para um mês (spec §1/§6/§12): `activeRecurrencesCount`, `forecastedAmountCents` (Previsto), `paidAmountCents` (Pago), `pendingCount`/`pendingAmountCents` (por realizar, dentro do prazo), `overdueCount`/`overdueAmountCents` (vencidas), `paidVsForecastedPercent` (só quando não há nada pendente/vencido). Chama `ensureOccurrencesForPeriod` primeiro (ver D11) — as ocorrências do mês existem mesmo antes de agregar. `GetMonthlySummaryQuery = { organizationId, period }` (`period` = YYYY-MM).
- `ListOccurrencesForPeriodPort` — lista as ocorrências de todas as recorrências para um mês (vista mensal), depois de garantir (`ensureOccurrencesForPeriod`) que existem. `ListOccurrencesForPeriodQuery = { organizationId, period }`.
- **Fatura ↔ recorrência** (`domain/ports/in/invoice-link.ports.ts`, D15–D17):
  - `AutoLinkInvoicePort` — chamado pelo módulo `invoices` (ligado em `src/server.ts`) depois de criar/confirmar uma fatura: um único candidato → associa (previsto passa a real); vários → `suggested`; nenhum → `none`.
  - `GetInvoiceRecurrenceStatusPort` — para a fatura: a ocorrência associada (dela ou de outra fatura do documento) ou as sugestões, com desvio face ao previsto.
  - `LinkInvoiceToRecurrencePort` — associar escolhendo recorrência + mês; gera a ocorrência desse mês se faltar.
  - `UnlinkInvoiceFromOccurrencePort` — «Desassociar»: a ocorrência volta ao previsto.
  - `ReleaseInvoiceLinksPort` — chamado pelo `invoices` ao apagar uma fatura: desfaz a associação não paga, ou passa-a a outra fatura do documento de pagamento.
- `GetLinkedInvoiceIdsPort` — retorna todos os invoice IDs já vinculados a ocorrências (usado para filtrar faturas disponíveis no UI). `GetLinkedInvoiceIdsQuery = { organizationId }`.

**Documentos (sem interface de port formal — use cases concretos injetados directamente):**
- `UploadRecurrenceDocumentUseCase` — faz upload para `recurrence-documents` e actualiza `documentUrl` da recorrência. `UploadRecurrenceDocumentCommand = { organizationId, recurrenceId, buffer, filename, mimeType }`.
- `DeleteRecurrenceDocumentUseCase` — remove do storage e limpa `documentUrl`. `DeleteRecurrenceDocumentCommand = { organizationId, recurrenceId }`.
- `UploadOccurrenceDocumentUseCase` — faz upload para `recurrence-documents` e actualiza `documentUrl` da ocorrência. `UploadOccurrenceDocumentCommand = { organizationId, occurrenceId, buffer, filename, mimeType }`.
- `DeleteOccurrenceDocumentUseCase` — remove do storage e limpa `documentUrl`. `DeleteOccurrenceDocumentCommand = { organizationId, occurrenceId }`.

### Saída (dependências do domínio)

Em todos, `organizationId` é sempre o primeiro parâmetro do método (D2) —
excepto `DocumentStoragePort.store`, onde é o último (ver secção acima).

- `RecurrenceRepositoryPort` — `save(organizationId, recurrence)`, `update(organizationId, recurrence)`, `findById(organizationId, id)`, `findAll(organizationId, filter?)`.
- `OccurrenceRepositoryPort` — `save`, `update`, `delete`, `findById`, `findAll`, `findByRecurrenceAndPeriod`, `countByStatus`, `findLinkedInvoiceIds` — todos com `organizationId` como primeiro parâmetro. Inclui `findByRecurrenceAndPeriod` para o check de duplicados.
- `InvoiceReadPort` — cross-módulo: `findById(organizationId, id)`, ler dados mínimos de uma fatura para vincular.
- `DocumentStoragePort` — `store(buffer, filename, mimeType, organizationId)`, `delete(url)` — armazenamento de ficheiros (contrato base, faturas mensais). `store` recebe `organizationId` como último parâmetro (ADR-0015); `recurrence-documents` não optou por prefixação (DB4), pelo que o wrapper recebe-a sem alterar o caminho.
- `InvoiceReadPort` ganhou data de emissão, categoria/sub-categoria, tipo de documento e `paymentGroupId`, mais `findPaymentGroupMembers` (batch) e `findByPaymentGroup` — o documento de pagamento de cada fatura.
- `EmployeeDirectoryReadPort` — cross-módulo: `findById(organizationId, id)`, `findAll(organizationId)` — leitura mínima (id, nome, estado) da ficha partilhada `hr_employees` (fica sempre — ADR-0040).
- `BankMovementLinkReadPort` — cross-módulo: `findByOccurrenceIds(organizationId, occurrenceIds)`, devolve um `Map<occurrenceId, LinkedBankMovement[]>` (array — uma ocorrência pode ter mais de um movimento, pagamentos parciais) com data, montante e descrição de cada movimento bancário que justificou a ocorrência. O adapter concreto lê directamente `bank_movements` sem importar código de `bank-statements`.
- `InvoiceAllocatedAmountReadPort` — cross-módulo: `findAllocatedAmounts(organizationId, invoiceIds)`, devolve um `Map<invoiceId, allocatedAmountCents>` somando `bank_movement_entity_links.allocated_amount_cents` por fatura (fluxo A — "Pago" vem do que já foi reconciliado no banco para a fatura, não do estado da fatura). O adapter lê `bank_movement_entity_links` directamente, sem importar código de `bank-statements`.

---

## Adapters

### Entrada

- `createRecurrenceRouter` → expõe todos os use cases via REST em `/api/payable-recurrences`.

### Saída

- `SupabaseSupplierCategoryHintAdapter` → `recurring_contracts` (só leitura) para as Faturas (SQL vindo do invoices, F6b-6).
- `SupabaseOccurrenceBankMatchReadAdapter` → `recurring_occurrences` + `recurring_contracts` (só leitura; embed sem filtro de organização — D16 do bank-statements) para a conciliação bancária (SQL vindo do bank-statements, F6b-4; teste de integração em `__tests__/integration/`).
- `SupabaseOccurrenceFinanceReadAdapter` → `recurring_occurrences` + `recurring_contracts` (só leitura) para o Fluxo de caixa / DRE (SQL vindo do cash-flow, F6b-3).
Todos os adapters de tabela recebem o `ScopedQueryFactory` (`createScopedQuery`)
no construtor — nenhum guarda um `SupabaseClient` — e chamam
`this.scopedQuery(organizationId).table(...)` por operação (D2, spec B2
ticket 06).

- `SupabaseRecurrenceRepository` → implementa `RecurrenceRepositoryPort` na tabela `recurring_contracts`, via `ScopedQueryFactory`.
- `SupabaseOccurrenceRepository` → implementa `OccurrenceRepositoryPort` na tabela `recurring_occurrences`, via `ScopedQueryFactory`.
- **Leituras pelos donos (F6b-5, 2026-12-12)** — `owner-reads.adapters.ts`: `InvoiceReadPort` ← `RecurrenceInvoiceReadPort` (invoices, `createRecurrenceInvoiceRead()`); `BankMovementLinkReadPort` e `InvoiceAllocatedAmountReadPort` ← `RecurrenceBankReadPort` (bank-statements, `createRecurrenceBankRead()`; ligações `recurrence_occurrence` → movimentos, e soma com sinal do valor ligado às faturas); `EmployeeDirectoryReadPort` ← `EmployeeDirectoryPort` (people, `createEmployeeDirectory()`). Fábricas à parte porque este módulo é criado antes desses no `server.ts`; passadas em `deps.reads`. O SQL foi movido sem alterações; comparação a seco antes/depois igual byte a byte (5 organizações; as ligações de ocorrências só existem depois da migração `20261231200000`, por isso essa leitura tem ainda teste unitário). Este módulo já só lê as suas próprias tabelas.
- `SupabaseRecurrenceDocumentStorageAdapter` → implementa `DocumentStoragePort` no bucket Supabase Storage `recurrence-documents`. Não recebe `SupabaseClient` nem `ScopedQueryFactory` no construtor: delega para o wrapper `objectStorage` de `src/infra/scoped-db/` (spec B2 ticket 01/D10) — esse folder é o único lugar em `src/**` autorizado a importar `@supabase/supabase-js`. `store()` passa `organizationId` ao wrapper (ADR-0015), mas este bucket não optou por prefixação (DB4) — o caminho fica igual.

---

## Rotas

```
GET    /api/payable-recurrences                                          lista (filtros: status, type, supplierId)
POST   /api/payable-recurrences                                          criar recorrência
GET    /api/payable-recurrences/summary                                  resumo (awaitingInvoiceCount)
GET    /api/payable-recurrences/invoice-links/:invoiceId                 fatura: recorrência associada ou sugestões
POST   /api/payable-recurrences/invoice-links                            associar fatura a recorrência + mês (body: {invoiceId, recurrenceId, period})
DELETE /api/payable-recurrences/occurrences/:occId/invoice               desassociar a fatura da ocorrência
GET    /api/payable-recurrences/employees                                colaboradores do RH (id, nome, estado) para recorrências de salários
GET    /api/payable-recurrences/summary/monthly?period=YYYY-MM           KPIs mensais cross-recorrência (Ativas, Previsto, Pago, Por realizar, Vencidas)
GET    /api/payable-recurrences/occurrences?period=YYYY-MM               ocorrências de todas as recorrências nesse mês (vista mensal)
POST   /api/payable-recurrences/batch/generate                           gerar para todas as ativas (body: {year, month})
GET    /api/payable-recurrences/occurrences/linked-invoice-ids           lista invoice IDs já vinculados
GET    /api/payable-recurrences/occurrences/by-invoice/:invoiceId        ocorrência + recurrenceName por fatura
GET    /api/payable-recurrences/occurrences/:occId                       detalhe ocorrência
PATCH  /api/payable-recurrences/occurrences/:occId/pay                   marcar como paga (body: {paidAt?, paymentMethod?, ...})
PATCH  /api/payable-recurrences/occurrences/:occId/link-invoice          vincular fatura (body: {invoiceId})
DELETE /api/payable-recurrences/occurrences/:occId                       cancelar ocorrência
POST   /api/payable-recurrences/occurrences/:occId/document              upload documento ocorrência (multipart, campo "file")
DELETE /api/payable-recurrences/occurrences/:occId/document              remover documento ocorrência
GET    /api/payable-recurrences/:id                                      detalhe recorrência
PATCH  /api/payable-recurrences/:id                                      editar recorrência
PATCH  /api/payable-recurrences/:id/pause                                pausar
PATCH  /api/payable-recurrences/:id/resume                               retomar
PATCH  /api/payable-recurrences/:id/close                                fechar
POST   /api/payable-recurrences/:id/document                             upload documento base (multipart, campo "file")
DELETE /api/payable-recurrences/:id/document                             remover documento base
GET    /api/payable-recurrences/:id/occurrences                          lista ocorrências (filtros: period, status)
POST   /api/payable-recurrences/:id/occurrences/generate                 gerar para mês (body: {year, month})
```

Todas as rotas requerem role `manager` (via `requireMinRole` no server.ts).

**Ordem de registo importante:** rotas com segmentos fixos (`/invoice-links`, `/employees`, `/summary`, `/summary/monthly`,
`/batch/generate`, `/occurrences` (bare, com `?period=`), `/occurrences/linked-invoice-ids`,
`/occurrences/by-invoice/:invoiceId`, `/occurrences/:occId`) estão registadas antes de `/:id`
para evitar que strings fixas sejam interpretadas como IDs.

---

## Sincronização cross-módulo (payable-entries ↔ payable-recurrences)

Quando uma conta a pagar é marcada como paga em `payable-entries`
(`MarkPayableAsPaidUseCase`), o módulo chama `OccurrenceSyncPort.syncPayableMarkedPaid`
que transita automaticamente a ocorrência para `paid`.

O port `OccurrenceSyncPort` é **declarado em `payable-entries`** e implementado por
`SupabaseOccurrenceSyncAdapter`, que acede directamente à tabela `recurring_occurrences`
sem importar código deste módulo.

As faturas pagam/reabrem a ocorrência pela porta `SyncOccurrencePaymentFromInvoicePort`
(`syncOccurrencePayment`, `SyncOccurrencePaymentFromInvoiceUseCase`): pela entidade, só as
ocorrências ainda por pagar ficam pagas e só as pagas reabrem (F6b-1, 2026-12-12). Ao reabrir, a
entidade limpa também método, notas e conta de pagamento (o SQL antigo só mudava estado e data). Este padrão assegura que `payable-entries` não
depende de `payable-recurrences`.

---

## Decisões de design

- **Previsto vindo de um empréstimo (2026-12-07).** `SetOccurrenceForecastsUseCase` (`SetOccurrenceForecastsPort`, exposto para o módulo loans com `createRecurrence`) cria as ocorrências em falta dos meses pedidos e atualiza o valor das que ainda estão em previsão (`RecurrenceOccurrence.reestimate`). Com fatura, pagas ou canceladas nunca mudam. O previsto da recorrência passa a ser o da próxima prestação.

**D1 — Separação estrita dos quatro conceitos.**
Recorrência ≠ ocorrência ≠ fatura ≠ conta a pagar. O contrato nunca se converte em
fatura. O que se converte/vincula é a ocorrência mensal. Assim o histórico contratual
fica intacto e cada mês tem o seu próprio documento, valor real e conta a pagar.

**D2 — Ports cross-módulo sem import de código externo.**
Seguindo o padrão D1 do módulo `payable-entries`: `InvoiceReadPort` é declarado neste módulo
(o `PayableEntryWritePort`, nunca usado, foi removido na F6b-1). Os adapters concretos acedem
directamente às tabelas SQL sem importar código de outros módulos.

**D3 — Unique constraint `(recurrence_id, period)` na DB.**
A DB garante que nunca existem duas ocorrências para a mesma recorrência no mesmo mês,
mesmo em cenários de concorrência. O use case também verifica antes de gerar
(`OccurrenceAlreadyExistsError`), mas a constraint é a garantia final.

**D4 — `autoCreatePayable` só para `fixed_contract` sem `requireInvoice`.**
Quando activo, `GenerateOccurrenceUseCase` cria a conta a pagar imediatamente após
gerar a ocorrência, e guarda-a em estado `payable_created`. Para recorrências
variáveis (que exigem fatura), este campo é forçado a `false` pelo domínio.

**D5 — `effectiveAmountCents` para previsão de caixa.**
A ocorrência expõe `effectiveAmountCents = realAmountCents ?? estimatedAmountCents`.
O frontend usa este valor para previsão: enquanto não há fatura, usa o estimado;
quando a fatura chega, o valor real substitui automaticamente sem alterar a previsão histórica.

**D6 — `toLocalDateString` em vez de `toISOString().slice(0,10)`.**
Datas geradas por `new Date(year, month-1, day)` estão em hora local. Converter com
`toISOString()` pode recuar um dia em fusos UTC+. O helper `toLocalDateString` usa
`getFullYear/getMonth/getDate` para serializar sem desfasamento.

**D7 — Frequências `quarterly` e `annual` calculadas por `monthsSinceStart`.**
`isInFrequency()` computa `monthsSinceStart = (year - startYear) * 12 + (month-1) - startMonth`
e aplica `% 3 === 0` (quarterly) ou `% 12 === 0` (annual). `monthly` retorna sempre
`true`. Retorna `null` quando o mês não corresponde à frequência — o use case de
geração individual lança erro; o batch silencia e conta em `skippedOutOfScope`.

**D8 — Sincronização `paid` é unidireccional e assíncrona-por-chamada.**
O port `OccurrenceSyncPort` em `payable-entries` faz UPDATE na tabela `recurring_occurrences`
para `status = 'paid'`. Se não existir ocorrência ligada, o UPDATE não afeta nenhuma linha — sem erro.
O estado `reconciled` foi removido (migration 080): `paid` é o estado terminal da ocorrência.

**D9 — Um documento por nível (recorrência e ocorrência).**
Cada recorrência tem um `documentUrl` (contrato base / documento de referência) e
cada ocorrência tem o seu `documentUrl` (fatura mensal / comprovativo). Fazer upload
quando já existe um documento substitui o anterior (deleta do storage primeiro).
O bucket Supabase é `recurrence-documents`, partilhado entre os dois níveis.

**D10 — `linkedBankMovements[]`/`paidAmountCents`/`displayState` enriquecidos via cross-module read em batch, nunca persistidos.**
`ListOccurrencesUseCase` e `GetOccurrenceUseCase` chamam o helper partilhado
`enrichOccurrencesWithPayments` (`application/use-cases/shared.ts`), que injecta
`BankMovementLinkReadPort` (fluxo B — pode devolver mais de um movimento por
ocorrência, pagamentos parciais) e `InvoiceAllocatedAmountReadPort` (fluxo A). Ambos
recebem todos os IDs de uma vez e devolvem um `Map` — sem N+1 queries. A partir daí
calcula-se ao vivo `paidAmountCents`, `differenceCents = paidAmountCents - effectiveAmountCents`
e `displayState` (`computeOccurrenceDisplayState`, em `recurrence-occurrence.ts`) — nada
disto é persistido; qualquer nova reconciliação ou o simples passar do dia muda o
resultado na próxima leitura. Exibido no frontend como colunas "Banco"/"Pago"/"Diferença"
e o badge de estado na lista de ocorrências.

**D11 — KPI mensal cross-recorrência: `ensureOccurrencesForPeriod` garante geração real, não apenas cálculo em memória (substitui a versão anterior desta decisão).**
`GetMonthlySummaryUseCase` e `ListOccurrencesForPeriodUseCase` (spec §1/§6/§12) chamam
`ensureOccurrencesForPeriod` (`application/use-cases/shared.ts`) **antes** de agregar —
o mesmo loop idempotente que já existia em `GenerateBatchOccurrencesUseCase` (verifica
`findByRecurrenceAndPeriod` antes de criar). Isto foi uma mudança deliberada: a primeira
versão desta decisão computava "Previsto no mês" apenas em memória para recorrências sem
ocorrência gerada, sem persistir nada — correcto para um agregado só-de-leitura, mas
insuficiente para a conciliação bancária, que precisa de um `occurrenceId` real para poder
ligar um movimento (`matched_entity_id`) — uma linha virtual não pode ser conciliada. Por
isso estas duas leituras deixam de ser "puras": ambas garantem a existência real das
ocorrências do mês como efeito colateral deliberado e documentado.
`activeRecurrencesCount` usa `OccurrenceGeneratorService.isActiveInMonth` (activa e dentro de
`startDate`/`endDate` no mês consultado — ignora `frequency` deliberadamente: uma recorrência
trimestral continua "vigente" num mês em que não fatura). "Vencidas" e "Pagamentos por
realizar" continuam conjuntos disjuntos (tolerância de 100 cêntimos, ver D12 para o porquê de
não ter sido alargada): vencida = prazo já passou e falta pagar; por realizar = ainda dentro
do prazo. `paidVsForecastedPercent` só é calculado quando não há nada pendente/vencido nesse
mês.

**D12 — "Pago" vs "Pago parcialmente" com valor diferente do previsto: pergunta ao utilizador em vez de alargar a tolerância.**
A tolerância de 100 cêntimos (`DISPLAY_STATE_TOLERANCE_CENTS`) é só para diferenças de
arredondamento — nunca foi alargada para cobrir diferenças maiores (ex: um pagamento
negociado por menos do que o previsto). Em vez disso, o frontend (`ClassifyDrawer.tsx`, fluxo
sem fatura) pergunta explicitamente "é o pagamento total ou parcial?" sempre que o valor do
movimento bancário difere do previsto da ocorrência por mais do que essa tolerância. Se o
utilizador confirmar "total", o frontend chama `PATCH /occurrences/:occId/pay`
(`MarkOccurrenceAsPaidUseCase`) — que já tem precedência sobre o cálculo por tolerância em
`computeOccurrenceDisplayState` (`status === "paid"` vence mesmo com `paidAmountCents` abaixo
do previsto) — eliminando a ambiguidade sem inventar um novo limiar arbitrário (percentual ou
em cêntimos). Se for "parcial", só a ligação do movimento é criada, e o estado computado
(`partially_paid`) reflecte isso normalmente até chegar outro movimento.

**D14 — Pagamento pela conciliação bancária (2026-10-27).** `SettleOccurrenceFromBankPort` / `ReopenOccurrenceFromBankPort` (para o bank-statements): um movimento ligado a uma ocorrência deixa-a `paid` (data do movimento, `transfer`, conta do movimento) mesmo com valor diferente do previsto — decisão do utilizador; a diferença continua visível pelos movimentos ligados (`paidAmountCents`/`differenceCents`). A nota do pagamento guarda o id do movimento e só esse movimento a pode reabrir (`reopenPayment`: volta a fatura ligada / à espera de fatura / previsão); pagamentos marcados à mão nunca são desfeitos. Resultado explícito (`paid` / `already_paid` / `skipped` / `invoice_required`). **Ocorrência com fatura associada → `invoice_required`** (correção 2026-10-27; desde 2026-12-11 «exige fatura» sem fatura já não bloqueia: fica paga com «falta a fatura», ADR-0047 adenda — o mesmo nas regras de movimentos recorrentes): o movimento concilia-se com a fatura, que paga a ocorrência em cadeia; pagar só a ocorrência deixava a fatura e a conta a pagar em aberto (risco de pagamento duplicado). O bank-statements recusa a classificação (409) sem gravar nada.

**D13 — Recorrência de salários: colaborador por `employee_id`, nome em `supplier_name`.**
Uma recorrência de salários é uma por colaborador. Guarda-se `employee_id` (FK composta
`(org_id, employee_id)` → `hr_employees`, `on delete set null (employee_id)`) e o nome do
colaborador fica em `supplier_name`, como o de qualquer beneficiário — assim listas, vista
mensal, conciliação e pesquisa continuam a funcionar sem junções nem código novo. O endpoint
`GET /payable-recurrences/employees` existe neste módulo (e não se reutiliza o do RH) para
que quem tem `finance.recurrences` consiga escolher o colaborador sem precisar de permissões
do RH; devolve só id, nome e estado (RGPD — minimização). A UI (frontend) mostra o campo
«Colaborador» quando a categoria escolhida (grupo ou sub-categoria do centro de custo) é de
salários ou o tipo é «Pessoal».

**D15b — A que mês se refere o pagamento + conciliação automática (2026-10-27).** `Recurrence.paymentPeriodOffset` (coluna `payment_period_offset`, migração `20261202100000`): 0 = o próprio mês (renda), -1 = o mês anterior (salário de setembro pago em outubro). `SettleRecurrenceFromBankPort` (para os «Movimentos recorrentes» do bank-statements): ocorrência do mês do movimento + offset, gerada se faltar (respeita período/estado da recorrência; corrida na `uq_recurrence_period` → relê) → paga com a marca do movimento. **Só esse mês, nunca outro** — um segundo pagamento no mesmo mês não vai pagar o mês seguinte por engano; desde 2026-12-11 soma-se a esse mês (ver «Valor real pelo banco»). Mês pago à mão e sem movimento → `linked` (o movimento passa a comprovativo, sem mexer no pagamento). Recorrências que exigem fatura e ocorrências com fatura → `not_applicable` (vão pela fatura). `GetRecurrenceForBankRulePort` dá o resumo para validar a regra.

**D14 — `paused_at` em vez de um registo de eventos.**
A vista «Histórico» precisa de saber quando cada recorrência começou (`start_date`), foi
pausada (`paused_at`) ou encerrada (`closed_at`). Guarda-se só a pausa atual (limpa ao
retomar); um histórico completo de pausas/retomas exigiria uma tabela de eventos e não foi
pedido.

**D15 — Fatura lançada → recorrência: nunca pelo valor; associa só com um único candidato pelo fornecedor.**
O previsto é estimado, por isso o valor nunca entra na escolha (só no aviso D16). Candidatos =
recorrências ativas do mesmo fornecedor (de qualquer fatura do documento de pagamento); a
sub-categoria e depois a categoria só desempatam (um filtro que deixasse zero candidatos é
ignorado). Sem nenhuma pelo fornecedor (recorrência sem fornecedor, ou com outro), contam as de
mesma categoria/sub-categoria **e** nome parecido (palavra significativa em comum, sem acentos e
no singular — «Água» ↔ «Águas do Porto»; `matchedBy: "category_name"`) — essas **só sugerem**,
nunca associam sozinhas (decisão do utilizador, 2026-10-26). Mês = o da emissão; se essa ocorrência já tem fatura, está paga/cancelada ou nem
existe no âmbito, o anterior em aberto (ex.: luz de setembro faturada em outubro). Vários
candidatos → sugestões na fatura, nunca adivinhar. Notas de crédito, rascunhos da IA e faturas
sem fornecedor nunca se associam sozinhas. Ocorrências pagas não recebem fatura. Falhar aqui
nunca falha o lançamento (decorador no `invoices`).

**D16 — Desvio ≥ 20 %: associa e avisa (`invoiceDeviationWarning`), calculado ao vivo.**
`INVOICE_DEVIATION_WARNING_PERCENT` no domínio; nada é persistido — só o DTO o expõe.

**D17 — Documento de pagamento: a ocorrência conta o grupo (ADR-0041).**
`occurrence.invoiceId` é a fatura «âncora»; real = soma das faturas do documento; «Pago» (fluxo
A) = soma das alocações bancárias de todas; 1:1 verificado em todas as faturas do documento.
Apagar a âncora passa a ligação a outra fatura do documento (`reanchorInvoice`); apagar outra
recalcula o real; apagar a última volta ao previsto.

---

### Encerrar anula as previsões seguintes; anular não apaga (2026-12-10)

`CloseRecurrenceUseCase` anula (status `cancelled`) as ocorrências por pagar e sem fatura que vencem
depois da data de encerramento — antes ficavam no calendário e em «A pagar». `CancelOccurrenceUseCase`
passa a anular em vez de apagar a linha: numa recorrência ativa a leitura seguinte voltava a gerá-la, e
apagava também as pagas (uma paga não se anula). `ListPayeeRecurrencesForBankPort`: recorrências ativas
sem fatura pelo nome de quem recebe, para o bank-statements ligar pagamentos de regras sem recorrência.

### Valor real pelo banco, vários pagamentos e «exige fatura» segue o contrato (2026-12-11)

- **Real = soma dos movimentos (sem fatura).** O comando de pagamento pelo banco traz `amountCents`; `markPaid(…, paidAmountCents)` grava-o como real (Gabriel: 1 400 € pagos, 1 350 € previstos). Com fatura o real é sempre o da fatura. Desfazer o último movimento volta ao previsto (`reopenPayment` limpa o real sem fatura).
- **Vários movimentos na mesma ocorrência** (salário pago em duas vezes): numa ocorrência já paga pelo banco e sem fatura, o movimento seguinte soma-se (`setBankPaidAmount`). Base = o real gravado ou, nas pagas antes desta versão, a soma dos movimentos ligados; o próprio movimento conta à parte porque o bank-statements só o grava como ligado depois (na mesma importação os anteriores ainda não estão gravados). Desligar um movimento com outros ligados mantém-na paga com a soma dos que ficam e passa a nota para um deles. Paga à mão → continua «já paga» (o movimento fica como comprovativo).
- **«Exige fatura» segue o contrato.** Mudar o contrato passa a regra para as ocorrências em aberto e sem fatura (`syncRequireInvoice`, no `UpdateRecurrenceUseCase`); o pagamento pelo banco também a acerta antes de decidir (ocorrências criadas antes da mudança — a renda ficou «à espera de fatura» depois de o contrato deixar de exigir).
- Renda paga fora do prazo: o pagamento é da fatura que paga (a de 3/12 é a fatura de outubro) — associa-se no novo ecrã pela ocorrência desse mês («Fatura», faturas do fornecedor de qualquer mês).

## Como testar

- Domínio/use cases: `npx jest --testPathPattern="payable-recurrences" --no-coverage` (rápido, sem banco).
- Todos os módulos financeiros: `npx jest --testPathPattern="payable-recurrences|payable-entries" --no-coverage`.
- Adapters Supabase: requerem instância real — testar manualmente contra ambiente de desenvolvimento.

**Cobertura atual:** 22 suites, 230 testes, 0 falhos. Todos os use cases cobertos, incluindo `GetMonthlySummaryUseCase` e `ListOccurrencesForPeriodUseCase`. Inclui testes de enriquecimento `linkedBankMovements`/`paidAmountCents`/`displayState` via `FakeBankMovementLinkReadAdapter`/`FakeInvoiceAllocatedAmountReadAdapter` e testes de isolamento cross-organização (spec B2) nos fluxos de leitura/escrita por id.

---

## Pontos de atenção / dívidas conhecidas

- **Documento com faturas de recorrências diferentes:** se a água e os resíduos tiverem
  recorrências próprias, o documento dá duas sugestões em vez de associação automática (D15).
- **Bucket único para dois níveis:** `recurrence-documents` armazena tanto documentos
  base de recorrências como documentos de ocorrências. Se no futuro for necessário
  controlo de acesso diferenciado, poderá ser necessário separar em dois buckets.
- **Criação automática de conta a pagar (D4/`autoCreatePayable`) não está implementada** em
  `GenerateOccurrenceUseCase`. O `PayableEntryWritePort`/`SupabasePayableEntryWriteAdapter`, que
  nunca chegaram a ser ligados, foram removidos na F6b-1 (2026-12-12); se for preciso, usar a porta
  de entrada do módulo payable-entries.

### Movimentos ligados pela tabela de ligações (2026-12-11, ADR-0051)

A leitura dos movimentos das ocorrências (desde a F6b-5 `SupabaseRecurrenceBankReadAdapter` do bank-statements) lê `bank_movement_entity_links` (`entity_type = recurrence_occurrence`) e depois os movimentos, em vez de `bank_movements.matched_entity_*`. Precisa da migração `20261231200000_bank_links_recurrence_occurrence` (que reconstrói as ligações antigas).
