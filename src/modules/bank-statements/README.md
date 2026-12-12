# Módulo: bank-statements

> Status: ativo
> Última atualização: 2026-12-07 (`GetStatementCoveragePort` — cobertura dos extratos por conta numa janela de dias, para o aviso de mês incompleto do `cash-flow`; `monthCoverage` passa a delegar em `rangeCoverage`). Antes: 2026-10-27 (nomes das entradas de vendas e `restaurantSale` para a conferência Vendus × banco). Antes: 2026-10-26 (sugestões só com nome e valor, ≥ 90%; «Movimentos recorrentes» — regras de conciliação automática por conta, aplicadas na importação e aos meses já importados; ver «Decisões de design»). Antes: 2026-10-26 (task «Conciliação bancária V2», fase F2: leitor do PDF «Extrato Combinado» do Millennium BCP; fase F1: estados do mês, conciliação sobre movimentos conciliáveis, fluxo de caixa mensal/anual e deduplicação pelo saldo; ver «Decisões de design»). Antes: 2026-09-30 ("Liquidação agrupada").

---

## O que é e para que serve (perspectiva de negócio)

O módulo de Conciliação Bancária permite ao gestor financeiro importar extratos bancários e verificar se cada movimento está explicado — seja por uma fatura do sistema, um comprovativo avulso, uma taxa bancária automática, uma transferência interna ou outra justificativa válida. No final, o saldo calculado pelo sistema deve bater com o saldo do extrato bancário.

**O problema que resolve:**
Sem este módulo, o gestor não tem visibilidade sobre se o saldo do banco coincide com o registado no sistema, nem sabe quais saídas ficaram sem justificativa, expostas a risco ou simplesmente esquecidas.

**O fluxo do ponto de vista do negócio:**

```
Gestor Financeiro
────────────────────────────────────────────────────────────
1. Entra na conta bancária → vê o resumo do ano (entradas, saídas, resultado,
   meses importados, conciliação) e 12 cartões de mês
2. Cada cartão mostra o estado do mês (Sem extrato / Importado / Parcial /
   Conciliado), movimentos, entradas, saídas, resultado e — só com extrato —
   a % de conciliação (resolvidos / conciliáveis)
3. Importa extrato (CSV ou XLSX) de qualquer mês ou período:
   - Sistema detecta banco, conta, período, saldos e movimentos
   - Movimentos duplicados (já importados) são ignorados automaticamente
   - Pode importar extratos com datas sobrepostas sem criar duplicados
4. Clica num mês → vista de dia a dia com todos os movimentos desse mês,
   agrupados por data de lançamento
5. Clica num movimento para conciliar ou classificar:
   - Se já resolvido → painel mostra resumo da classificação actual
     (faturas/contratos associados, tipo de justificação, fornecedor, centro de custo)
     com opções:
     • "Alterar classificação" — re-abre o formulário para corrigir
     • "Anular conciliação" (se ligado a faturas) — remove todas as ligações e repõe
       o movimento como pendente; o estado de cada fatura afectada é recalculado
       automaticamente (pode regredir de "Conciliada" para "Parcialmente conciliada")
     • "Anular justificação" (se justificado sem fatura) — repõe o movimento como
       pendente sem alterar nenhuma fatura; permite corrigir erros de classificação
   - Se pendente → formulário com duas tabs:
     a. "Justificar com fatura" — selecciona uma ou mais faturas/contas a pagar e
        indica quanto deste movimento paga cada uma. Suporta pagamentos parciais,
        pagamentos agrupados e pagamentos faseados. Só aparecem entidades com
        saldo em aberto (faturas já totalmente pagas não figuram na lista).
     b. "Justificar despesa" — escolhe o tipo de despesa e preenche os campos:
        • Comprovativo / recibo pontual — sobe o ficheiro PDF ou imagem
        • Taxa bancária automática — regista sem documento
        • Contrato recorrente — escolhe a recorrência e a ocorrência do mês da lista
          de compromissos periódicos; a ocorrência fica marcada como "Banco" na lista
          de recorrências, confirmando que o pagamento bancário foi identificado
        • Transferência interna — preenche só as notas
        • Empréstimo / financiamento — regista com centro de custo
   - Após conciliar: o estado de cada fatura associada é actualizado automaticamente,
     sem qualquer acção manual do gestor na lista de faturas:
     • 0 alocado → sem estado de conciliação bancária
     • parcialmente alocado → "Parcialmente conciliada"
     • totalmente alocado (dentro de tolerância de 1€) → "Conciliada"
6. Movimentos não justificados ficam destacados como "Saída não justificada"
7. Movimentos com entidades associadas mas com diferença de montante > 1€
   ficam como "Conciliação parcial" — visíveis numa tab dedicada para revisão
8. Quando saldo fecha (diff = 0) e sem pendências de alto risco → fecha conciliação
9. Na lista de faturas, o gestor vê o estado de conciliação bancária de cada fatura.
   No detalhe de uma fatura conciliada (total ou parcialmente), o painel mostra
   os movimentos bancários que a pagaram: data de lançamento, descrição e valor
   alocado de cada movimento — útil para rastrear pagamentos faseados.
```

**Conceitos-chave para o negócio:**

- **Extrato bancário** — ficheiro CSV/XLSX exportado do banco com os movimentos de um período.
- **Conciliação** — processo de verificar que cada movimento bancário tem uma explicação válida no sistema.
- **Conciliação multi-entidade** — um único pagamento bancário pode cobrir várias faturas em simultâneo (ex: pagamento agregado ao mesmo fornecedor). O gestor selecciona cada fatura e indica quanto deste pagamento lhe corresponde; o sistema valida que a soma não excede o valor do movimento e que cada fatura não fica a receber mais do que o seu saldo em aberto. Também suporta o inverso: a mesma fatura paga por vários movimentos em momentos diferentes (pagamento faseado).
- **Conciliação parcial** — movimento já associado a entidades, mas com diferença de montante superior a 1€. Sinaliza que algo ficou por explicar: pode faltar uma fatura, ou o pagamento incluiu uma taxa não registada.
- **Saldo calculado** — saldo que o sistema computa somando/subtraindo os movimentos; deve coincidir com o saldo final do extrato.
- **Justificado** — estado de um débito que foi explicado manualmente sem necessitar de fatura formal: pode ser um comprovativo de compra, uma taxa bancária automática, o pagamento de um contrato recorrente ou um empréstimo. Distingue-se de "Conciliado com fatura" porque não existe um documento formal no sistema — apenas a evidência de que o gestor reconheceu e classificou o movimento. O movimento sai da lista de pendentes e conta como resolvido para efeitos de progresso de conciliação.
- **Saída não justificada** — débito sem fatura, sem regra, sem contrato e sem explicação manual.
- **Regra automática** — padrão de texto na descrição bancária que classifica automaticamente futuros movimentos similares (ex: "COM.MAN.CONTA" → taxa bancária).
- **Sugestão** — correspondência provável que o sistema encontrou entre um movimento e uma fatura/conta a pagar; pendente de confirmação pelo gestor. O sistema aprende com conciliações exactas passadas para melhorar as sugestões futuras. Na vista de mês, a aba "Sugestões" mostra também um segundo tipo: quando a descrição de um movimento pendente coincide com a de um movimento de um mês anterior já classificado sem fatura (ex: um salário pago sempre com a mesma descrição), o sistema propõe repetir essa classificação — o gestor confirma com um clique em vez de preencher o formulário de novo.
- **Comprovativo** — ficheiro (PDF ou imagem) que justifica uma despesa sem fatura no sistema (ex: recibo de uma compra pontual, taxa bancária manual).
- **Centro de custo** — classificação interna da despesa (grupo + categoria) para efeitos de DRE e cashflow; obrigatório em todos os tipos de justificação que não sejam transferências internas.
- **IVA** — registado como taxa percentual + indicador de inclusão no valor (incluído/excluído/isento); os relatórios financeiros usam esta informação para calcular o valor líquido da despesa.
- **Saldo em aberto** — o que falta pagar de uma fatura ou conta a pagar, depois de descontar o que outros movimentos bancários já lhe alocaram. Se uma fatura de 1.000 € tiver um pagamento parcial de 600 € registado noutro movimento, o saldo em aberto é 400 €. O sistema apresenta sempre este valor atualizado ao gestor, para que saiba exatamente quanto pode ainda imputar a essa fatura.
- **Conciliação faseada** — pagamento de uma única fatura distribuído por vários movimentos bancários em momentos diferentes (ex: adiantamento de 30% em Julho e restante em Agosto). Cada movimento é conciliado separadamente, indicando quanto paga desta fatura; o sistema soma todas as alocações para calcular o saldo em aberto e o estado da fatura.
- **Estado de conciliação da fatura** — classificação automática do grau de cobertura bancária de uma fatura: sem estado (nenhum movimento alocado), "Parcialmente conciliada" (parte do valor está coberta por movimentos bancários) ou "Conciliada" (total coberto, dentro de tolerância de 1 cêntimo, em valor absoluto — as notas de crédito têm total negativo; `domain/services/invoice-coverage.service.ts`). Sem nenhum movimento: `none` se a fatura está por pagar, `pending_reconciliation` (a confirmar no banco) se foi paga à mão — o pagamento feito pelo banco é desfeito antes de se decidir. O estado é recalculado pelo sistema sempre que um movimento é conciliado ou a conciliação é anulada — o gestor nunca precisa de o actualizar manualmente.
- **Anular conciliação / Anular justificação** — acção que desfaz a conciliação ou a justificação de um movimento: remove todas as ligações (se existirem) e repõe o movimento como pendente ("Saída não justificada"). Para movimentos conciliados com faturas, recalcula o estado de conciliação de cada fatura afectada. Permite corrigir erros de classificação sem perda de dados.
- **Calendário mensal** — a visão principal de uma conta bancária: um cartão por mês do ano (sempre os 12), com o estado do extrato, o fluxo de caixa e a conciliação. O gestor navega pelo calendário para perceber rapidamente que meses estão completos e quais precisam de atenção.
- **Mês com extrato** — há um extrato importado cujo período toca o mês, ou movimentos importados nele. Sem extrato o mês é «Sem extrato»: sem percentagem nem valores.
- **Movimento conciliável** — todos os importados exceto os créditos aceites automaticamente na importação (`conciliado_sem_fatura` sem justificação nem documento). É a base da % de conciliação.
- **Slot de dia** — agrupamento de todos os movimentos de uma conta numa data de lançamento específica, independentemente do extrato de que vieram. Permite conciliar dia a dia mesmo que tenham sido importados extratos sobrepostos (ex: extrato de 1–17 e extrato de 15–30 do mesmo mês — os dias 15–17 aparecem num único slot sem duplicados).

---

## Propósito técnico

Importa, persiste e reconcilia movimentos bancários contra entidades do sistema financeiro (faturas, contas a pagar), suportando ligação de um movimento a múltiplas entidades. Também suporta classificação manual enriquecida com centro de custo, fornecedor, IVA e upload de comprovativo. Não é responsabilidade deste módulo: contabilidade fiscal formal, SAF-T, integração bancária automática via API.

## Conceitos do domínio

### Entidades

**BankStatementImport**
Cabeçalho do extrato: banco, conta, período, saldo inicial/final do extrato, saldo calculado pelo sistema, diferença de saldo, progresso da conciliação e status.

Invariante: `close()` rejeita se `balanceDifference !== 0`.

**BankMovement**
Cada linha do extrato. Armazena valor absoluto (cents) + `movementType` (debit/credit) para determinar direção. Status inicial: débitos → `saida_nao_justificada`; créditos → `conciliado_sem_fatura` (auto-resolvidos).

`bankAccountId` — FK opcional para `bank_accounts.id`. Preenchido no import quando a conta é conhecida (via auto-link por IBAN ou injecção directa). Permite queries de calendário directamente sobre `bank_movements` sem passar pelo import header.

Campos de classificação manual (todos opcionais no domínio):
- `costCenterGroupId` / `costCenterCategoryId` — centro de custo da despesa
- `supplierId` — fornecedor associado (cross-module, sem FK hard no domínio)
- `vatRate` — taxa de IVA em percentagem (ex: 23)
- `vatIncluded` — `true` se o `amount` já inclui IVA; `false` se é valor base; `null` se isento/não aplicável
- `documentUrl` — URL pública do comprovativo no Supabase Storage
- `reconciliationAmountDiff` — diferença em cêntimos entre `amount` e a soma dos `entityLinks` associados. `null` quando não aplicável (conciliação exacta ou movimento por classificar).

Risco inicial para débitos: `< 50€ → low`, `>= 50€ → medium`, `>= 500€ → high`, `>= 5000€ → critical`.

Métodos de domínio relevantes:
- `classify(opts)` — classificação manual com justificação livre.
- `multiReconcile(amountDiff)` — conciliação contra uma ou mais entidades. Se `|amountDiff| ≤ PARTIAL_TOLERANCE_CENTS (100 cts)` → `conciliado_com_fatura`; caso contrário → `conciliado_parcial`. Limpa `matchedEntityId/Type` (a ligação detalha via `BankMovementEntityLink`).
- `unreconcile()` — cancela a conciliação: repõe o estado do movimento para o valor inicial (`saida_nao_justificada` para débitos, `conciliado_sem_fatura` para créditos), limpa `justificationType`, `reconciliationAmountDiff`, `matchedEntityType/Id` e `confidenceScore`.
- `markAsSuggestion(...)` — marca como sugestão pendente de confirmação.
- `ignore(reason)` — exclui com motivo obrigatório.

**BankMovementEntityLink**
Registo de ligação individual entre um `BankMovement` e uma entidade do sistema (fatura ou conta a pagar) no contexto de uma conciliação. Cada conciliação pode ter um ou mais links, e a mesma entidade pode ter links de vários movimentos diferentes (pagamento faseado). Guardado na tabela `bank_movement_entity_links`.

Campos:
- `movementId` — FK para `bank_movements`
- `entityType` — `"invoice"` ou `"payable_entry"`
- `entityId` — ID da entidade no sistema
- `amountCents` — total da entidade no momento da conciliação (snapshot histórico imutável)
- `allocatedAmountCents` — porção do `amount` do movimento atribuída a esta entidade; `<= amountCents` e `<= saldo em aberto` no momento da conciliação
- `entityLabel` — label legível, ex: `"Galp Energia — FT 2026/42"`

Ao re-conciliar um movimento, os links anteriores são apagados e substituídos pelos novos. O cálculo do saldo em aberto de cada entidade factora de volta as alocações saintes do próprio movimento, evitando falsos erros de over-allocation.

**BankReconciliationRule**
Regra de matching automático por `descriptionContains` (case-insensitive). Ao fazer match, classifica o movimento com o `justificationType` e `riskLevel` da regra.

### Serviços de domínio

- `ReconciliationCalculatorService` — computa `calculatedClosingBalance`, `reconciliationProgress` e contagem por status a partir de uma lista de movimentos.
- `AutoMatchingService` — aplica regras a movimentos (lógica pura, sem I/O).

### Deduplicação

Hash SHA-256 de `accountNumber + bookingDate + description + amount + movementType` por linha. Movimentos repetidos numa reimportação são ignorados silenciosamente — verificados contra a BD (`existsByHash`) **e** contra os hashes já vistos dentro do próprio ficheiro sendo importado (`seenHashes`, em `ImportBankStatementUseCase`). Este segundo caso (duas linhas do mesmo ficheiro com hash igual — ex: dois movimentos com o mesmo valor, descrição e dia) só é coberto pelo `existsByHash` depois de cada linha ser gravada uma a uma; como o import grava tudo em `saveBulk` no fim, sem a checagem intra-lote as duas linhas passavam as duas e o insert em lote rebentava a constraint UNIQUE `(org_id, deduplication_hash)`. `SupabaseBankMovementRepository.saveBulk` também apanha essa violação defensivamente (corrida entre `existsByHash` e o insert, ex: duplo clique) e traduz para `DuplicateMovementError` → 409, em vez de expor o erro cru do Postgres.

### Estados de conciliação

| Estado | Conta como resolvido? | Quando ocorre |
|---|---|---|
| `conciliado_com_fatura` | Sim | Ligado a fatura/payable(s) com diferença ≤ 1€ |
| `conciliado_parcial` | **Não** | Ligado a entidades mas com diferença de montante > 1€ |
| `conciliado_sem_fatura` | Sim | Crédito auto-resolvido no import (entradas bancárias) |
| `justificado` | Sim | Justificado manualmente sem fatura: comprovativo, taxa bancária, contrato recorrente, empréstimo |
| `transferencia_interna` | Sim | Classificado como transferência entre contas |
| `ignorado_com_motivo` | Sim | Excluído da conciliação com razão registada |
| `sugestao` | Não | Correspondência automática pendente de revisão |
| `pendente_de_documento` | Não | Classificado mas sem comprovativo obrigatório |
| `saida_nao_justificada` | Não | Débito sem qualquer justificativa (estado inicial) |
| `divergente` | Não | Valor não bate com a entidade ligada |

`conciliado_parcial` é um estado de atenção: as entidades são conhecidas mas os montantes não fecham. O gestor deve investigar a diferença e re-conciliar ou justificar o remanescente.

`justificado` vs `conciliado_sem_fatura`: `conciliado_sem_fatura` aplica-se apenas a créditos auto-resolvidos no import. `justificado` aplica-se a débitos justificados manualmente no drawer — mesmo conceito semântico de "resolvido sem entidade ligada", mas com label distinto para clareza no UI.

### Tipos de justificação

| Tipo | Tab no drawer | Estado resultante | Campos obrigatórios |
|---|---|---|---|
| `fatura` | Justificar com fatura | `conciliado_com_fatura` / `conciliado_parcial` | entidade ligada (invoice/payable) |
| `recibo_comprovativo` | Justificar despesa | `justificado` | centro de custo |
| `despesa_bancaria_automatica` | Justificar despesa | `justificado` | centro de custo |
| `contrato_recorrencia` | Justificar despesa | `justificado` | ocorrência de recorrência vinculada |
| `transferencia_interna` | Justificar despesa | `transferencia_interna` | — |
| `emprestimo_financiamento` | Justificar despesa | `justificado` | centro de custo |
| `sem_justificativa` | Justificar despesa | `saida_nao_justificada` | notas |

---

## Isolamento por organização (spec B2)

Este módulo foi convertido para a spec B2 (`.scratch/scoped-access/spec.md`,
D2/D7, ADR-0008), ticket 09 — o segundo maior módulo por número de sites
(40 sites de query, 22 use cases, 13 adapters de saída). Segue o house
style definido pelo piloto (`bank-accounts`, ticket 02 — ver o README
desse módulo para a explicação completa das decisões):

- **Output ports**: `organizationId: OrganizationId` é sempre o primeiro
  parâmetro, separado, em todos os métodos.
- **Input ports (use cases)**: `organizationId` viaja como campo dentro do
  objecto de comando/query que o `execute()` já recebia. Ports que antes
  recebiam um primitivo isolado ou nada (`execute(statementImportId)`,
  `execute(id, filter?)`, `execute()`) passaram a receber um objecto
  nomeado `<Verbo><Entidade>Command`/`Query` com esse campo — ver a lista
  completa abaixo.
- **Controller**: lê de `req.auth!.orgId` e coloca-o em cada comando/query.
- **Adapters**: recebem o `ScopedQueryFactory` (`createScopedQuery`) no
  construtor em vez de um `SupabaseClient`, e chamam
  `this.scopedQuery(organizationId).table(...)` por operação.
- **Domínio**: as entities (`BankMovement`, `BankStatementImport`,
  `BankReconciliationRule`) não ganharam um campo `organizationId` — é uma
  preocupação de acesso/query, não um invariante de negócio.

**`DocumentStoragePort`**: `store(buffer, filename, mimeType, organizationId)`
ganhou `organizationId` como **último** parâmetro, não o primeiro (ADR-0015,
ticket 03 de `kiosk-pin-storage-prefix`). `bank-statement-documents` não
optou por prefixação de caminho (ADR-0015 DB4 — deliberadamente deixado fora
deste bucket), pelo que o wrapper recebe a organização sem que o caminho
mude; objectos já existentes continuam nos caminhos sem prefixo (ADR-0015
DB2). O adapter usa o wrapper partilhado `objectStorage`
(`src/infra/scoped-db/object-storage.ts`) em vez de guardar um
`SupabaseClient` próprio — exigido pela regra de import do D10 (só a pasta
do helper pode importar o cliente Supabase).

**Embeds não filtrados (D16)**: `SupabaseOccurrenceBankMatchReadAdapter` (desde a F6b-4 no módulo payable-recurrences) faz um
join embutido a `recurring_contracts` que não leva o predicado de
organização — só a tabela de topo (`recurring_occurrences`) é filtrada pelo
helper. Isto é um gap pré-existente e aceite (D16: "B2 fecha os hazards que
B2 cria; os pré-existentes ficam atrás do gate"), não corrigido por este
ticket.

**Ponte cross-módulo resolvida**: `BankAccountReadPort` (leitura de
`bank_accounts` para auto-link no import) é satisfeita directamente pelo
`SupabaseBankAccountRepository` de `bank-accounts`, injectado via
`createBankStatementsModule(bankAccountRead)` — agora um parâmetro
obrigatório, não opcional. O antigo adapter local
`SupabaseBankAccountReadAdapter` (que consultava `bank_accounts`
directamente com um `SupabaseClient` sem escopo) foi eliminado — este
módulo não guarda nenhum `SupabaseClient`. Ver o README de `bank-accounts`,
secção "Cross-módulo", para o outro lado desta ligação.

---

## Ports

### Entrada (use cases)

- `InvoicePaymentLinksUseCase` (`InvoicePaymentLinksPort`, `createInvoicePaymentLinks()` para a financial-base) — pagamentos reais das faturas (ligações + data do movimento) para o extrato do fornecedor (F6b-8).
- `AccountStatementsCountUseCase` (`AccountStatementsCountPort`, `createAccountStatementsCount()` para o bank-accounts) — extratos importados de uma conta, para não apagar contas com extratos (F6b-8).
- `InvoiceBankAccessUseCase` (`InvoiceBankAccessPort`, `createInvoiceBankAccess()` para o módulo invoices e o job de conferência) — movimentos ligados a uma fatura, limpeza das ligações quando a fatura é apagada (apaga e recalcula o estado dos movimentos) ou renumerada, e soma com sinal do valor ligado a cada fatura/conta a pagar (F6b-6).
- `RecurrenceBankReadUseCase` (`RecurrenceBankReadPort`, `createRecurrenceBankRead()` para o payable-recurrences) — movimentos associados a cada ocorrência (ligações `recurrence_occurrence`) e soma com sinal do valor ligado às faturas (F6b-5).
- `MovementFinanceReadUseCase` (`BankMovementFinanceReadPort`, `domain/ports/in/finance-read.port.ts`; devolvido como `movementFinanceRead` para o cash-flow) — débitos com ligações, créditos, valor já ligado a cada fatura e movimentos do último dia de uma conta (saldo). F6b-3.
Todos os ports abaixo recebem `organizationId: OrganizationId` — nos que já
tomavam um objecto, é mais um campo; nos que tomavam um primitivo isolado
ou nada, o `execute()` passou a tomar um objecto nomeado.

- `ImportBankStatementPort` — importa CSV/XLSX; cria o import header e os movimentos em bulk; deduplica por hash. `ImportBankStatementCommand` inclui `organizationId`.
- `ListBankStatementsPort` — lista imports com filtros opcionais. `ListBankStatementsQuery = { organizationId, ...filtros opcionais }` (antes `execute(filter?)`).
- `GetBankStatementPort` — devolve detalhe do import + movimentos (com filtros) + stats ao vivo. Cada movimento inclui `entityLinks[]` carregados em bulk (uma query para todos os movimentos). O campo `balanceAfter` de cada movimento é **calculado dinamicamente** a partir do `openingBalance` do extrato + soma acumulada dos movimentos em ordem cronológica — não lido do valor raw guardado em DB. Isto garante que edições ao saldo inicial se reflectem imediatamente na coluna "Saldo após". `GetBankStatementQuery = { organizationId, id, filter? }` (antes `execute(id, filter?)`).
- `ReconcileMovementPort` — vincula um movimento a uma ou mais faturas/contas a pagar com alocação explícita por entidade. Validações: (1) `allocatedAmountCents > 0` por link; (2) `sum(allocatedAmountCents) ≤ movement.amount`; (3) por entidade, `allocatedAmountCents ≤ saldo em aberto` (total da entidade − alocações existentes de outros movimentos + alocações saintes do próprio movimento para re-conciliação). Determina o status: `conciliado_com_fatura` se `|diff| ≤ 1€`, `conciliado_parcial` caso contrário. Guarda learning hint apenas para conciliações de entidade única com match exacto de montante, com o fornecedor gravado na entidade e nunca para descrições genéricas (`isGenericDescriptionKey`). `ReconcileMovementCommand` inclui `organizationId`.
- `ClassifyMovementPort` — classificação manual com suporte a `costCenterGroupId`, `costCenterCategoryId`, `supplierId`, `vatRate`, `vatIncluded` e `documentUrl`. `ClassifyMovementCommand` inclui `organizationId`.
- `UploadMovementDocumentPort` — faz upload de ficheiro para Supabase Storage e devolve a URL pública; o movimento em si não é alterado (a URL é passada no classify subsequente). `UploadMovementDocumentCommand` inclui `organizationId`, agora também passado ao `DocumentStoragePort` (ver "Isolamento por organização" acima).
- `ApplyAutoRulesPort` — aplica todas as regras ativas aos movimentos não resolvidos de um import. `ApplyAutoRulesCommand = { organizationId, statementImportId }` (antes `execute(statementImportId)`).
- `SuggestMatchesPort` — gera sugestões de correspondência por valor + data + nome do fornecedor. `SuggestMatchesQuery = { organizationId, statementImportId }` (antes `execute(statementImportId)`).
- `FindMovementCandidatesPort` — devolve candidatos pontuados (fatura + conta a pagar) para um movimento específico; usado pelo drawer de classificação. Cada candidato inclui `openBalanceCents` (saldo em aberto da entidade). **Filtro por saldo:** entidades com `openBalanceCents = 0` (totalmente alocadas a outros movimentos) são excluídas; entidades com alocação parcial são incluídas com o saldo residual. Payable entries associadas a uma fatura que já aparece na lista de candidatos são omitidas (evita dupla contagem). `FindMovementCandidatesQuery = { organizationId, movementId }` (antes `execute(movementId)`).
- `SuggestInvoicePaymentsPort` — «Possíveis pagamentos no banco» a partir da fatura (só leitura). Recebe ids de faturas e devolve, por fatura, até 3 débitos sem documento que podem ser o pagamento. Só considera faturas com **mais de 30 dias de atraso** e saldo em aberto e, desde a F4 do Financeiro interligado, as **«Paga · a confirmar no banco»** (regra `awaitsBankConfirmation` do kernel; a data do pagamento entra como data candidata). `SuggestInvoicePaymentsQuery = { organizationId, invoiceIds, today }`.
- `ListPendingBankConfirmationsPort` — F4 (D3/D4): faturas pagas à mão pela conta da empresa que o extrato ainda não confirmou, cada uma com `state` (`movement_found` | `no_movement_in_statement` | `waiting_statement`) e as sugestões (as mesmas de `SuggestInvoicePaymentsPort`). Só leitura; confirmar = conciliar.
- `CreateReconciliationRulePort` — cria regra automática. `CreateReconciliationRuleCommand` inclui `organizationId`.
- `ListReconciliationRulesPort` — lista regras. `ListReconciliationRulesQuery = { organizationId, activeOnly? }` (antes `execute(activeOnly?)`).
- `DeleteReconciliationRulePort` — remove regra. `DeleteReconciliationRuleCommand = { organizationId, id }` (antes `execute(id)`).
- `CloseStatementPort` — fecha conciliação (valida balance diff = 0 e ausência de movimentos bloqueantes de alto risco). `CloseStatementCommand = { organizationId, statementImportId }` (antes `execute(statementImportId)`).
- `DeleteBankStatementPort` — elimina import e movimentos (CASCADE). `DeleteBankStatementCommand = { organizationId, statementImportId }` (antes `execute(statementImportId)`).
- `UpdateStatementBalancesPort` — corrige saldo inicial/final manualmente. `UpdateStatementBalancesCommand = { organizationId, statementImportId, openingBalance, closingBalance }` (antes `execute(statementImportId, openingBalance, closingBalance)`).
- `LinkStatementToAccountPort` — associa manualmente um import a uma conta cadastrada (usado quando o auto-link falhou na importação). `LinkStatementToAccountCommand = { organizationId, statementImportId, bankAccountId }` (antes `execute(statementImportId, bankAccountId)`).
- `GetAccountCalendarPort` — agrega os movimentos de uma conta por mês para um dado ano; devolve `AccountMonthStat[]`. Para o ano corrente devolve apenas os meses até ao mês actual. `GetAccountCalendarQuery` inclui `organizationId`.
  - **`salesReconciledPercent`** (créditos resolvidos / total de créditos do mês) e **`expensesReconciledPercent`** (débitos resolvidos / total de débitos do mês) — calculados separadamente (set/2026) porque créditos e débitos têm dinâmicas de conciliação muito diferentes: um crédito fica `conciliado_sem_fatura` automaticamente na importação (`BankMovement.create`), por isso `salesReconciledPercent` hoje é quase sempre 100% — é um sinal informativo de que a conciliação de vendas é automática, não um indicador de trabalho pendente. `expensesReconciledPercent` é o sinal real: a % de despesas que ainda precisam de classificação manual. Ambos usam `resolvedPercent()`, que devolve 100 quando o total é zero (nada para conciliar = trivialmente "feito"), evitando `NaN` num mês sem créditos ou sem débitos.
  - **`totalCreditCents`/`totalDebitCents`/`balanceCents`** — somas do mês (`balanceCents = totalCreditCents - totalDebitCents`), para a UI mostrar o saldo do mês a verde/vermelho sem ter de somar os movimentos ela própria.
  - Os campos antigos `totalDays`/`coveredDays`/`coveragePercent`/`reconciliationPercent` foram removidos (não tinham nenhum outro consumidor além do `MonthCard` do calendário, que passou a mostrar as duas percentagens acima e a contagem `reconciledMovements`/`totalMovements` em vez de "dias cobertos/total de dias").
- `GetAccountMonthDetailPort` — devolve os movimentos de uma conta num mês específico agrupados por dia (`DaySlot[]`), com totais de débito/crédito e contagem de resolvidos por dia. Os entity links são carregados em bulk. `GetAccountMonthDetailQuery` inclui `organizationId`.
- `UnreconcileMovementPort` — cancela a conciliação de um movimento: remove todos os `BankMovementEntityLink` do movimento, repõe o estado do movimento via `BankMovement.unreconcile()`, e recomputa o `reconciliation_status` de cada fatura afectada (pode passar a `none`, `partially_reconciled` ou `reconciled` consoante as alocações remanescentes de outros movimentos). `UnreconcileMovementCommand = { organizationId, movementId }` (antes `execute(movementId)`).
- `GetMovementsLinkedToInvoicePort` — dado um `invoiceId`, devolve todos os movimentos bancários que têm links para essa fatura (`InvoiceLinkedMovement[]`), com data, descrição, montante alocado e tipo de movimento. Usado pelo drawer de detalhe da fatura para mostrar o histórico de pagamentos conciliados. `GetMovementsLinkedToInvoiceQuery = { organizationId, invoiceId }` (antes `execute(invoiceId)`).
- `GetInvoiceOpenBalancesPort` — recebe uma lista de IDs de faturas e devolve `Record<invoiceId, openBalanceCents>` (saldo em aberto de cada uma). Usado no drawer de conciliação para mostrar o saldo real em faturas pesquisadas manualmente que não estejam na lista de auto-sugestões. `GetInvoiceOpenBalancesQuery = { organizationId, invoiceIds }` (antes `execute(invoiceIds)`).
- `SearchOccurrenceCandidatesPort` — dado um movimento, retorna ocorrências de recorrências candidatas a ser justificadas (`OccurrenceMatchCandidate[]`), com filtros opcionais por texto (`q`), período (`dateFrom`/`dateTo`) e limite. Exclui ocorrências canceladas. Usado pelo drawer "Justificar despesa" quando o tipo é `contrato_recorrencia`. `SearchOccurrenceCandidatesQuery` inclui `organizationId`.
- **`GetGroupedSettlementSuggestionsPort`** — "Liquidação agrupada": tenta primeiro um match simples 1:1 (reaproveitando `FindMovementCandidatesPort`); se não houver, identifica o fornecedor (hint → candidato de topo → nome do fornecedor na descrição, sem aprendizagem nova — ver "Bug corrigido" na secção "Liquidação agrupada") e procura combinações de soma exacta entre as faturas/NC em aberto desse fornecedor, na mesma moeda, datadas até à data do movimento. Devolve também o pool elegível completo (para pesquisa manual multi-seleção) — nunca inclui documentos já totalmente liquidados. Só de leitura, tal como `GetMonthlySuggestionsPort`. `GetGroupedSettlementSuggestionsQuery = { organizationId, movementId }`.
- **Documento de pagamento (2026-10-26, ADR-0041):** antes da procura por fornecedor, `GetGroupedSettlementSuggestionsUseCase` procura faturas com o mesmo `payment_group_id` (emitentes diferentes, ex.: águas + resíduos) cuja soma em aberto — sem as alocações deste movimento — é exatamente o valor do movimento, até 45 dias para cada lado; todas têm de estar em aberto. Devolve-as como `primaryCombination` com `paymentGroupId` (confirmação pelo mesmo `ConfirmGroupedSettlementPort`). O 1:1 exato continua a ter prioridade. `InvoiceMatchReadPort.findPaymentGroupDocuments`.
- **`ConfirmGroupedSettlementPort`** — confirma atomicamente a liquidação de um movimento contra N documentos (faturas + notas de crédito). Delega toda a atomicidade/revalidação/idempotência ao `GroupedSettlementWritePort` (RPC) — ver secção "Liquidação agrupada" abaixo. `ConfirmGroupedSettlementCommand = { organizationId, movementId, entityLinks }`.
- **`GetMonthlySuggestionsPort`** — sugestões para a aba "Sugestões" da vista de mês: para cada movimento pendente (`!isResolved`) do mês pedido, tenta (1) um match de fatura/conta a pagar reaproveitando o próprio `FindMovementCandidatesPort` (mesmo motor usado no drawer, chamado uma vez por movimento pendente, em paralelo) e, só quando não há match de entidade, (2) verifica se a descrição normalizada (`normalizeBankDescription`) coincide com a de um movimento **anterior** da mesma conta que tenha sido classificado sem fatura (`justificationType` definido e `matchedEntityType === null` — exclui créditos auto-resolvidos e movimentos ligados a fatura/ocorrência); se sim, propõe repetir essa classificação (tipo, centro de custo, fornecedor, notas, IVA). Quando há mais de uma ocorrência histórica com a mesma descrição, usa a mais recente. Não escreve nada na BD nem muta o `reconciliationStatus` do movimento (ao contrário de `SuggestMatchesUseCase`) — é só leitura; aplicar uma sugestão passa pelos endpoints normais de `reconcile`/`classify`. `GetMonthlySuggestionsQuery = { organizationId, bankAccountId, year, month }`.
- **`DescribeMovementPort`** (2026-10-26) — descrição legível e tipo de um movimento (`normalizeMovement`), puro, sem organização; nas liquidações das plataformas de entrega devolve também `platform` (`uber_eats`, `glovo`, `bolt_food`), usado pela DRE do `cash-flow`; nas vendas do restaurante devolve `restaurantSale` (`card` = crédito TPA ou Unicre, `cash` = depósito), usado pela conferência de vendas do `cash-flow`. Nomes das entradas de vendas (decisão do utilizador, 2026-10-27): «Venda plataforma Uber/Glovo/Bolt», «Venda restaurante cartão (terminal …)», «Venda restaurante dinheiro (depósito…)». Não é exposto por HTTP: o composition root devolve-o (`describeMovement`) para o módulo `cash-flow` agrupar as saídas sem categoria pelo tipo genérico do banco.
- **`GetStatementCoveragePort`** (2026-12-07, spec `.scratch/aviso-mes-incompleto/spec.md`) — cobertura dos extratos por conta numa janela `[from, to]` (`YYYY-MM-DD`, inclusive): por conta `bankId`, `status` `complete | partial | missing`, `coveredDays`/`totalDays`, `missingRanges` (intervalos seguidos em falta) e `lastCoveredDate`; `complete` quando todas as contas consideradas estão completas. Contas: todas as ativas, de todos os tipos (conta e cartão); inativas só com extrato ou movimentos na janela. Um dia conta como coberto se estiver no período de algum extrato da conta **ou** tiver movimentos importados (importações antigas sem período fiável). Janela vazia (`from > to`) → completo, sem contas. As incompletas vêm primeiro. Sem rota HTTP: o composition root devolve-o (`getStatementCoverage`) para o `cash-flow`.

### Saída (dependências do domínio)

Em todos os ports abaixo, `organizationId: OrganizationId` é sempre o
primeiro parâmetro do método (D2) — omitido nas listas de argumentos que
se seguem por brevidade, à excepção do `DocumentStoragePort.store`, onde é
o último (ver secção "Isolamento por organização" acima).

- `BankStatementImportRepositoryPort` — save, findById, findAll, update, delete.
- `BankMovementRepositoryPort` — `saveBulk`, `findByStatementId(statementImportId, filter?)`, `findByIds(ids)` (bulk por lista de IDs — usado em `GetMovementsLinkedToInvoiceUseCase`), `findById`, `update`, `existsByHash`, `findByAccountAndPeriod(bankAccountId, from, to)` (usado pelos use cases de calendário).
- `BankAccountReadPort` *(cross-module)* — `findByAccountNumber(raw)`, `findById(id)`; permite ao módulo tentar auto-link sem depender directamente de bank-accounts. Satisfeito directamente pelo `SupabaseBankAccountRepository` de bank-accounts, injectado — ver "Isolamento por organização" acima.
- `BankReconciliationRuleRepositoryPort` — save, findAll(activeOnly?), findById, update, delete.
- `CoverageAccountsReadPort` *(cross-module)* — `listAccounts()`: contas de todos os bancos (`id`, `bankId`, rótulo «Banco · Conta», `type`, `isActive`), para a cobertura dos extratos.
- `MovementDaysReadPort` — `listMovementDays(from, to)`: dias com movimentos por conta, sem repetidos.
- `DocumentStoragePort` — `store(buffer, filename, mimeType, organizationId)` → URL pública. `bank-statement-documents` não optou por prefixação (ADR-0015 DB4), pelo que `organizationId` passa pelo wrapper sem alterar o caminho.
- `BankMovementEntityLinkRepositoryPort` — `saveAll`, `findByMovementIds` (bulk por movimento — usado para carregar links do próprio movimento em re-conciliação), `findByEntityIds(entityType, entityIds)` (bulk por entidade — usado para calcular alocações existentes e saldo em aberto), `findAllByEntityType(entityType)` (sem filtro de ID — usado em `FindMovementCandidatesUseCase` para encontrar faturas parcialmente conciliadas por saldo em aberto), `deleteByMovementId` (para re-conciliação e anulação).
- `MovementMatchHintPort` — `findSupplierByDescription(normalizedDesc)` para sugestões; `save(normalizedDesc, supplierId)` para aprendizagem.
- `InvoiceMatchReadPort` *(cross-module)* — `findCandidates(opts)` por amount + date range (exclui faturas com `reconciliation_status = 'reconciled'`, só `document_type = 'invoice'`); `findByIds` para lookup bulk na reconciliação e cálculo de saldos em aberto. `findBySupplier(opts)` — candidatos de "Liquidação agrupada": TODOS os documentos não conciliados (`invoice` **e** `credit_note`) de um fornecedor, numa moeda, datados até à data do movimento (ver secção "Liquidação agrupada" abaixo). `InvoiceMatchCandidate` ganhou os campos `currency` e `documentType` e, na F4, `paymentChannel`/`paymentMethod`/`paymentBankAccountId` (preenchidos por `findByIds`/`findCandidates`/`findAwaitingBankConfirmation`). `findAwaitingBankConfirmation(paidFrom)` — faturas `paid`, não conciliadas, pagas a partir da data de corte (o use case aplica a regra completa).
- `PayableEntryMatchReadPort` *(cross-module)* — `findCandidates(opts)` por amount + date range; `findByIds` para lookup bulk na reconciliação.
- `InvoiceReconciliationWritePort` *(cross-module)* — `markReconciled(invoiceId, movementDate)`, `markPartiallyReconciled(invoiceId)`, `markUnreconciled(invoiceId)`; actualiza o campo `reconciliation_status` (e `status`/`paid_at` em `markReconciled`) directamente na tabela `invoices`. Invocado pelo `ReconcileMovementUseCase` e `UnreconcileMovementUseCase` após cada alteração de links.
- `OccurrenceMatchReadPort` *(cross-module)* — `search(opts)`: lê `recurring_occurrences` com join a `recurring_contracts` directamente (embed não filtrado por organização — D16); não importa código de `payable-recurrences`. `findByIds` para lookup bulk. Devolve `OccurrenceMatchCandidate[]` com campos de nome, fornecedor, período, montante e estado.
- `GroupedSettlementWritePort` *(cross-module, escrita atómica)* — `confirm(organizationId, movementId, links)`: liquida um movimento contra N documentos numa única chamada RPC transacional. Ver secção "Liquidação agrupada" abaixo para o porquê de ser um port separado de `BankMovementEntityLinkRepositoryPort`.

---

## Adapters

### Entrada

- `BankStatementController` → REST em `/api/bank-statements` (ver rotas abaixo).

### Saída

- **`SupabaseInvoicePaymentLinksAdapter`** / **`SupabaseAccountStatementsCountAdapter`** → `bank_movement_entity_links` + `bank_movements` e `bank_statement_imports` (só leitura) para a financial-base e o bank-accounts (SQL vindo de lá, F6b-8).
- **`SupabaseInvoiceBankAccessAdapter`** → `bank_movement_entity_links` + `bank_movements` (leitura; e escrita só na limpeza ao apagar/renumerar uma fatura) para as Faturas (SQL vindo do invoices, F6b-6).
- **`SupabaseRecurrenceBankReadAdapter`** → `bank_movement_entity_links` + `bank_movements` (só leitura) para as Recorrências (SQL vindo do payable-recurrences, F6b-5).
- **`SupabaseMovementFinanceReadAdapter`** → `bank_movements` + `bank_movement_entity_links` (só leitura) para o Fluxo de caixa / DRE (SQL vindo do cash-flow, F6b-3).
Todos os adapters de tabela recebem o `ScopedQueryFactory`
(`createScopedQuery`) no construtor, não um `SupabaseClient`, e chamam
`this.scopedQuery(organizationId).table(...)` por operação (D2) — 9 dos 13
adapters deste módulo. Exceções: `SupabaseBankDocumentStorageAdapter` (usa
o wrapper partilhado `objectStorage`, que recebe `organizationId` por
chamada — ADR-0015 — mas não o usa para prefixar este bucket, DB4) e os
dois parsers (`CsvStatementParser`/`XlsxStatementParser`, sem I/O nenhum).

- `SupabaseBankStatementImportRepository` → tabela `bank_statement_imports`, via `ScopedQueryFactory`.
- `SupabaseBankMovementRepository` → tabela `bank_movements` (inclui campos de classificação: cost_center_group_id, cost_center_category_id, supplier_id, vat_rate, vat_included, reconciliation_amount_diff), via `ScopedQueryFactory`.
- `SupabaseBankMovementEntityLinkRepository` → tabela `bank_movement_entity_links`, via `ScopedQueryFactory`.
- `SupabaseBankReconciliationRuleRepository` → tabela `bank_reconciliation_rules`, via `ScopedQueryFactory`.
- `SupabaseMovementMatchHintAdapter` → tabela `bank_movement_match_hints`, via `ScopedQueryFactory`.
- `SupabaseBankDocumentStorageAdapter` → Supabase Storage, bucket `bank-statement-documents`, via `objectStorage` (`src/infra/scoped-db/object-storage.ts`) — não guarda `SupabaseClient`. Recebe `organizationId` e repassa-o ao wrapper (ADR-0015), que o deixa por usar para este bucket (DB4).
- **Leituras pelos donos (F6b-4, 2026-12-12)** — `owner-match-read.adapters.ts`: `InvoiceMatchReadPort`, `PayableEntryMatchReadPort` e `OccurrenceMatchReadPort` são servidas pelas portas de entrada `InvoiceBankMatchReadPort` (invoices), `PayableBankMatchReadPort` (payable-entries, `createPayableBankMatchRead()`) e `OccurrenceBankMatchReadPort` (payable-recurrences), passadas em `matchReads` a `createBankStatementsModule`. O SQL foi movido sem alterações (ex.: `findCandidates` das faturas continua a excluir `reconciliation_status = 'reconciled'`); comparação a seco antes/depois igual byte a byte (5 organizações). Este módulo já só lê as suas próprias tabelas.
- `InvoicesReconciliationWriteAdapter` → cross-module; delega na porta `SetInvoiceReconciliationStatusPort` do módulo invoices (`invoicePayment.reconciliationStatus`, ligada em `src/server.ts`). Só o `reconciliation_status`. Desde a F6b-1 (2026-12-12) este módulo já não escreve na tabela `invoices`.
- `SupabaseGroupedSettlementWriteAdapter` → cross-module; chama o RPC `fn_reconcile_movement_grouped` via `ScopedQuery.confirmGroupedSettlement`, sem acesso directo a tabelas. Traduz `stale_document:<id>` → `StaleDocumentBalanceError` (409) e `movement_not_found` → `MovementNotFoundError` (404).
- `BankAccountsCoverageAccountsAdapter` → cross-module; delega no `ListBanksPort` do bank-accounts (porta de entrada, ligada em `src/server.ts`).
- `SupabaseMovementDaysReadAdapter` → tabela `bank_movements` (só `bank_account_id` e `booking_date`), paginado, via `ScopedQueryFactory`.
- `CsvStatementParser` → parse de ficheiro CSV (formato Millennium BCP). Sem I/O, sem organização.
- `XlsxStatementParser` → parse de ficheiro XLSX. Sem I/O, sem organização.

`BankAccountReadPort` não tem adapter local — é satisfeito directamente
pelo `SupabaseBankAccountRepository` de `bank-accounts`, injectado (ver
"Isolamento por organização" acima).

### Rotas

```
POST   /api/bank-statements/preview                       pré-visualizar ficheiro sem gravar
POST   /api/bank-statements                               importar extrato (multipart/form-data, field "file")
GET    /api/bank-statements                               listar imports (?accountNumber, ?status, ?from, ?to)
GET    /api/bank-statements/:id                           detalhe + movimentos (?reconciliationStatus, ?movementType, ?riskLevel)
PATCH  /api/bank-statements/:id/balances                  corrigir saldo inicial/final
DELETE /api/bank-statements/:id                           eliminar import e movimentos
POST   /api/bank-statements/:id/apply-rules               aplicar regras automáticas
POST   /api/bank-statements/:id/suggest                   gerar sugestões de matching
POST   /api/bank-statements/:id/close                     fechar conciliação
PATCH  /api/bank-statements/movements/:movId/reconcile    vincular a invoice/payable
DELETE /api/bank-statements/movements/:movId/reconcile    anular conciliação (remove links, repõe estado)
PATCH  /api/bank-statements/movements/:movId/classify     classificação manual (incl. costCenter, supplier, VAT, documentUrl)
POST   /api/bank-statements/movements/:movId/document     upload de comprovativo → { documentUrl }
GET    /api/bank-statements/movements/:movId/candidates   candidatos pontuados para um movimento
GET    /api/bank-statements/invoices/open-balances?ids=   saldo em aberto em batch (Record<invoiceId, cents>)
GET    /api/bank-statements/invoices/payment-suggestions?ids=[&today=]   possíveis pagamentos no banco (faturas > 30 dias em atraso ou a confirmar no banco)
GET    /api/bank-statements/invoices/pending-bank-confirmations[?today=]  faturas «a confirmar no banco» e o estado do extrato (F4)
GET    /api/bank-statements/invoices/:invoiceId/movements movimentos conciliados a uma fatura
GET    /api/bank-statements/rules                         listar «movimentos recorrentes» (?activeOnly=true), com usage (n.º de movimentos, última data)
POST   /api/bank-statements/rules                         criar regra (bankAccountId, amountCents?, supplierId?, vatRate?, applyToExisting?) → appliedCount
PATCH  /api/bank-statements/rules/:ruleId                 alterar / pausar / reativar (isActive) a regra; applyToExisting? → appliedCount
DELETE /api/bank-statements/rules/:ruleId                 remover regra (os movimentos mantêm a classificação, perdem a ligação)
PATCH  /api/bank-statements/:id/link-account              associar import a uma conta (body: { bankAccountId })
GET    /api/bank-statements/accounts/:accountId/calendar?year=YYYY            calendário anual da conta (AccountMonthStat[])
GET    /api/bank-statements/accounts/:accountId/calendar/:year/:month         detalhe mensal (DaySlot[])
GET    /api/bank-statements/accounts/:accountId/calendar/:year/:month/suggestions  sugestões do mês (entity matches + repetição de classificação recorrente)
GET    /api/bank-statements/occurrences/candidates                            candidatos de ocorrências de recorrências (?q, ?dateFrom, ?dateTo, ?limit)
GET    /api/bank-statements/movements/:movId/grouped-suggestions             "Liquidação agrupada" — sugestões (match simples 1:1 ou combinações exactas)
POST   /api/bank-statements/movements/:movId/grouped-settlement              "Liquidação agrupada" — confirma atomicamente contra N documentos
```

---

## Decisões de design (ADR resumido)

**Portas para o módulo loans (2026-12-07)** — O composition root devolve também `createReconciliationRule` (o movimento recorrente da prestação, sem categoria) e `listAccountMovements` (`ListAccountMovementsUseCase`: movimentos de uma conta num intervalo, como DTO, só leitura).

**Recorrências pagas pela conciliação (2026-10-27)** — decisão do utilizador: ligar um movimento a uma ocorrência (Contrato / Recorrência) deixa-a **paga** com a data do movimento, mesmo com valor diferente do previsto (a recorrência mostra a diferença real vs previsto pelos movimentos ligados); sem perguntar «total ou parcial». `ClassifyMovementUseCase` chama `OccurrencePaymentPort.settle` (adapter `PayableRecurrencesOccurrencePaymentAdapter` → portas de entrada do payable-recurrences, ligadas em server.ts); mudar o movimento para outra ocorrência ou anular a conciliação chama `reopen`, que só reabre se foi esse movimento a pagá-la. Sugestões: `occurrenceMatches` (recorrências sem fatura — salários, rendas…) pela mesma pontuação das faturas (nome do beneficiário ou da recorrência + valor previsto, ≥ 70%), uma só leitura das ocorrências à volta do mês; prioridade fatura → recorrência → repetir classificação. **Correções (2026-10-27):** (1) só ocorrências em previsão, sem fatura — com fatura associada ou obrigatória, `ClassifyMovementUseCase` recusa com `OccurrenceRequiresInvoiceError` (409 `occurrence_requires_invoice`) **antes** de gravar o movimento, e as sugestões não as propõem (vão pela fatura, que paga a ocorrência em cadeia); (2) eliminar um extrato reabre as ocorrências que os movimentos dele pagaram (`StatementDeletionDeps.occurrencePayment`).

**Movimentos recorrentes ligados a uma recorrência (2026-10-27)** — renda, salários: `BankReconciliationRule.recurrenceId` (coluna `recurrence_id`, FK composta para `recurring_contracts`; exige «contrato_recorrencia» e conta). Nos três caminhos das regras (importar extrato, `ApplyAutoRulesUseCase`, `applyRulesToAccount`) `linkRuleRecurrences` pede ao payable-recurrences (`RecurrenceRuleTargetPort` → `PayableRecurrencesRuleTargetAdapter`) a ocorrência do mês a que o pagamento se refere e liga o movimento a ela (`classifyByRule(rule, occurrenceId)`); sem resposta segura o movimento fica «Por conciliar» (nunca é classificado sem pagar). Vários pagamentos do mesmo mês ligam-se todos à ocorrência desse mês e o real dela é a soma (2026-12-11; antes só o primeiro ficava com ela). O valor do movimento segue em `amountCents` para o payable-recurrences (também ao ligar à mão, em `ClassifyMovementUseCase`). As ocorrências pagas antes de gravar os movimentos são reabertas se a gravação falhar (`reopenSettled`). Travas ao criar/alterar (`assertRecurrenceRule`): recorrência existe, não encerrada, sem fatura obrigatória; nenhuma outra regra ativa da conta com o mesmo texto; o texto não apanha movimentos já ligados a outra recorrência.

**Faturas conciliadas ficam pagas em cadeia (2026-10-27)** — pedido do utilizador. Decoradores em `adapters/out/invoice-payment-cascade.decorators.ts` à volta das duas escritas de estado das faturas, para cobrir todos os caminhos (conciliar, anular, eliminar extrato, liquidação agrupada) sem os alterar: `InvoicePaymentCascadeWrite` (`InvoiceReconciliationWritePort`: `markReconciled` lê se já estava paga e chama `InvoicePaymentPort.settle`; `markPartiallyReconciled`/`markUnreconciled` chamam `reopen`) e `GroupedSettlementPaymentCascadeWrite` (compara as faturas novas e as que o movimento já tinha antes/depois da função SQL — `findByIds` passou a devolver `reconciliationStatus`). `InvoicePaymentPort` → `InvoicesInvoicePaymentAdapter` → portas de entrada do módulo invoices (ligadas em server.ts), que pagam a conta a pagar e a ocorrência ligadas e só desfazem o que a conciliação pagou. Notas de crédito não entram. `markReconciled` recebe agora a conta bancária do movimento.

**Eliminar um extrato repõe as faturas (2026-10-26)** — `DeleteBankStatementUseCase` (para reimportar um mês): os movimentos saem em cascata com os vínculos a faturas; antes de apagar recolhem-se as faturas ligadas e depois recalcula-se cada uma pelos vínculos restantes (sem vínculos → `markUnreconciled`; abaixo do total → `markPartiallyReconciled`; ainda paga por outros movimentos → não muda). Antes ficavam «pagas» sem movimento. As ocorrências de recorrências não guardam o movimento, por isso não mudam.

**Vista da conta V3: «Não aplicável» e período parcial (2026-10-26)** — task «Bancos V3», decisões aprovadas pelo utilizador. Um mês com extrato mas sem movimentos conciliáveis (só entradas aceites automaticamente) dá `reconciledPercent: null` e estado `imported` — antes dava 100% e «Conciliado». `monthCoverage` (`account-month-stats.service.ts`) une os períodos dos extratos (sobrepostos ou não) e conta os dias do mês cobertos; o calendário devolve `partialPeriod: true` quando há extrato mas não cobre o mês todo (ex.: 15–30 set., ou o mês corrente a meio) — os totais são só desses dias. «Erro de leitura» por mês fica fora: uma importação que falha devolve 422 e não grava nada.

**Sugestões só fortes: nome E valor, ≥ 70% (2026-10-26; era 90%)** — decisão do utilizador. A pontuação passou para `domain/services/candidate-scoring.service.ts` (`scoreCandidate`: valor até 0,6, data ≤ 7 dias +0,15 / ≤ 30 +0,05, fornecedor aprendido +0,35 ou nome na descrição +0,2) e devolve também `nameMatched` (fornecedor aprendido, ou `supplierNameInDescription`: palavra do nome com ≥ 3 letras — EDP, NOS, MEO contam; formas jurídicas não — como palavra inteira na descrição normalizada) e `amountMatched` (total ou saldo em aberto a ≤ 1 €). `isStrongSuggestion` = nome + valor + confiança ≥ 0,7 («abaixo de 70% não interessa» — com nome e valor a bater já dá ≥ 0,8): só estas entram no separador «Sugestões» (`GetMonthlySuggestionsUseCase`) e nas «Sugestões automáticas» do painel (frontend). A data que conta é a mais próxima do movimento entre pagamento, vencimento e emissão (numa compra com cartão a fatura é do próprio dia mas vence depois). Repetir a classificação de um mês anterior passa a exigir também o mesmo valor (± 1 €); valores que variam ficam para os «movimentos recorrentes». O painel continua a listar os outros candidatos (≥ 0,4) para conciliação manual; a liquidação agrupada não muda.

**«Movimentos recorrentes» = regras de conciliação automática (2026-10-26)** — taxas TPA, despesas bancárias e outros movimentos sem fatura que se repetem: o utilizador classifica um movimento uma vez e guarda-o como regra (`bank_reconciliation_rules`, que já existia mas não tinha ecrã nem corria sozinha). Decisões do utilizador: **reconhece pela descrição, com valor opcional** (valor fixo ± margem, por defeito 1€; sem valor = qualquer valor, para taxas que variam) e **só na conta de origem** (`bank_account_id`; regras antigas sem conta valem para todas). Comparação por `recurringMatchText` nos dois lados: descrição normalizada **sem palavras com dígitos** (n.º de movimento, terminal, referências e valores mudam todos os meses) e por palavras inteiras; se várias regras servem, ganha a mais específica (conta própria → valor fixo → texto mais longo). **Só toca em movimentos intocados** (`BankMovement.isUntouched`: débito por justificar ou crédito aceite automaticamente, sem justificação nem regra) — nunca sobrepõe uma classificação manual, uma conciliação com fatura, uma sugestão ou um «sem justificativa» escolhido. Uma regra não pode aplicar «fatura» nem «sem justificativa» (`InvalidRuleError` → 400). **Quando corre**: na importação, antes de gravar (sem escritas extra; resultado `autoClassifiedCount`); ao criar/alterar/reativar com `applyToExisting`, em todo o histórico da conta, exceto extratos fechados (`applyRulesToAccount`); o botão antigo «Aplicar regras» por extrato continua. Cada movimento guarda `classified_by_rule_id` (selo «Automático», anular devolve-o a intocado; classificar à mão tira a ligação). Apagar uma regra desliga primeiro os movimentos (a FK composta não tem `on delete`) e mantém a classificação deles. Tal como a classificação manual, não atualiza as estatísticas guardadas no cabeçalho do extrato (os ecrãs de mês/ano calculam pelos movimentos). Migração `20261127100000_bank_recurring_movement_rules`. Junto: `findByAccountAndPeriod` passou a paginar (o PostgREST corta em 1000 linhas e um ano de uma conta real passa disso).

**Extrato importado ≠ conciliado (V2, F1, 2026-10-26)** — `computeMonthFigures` (`domain/services/account-month-stats.service.ts`): estado `no_statement | imported | partial | reconciled`; `reconciledPercent` é `null` sem extrato ou sem movimentos (antes, `resolvedPercent` devolvia 100 com zero movimentos e os meses vazios apareciam a verde). Fluxo de caixa (entradas, saídas, resultado) pelos movimentos importados, independente da conciliação. Saldo inicial/final do mês pela cadeia «saldo antes → saldo depois» (não depende da ordem dentro do dia). O calendário devolve sempre os 12 meses; os campos antigos (`salesReconciledPercent`…) ficam como `@deprecated` só para o frontend anterior durante o deploy.

**Extratos em PDF lidos por posição, não por IA (V2, F2)** — `domain/services/statement-pdf/`: `StatementPdfTextPort` (adapter `PdfjsStatementTextAdapter`, o mesmo pdfjs do leitor de faturas) dá o texto com as posições; `parseStatementPdf` escolhe o modelo no registo `STATEMENT_PDF_TEMPLATES` (camada 1) e lê-o por regras (camada 2). Um banco novo = uma entrada nova no registo, sem mexer no resto. Hoje só `millennium_pdf` («EXTRATO COMBINADO»): colunas tiradas do cabeçalho da tabela (fronteiras a meio caminho entre títulos — os milhares vêm num bloco à parte e valores ≥ 100 000 começam bem antes do título), texto da margem lateral ignorado pela posição (antes cortava os últimos movimentos da página), datas «M.DD» no ano do período (dezembro→janeiro), descrições em duas linhas juntas, «SALDO INICIAL/FINAL» como saldos e «A TRANSPORTAR/TRANSPORTE» só para conferir. Metadados: conta, NIB, IBAN, moeda, n.º e período do extrato, designação do produto. **A cadeia de saldos valida a leitura**: se um saldo não for o anterior ± o valor, ou o último não for o SALDO FINAL, há um problema bloqueante e a importação devolve 422 (nunca grava valores errados); a pré-visualização mostra o resumo e os problemas (`issues`, `canImport`). Prova local (fora do repositório) com 39 extratos reais de duas contas: 4737 movimentos, 39/39 a fechar, 0 linhas de ruído. Testes do repositório só com um extrato fictício com o mesmo layout. Migração `20261126100000_bank_statement_source_pdf` (aceita `source_type = 'pdf'`). PDFs de outros layouts → 422 «não corresponde a nenhum modelo conhecido».

**Banco e conta automáticos na importação (V2, F3)** — PDF reconhecido importado sem conta escolhida (ex.: «Importar extrato» na página Bancos): `ImportBankStatementCommand.autoAccount` leva os dados do extrato e `StatementAccountResolverPort` (adapter `BankAccountsStatementAccountAdapter` → `ResolveStatementAccountPort` do bank-accounts, D10; traduz o modelo do extrato no logótipo/formato/cor do banco) encontra a conta ou cria banco + conta; o resultado traz `accountResolution`. A pré-visualização (`PreviewStatementAccountUseCase`, `create: false`) devolve `accountResolution` para o ecrã mostrar «vai para a conta X» ou «conta nova — será criada ao importar» antes de confirmar. Importar a partir de uma conta (contexto) continua a usar essa conta, sem criar nada.

**Classificar sem conciliar (2026-10-29, `.scratch/classificar-movimentos/spec.md`)** — `PATCH /bank-statements/movements/:id/classify` com `mode`: `justify` (omissão, como antes), `classify` (só categoria/fornecedor/IVA: `BankMovement.classifyOnly` → `pendente_de_documento` «Classificado · aguarda fatura», não conta como conciliado; categoria obrigatória) e `clear` (`clearClassification`: remove categoria e conciliação). Desfazer a conciliação de uma saída classificada à mão volta a «classificado»; a classificação de uma regra sai toda (intocado). Regras com `classify_only` (migração `20261209100000`): só classificam (precisam de categoria; não podem pagar recorrências). Estatísticas do mês: `classifiedMovements` / `classifiedPercent` (conciliados ou com categoria). A DRE já usava a categoria do movimento sem olhar ao estado. Conciliar com documentos (`multiReconcile`) limpa a classificação própria (categoria, fornecedor, IVA): passam a valer, na DRE, a categoria/repartição e o IVA real da fatura (decisão do utilizador: «a da fatura»).

**«Relatório de movimentos» do Millennium em TXT (2026-10-28)** — para conciliar o mês em curso antes do extrato oficial: `MillenniumTxtStatementParser` (`adapters/out`) lê o TXT de largura fixa (registos 11 cabeçalho com período e saldo inicial; 22 movimento com datas, código e valor; 23 descrição; 33 rodapé com contagens, totais e saldo final). O sentido vem do último dígito do código da operação (1 = saída, 2 = entrada); só importa se contagens, totais e saldos do rodapé baterem (senão `ParseError`, nada gravado). A referência a seguir ao valor (pode trazer o NIF) nunca se lê. Grava-se com `source_type = "csv"` (a restrição da tabela só aceita csv/xlsx/manual/pdf; sem migração). O Excel do mesmo relatório não traz saldos e o PDF não abre no leitor de PDF — o TXT é o formato recomendado.

**Normalização dos movimentos por regras, calculada na leitura (V2, F4)** — `normalizeMovement` (`domain/services/movement-normalizer.service.ts`) dá a cada movimento uma descrição legível e um tipo (`movementKind`: sales, deposit, transfer_in, transfer_out, supplier, payroll, tax_state, bank_fee, insurance, utilities, card_purchase, merchandise, internal_transfer, reversal, to_review — não confundir com `movementType` débito/crédito). Regras para os descritivos do Millennium (TPA, Uber, Bolt, Stripe, Glovo, Unicre, DEP NUM, TRF P/ e P/O, DD com energia/água/telecomunicações/seguros, PAGSERV, MDB, PAG.DUC/IGCP/TSU, comissões, imposto do selo, devoluções…); débito sem prefixo do banco = compra com cartão em loja; o resto fica «Por rever». **Mercadoria (decisão do utilizador, 2026-10-28):** qualquer saída para a Makro (loja, makro.pt, transferência) ou a Dream Plus que seria compra com cartão, fornecedor, transferência ou «Por rever» passa a `merchandise` («Mercadoria / ingrediente (CMV)»); na DRE entra no CMV até ter fatura conciliada (aí mandam a categoria e o IVA da fatura). **Decisão: sem colunas novas nem migração** (a task falava em gravar): calculado em `toMovementDto` (`normalizedFields`), vale logo para os movimentos já importados e cada afinação das regras aplica-se ao histórico sem backfill. Medido localmente na conta real (1285 movimentos): 98,7% classificados, 17 «Por rever» (créditos ambíguos: reembolsos de lojas, transferências de empresas). IA auxiliar (camada 4) fica para depois, só para os «Por rever».

**Créditos aceites automaticamente não contam para a %** — os créditos nascem `conciliado_sem_fatura`; contá-los fazia um mês acabado de importar nunca estar a 0% (cenário 4 da task). Um crédito justificado ou ligado a documento volta a contar.

**Deduplicação um-para-um pelo saldo (V2, F1)** — `selectNewMovements` (`movement-dedup.service.ts`) compara com os movimentos já gravados da mesma conta no período do ficheiro: primeiro data + valor + tipo + saldo após o movimento (quando o ficheiro traz saldos), depois data + valor + tipo + descrição normalizada. Antes, o hash `conta|data|descrição|valor|tipo` tratava o 2.º movimento igual do mesmo dia (dois créditos TPA iguais) como duplicado e perdia-o, e o mesmo movimento vindo de XLSX e PDF (descrições diferentes) duplicava. O `deduplication_hash` passa a ser só um identificador único (inclui o extrato e a ordem de repetição); movimentos antigos mantêm o hash antigo. Limite: ficheiros sem saldos comparam pela descrição — formatos diferentes sem saldos podem duplicar.

**Amounts em cents inteiros** — consistência com o resto do sistema financeiro; evita erros de ponto flutuante.

**`amount` absoluto + `movementType`** — valor sempre não-negativo; a direção (débito/crédito) é separada. Mais legível que valor negativo para débito.

**Deduplicação por hash no import use case** — o hash inclui `accountNumber + bookingDate + description + amount + movementType`. Movimentos duplicados são silenciosamente ignorados (o resultado inclui `skippedDuplicates` para visibilidade), verificados tanto contra a BD (`existsByHash`) como contra os hashes já vistos dentro do mesmo ficheiro (`seenHashes`, bug corrigido em set/2026 — duas linhas do mesmo extrato com o mesmo hash rebentavam a constraint UNIQUE `bank_movements_org_id_deduplication_hash_key` no insert em lote, porque `existsByHash` só via o que já estava persistido). A constraint UNIQUE na tabela actua como segunda linha de defesa — `SupabaseBankMovementRepository.saveBulk` apanha essa violação (SQLSTATE 23505) e lança `DuplicateMovementError` (→ 409 no controller) em vez de propagar a mensagem crua do Postgres.

**Stats persistidas no header** — `calculatedClosingBalance`, `balanceDifference` e `reconciliationProgress` são persistidos no import header (não calculados on-the-fly a cada request), excepto no `GetBankStatementUseCase` que os recalcula ao vivo com os movimentos filtrados. Isto permite listar imports com stats sem carregar todos os movimentos.

**Close em duas camadas** — a entidade `BankStatementImport.close()` valida apenas `balanceDifference === 0` (invariante do domínio). O `CloseStatementUseCase` valida adicionalmente a ausência de movimentos bloqueantes (saida_nao_justificada ou divergente com risk high/critical), que é uma regra de negócio que requer acesso ao repo.

**Upload em dois passos** — o endpoint `POST /movements/:id/document` faz apenas o upload e devolve a URL; o classify subsequente (`PATCH /movements/:id/classify`) persiste a URL junto com os restantes campos. Desta forma, o domínio continua a receber um `ClassifyMovementCommand` coeso sem depender de I/O de storage interno.

**VAT como taxa + flag de inclusão** — `vatRate` (percentagem) + `vatIncluded` (boolean) permitem calcular o valor base a qualquer momento sem armazenar derivados. Os relatórios (DRE) calculam `baseAmount = vatIncluded ? amount / (1 + vatRate/100) : amount`.

**Centro de custo obrigatório no negócio, opcional no domínio** — a entidade `BankMovement` aceita `costCenterGroupId/CategoryId = null` para não bloquear fluxos automáticos (regras, sugestões). A validação de obrigatoriedade vive no controller (request body) e no frontend (formulário).

**Cross-module: fornecedor e centro de custo lidos no UI, não no domínio** — o `ClassifyDrawer` chama directamente as APIs de `financial-base` (listSuppliers, listCostCenterGroups, listCostCenterCategories) sem que o módulo bank-statements precise de um port dedicado para estes dados. Os IDs ficam guardados no movimento; o lookup reverso (nome do fornecedor, nome do grupo) é feito no frontend via join local.

**CSV parser no adapter** — a lógica de parse de CSV/XLSX vive em `adapters/out/` e é usada pelo controller antes de chamar o use case. O use case recebe `ParsedMovement[]` já estruturado — independente do formato de origem.

**Conciliação multi-entidade via tabela separada** — os links entre um movimento e as suas entidades (faturas/contas) vivem em `bank_movement_entity_links` (e não como array na coluna do movimento). Razões: (1) permite queries inversas (qual movimento pagou esta fatura); (2) auditabilidade — cada link tem o montante da entidade no momento da conciliação; (3) re-conciliação limpa: `deleteByMovementId` + `saveAll` sem UPDATE de arrays. A entidade `BankMovement` não carrega os links em memória — são carregados pelo use case quando necessário.

**`conciliado_parcial` não é resolvido** — este estado não consta em `RESOLVED_STATUSES` propositalmente. O progresso da conciliação deve reflectir que ainda há uma diferença por explicar. O gestor tem de investigar e re-conciliar ou criar uma segunda justificação para o remanescente.

**Tolerância de 1€ na conciliação** — `PARTIAL_TOLERANCE_CENTS = 100` (1,00€). Cobre diferenças de arredondamento ou pequenas taxas bancárias sem marcar o movimento como parcial. Decidido empiricamente com base em casos reais de extratos portugueses.

**Paradigma de calendário: `bank_account_id` directamente em `bank_movements`** — a navegação primária deixou de ser "lista de imports" para passar a ser "calendário por conta". O problema do modelo anterior era que importar dois extratos com datas sobrepostas (ex: dias 1–17 e dias 15–30) obrigava a conciliar os dias sobrepostos duas vezes. A solução: cada movimento guarda `bank_account_id` directamente, e a deduplicação por hash garante que movimentos repetidos num reimport são ignorados. O `BankStatementImport` é mantido como "artefacto de auditoria" (regista que houve um upload, quando, e quantos movimentos vieram), mas a navegação e o calendário são construídos sobre `bank_movements` directamente via `findByAccountAndPeriod`. A agregação por mês é feita em memória no use case (volumes típicos de 50–200 movimentos/mês são negligenciáveis).

**Learning hints só para single full match** — a aprendizagem automática de descrição → fornecedor só dispara quando (1) a conciliação é de entidade única e (2) o match é completo (diff ≤ 1€). Conciliações multi-entidade ou parciais são ambíguas e não devem ser aprendidas.

**Propagação automática de `reconciliation_status` nas faturas** — ao conciliar (ou anular) um movimento, o sistema recomputa automaticamente o `reconciliation_status` de todas as faturas afectadas. A lógica: `totalAllocated = 0 → none`, `totalAllocated ≥ totalWithVat − 1 → reconciled` (e actualiza `status = 'paid'` + `paid_at`), caso contrário `→ partially_reconciled`. Este cálculo é feito no use case com base nos links persistidos após cada operação. Não existe botão manual de "conciliar fatura" — o estado deriva sempre dos links.

**Precisão da conciliação automática (2026-12-06)** — revisão medida nas 82 conciliações feitas à mão (movimento ↔ uma fatura) da empresa piloto. Com o «Confirmar» de 1 clique (≥ 90%, frontend), uma sugestão errada passou a custar caro. Antes: 81 sugestões «seguras», 11 diferentes da ligação manual; depois: 66 seguras, 4 diferentes — e nessas 4 a regra escolhe a fatura emitida antes do pagamento (a ligação manual parece trocada). O que mudou:
- **Ordem fina** (`compareCandidates`): `rankScore` sem teto (com o teto em 1, duas faturas NOS de 49,49 € empatavam e ganhava a ordem da base de dados) → fatura emitida antes do pagamento → vence no próprio dia → data mais próxima.
- **Emitida depois do pagamento** (`issuedLate`: mais de 1 dia — `LATE_ISSUE_DAYS`): continua sugerida mas com teto 0,85 (nunca de 1 clique). Com 3 dias, o débito NOS de 21/09 ia para a fatura emitida a 24/09.
- **Ambiguidade** (`rankCandidates` / `isAmbiguousPair`): dois candidatos fortes que nada separa (mesma plausibilidade, mesmo «vence no dia», pontuação a < 0,1) ficam ambos abaixo de 90% — o 1 clique não adivinha.
- **Sugestões do mês pelos melhores pares primeiro** (`assignEntities` em `GetMonthlySuggestionsUseCase`), não pela ordem dos dias: a fatura que vence a 19 vai para o débito de 19, mesmo que outro débito do mesmo valor apareça antes.
- **Saldo em aberto**: uma fatura/conta já parcialmente paga pontua sempre pelo que falta pagar (antes, as encontradas pelo total pontuavam pelo total).
- **Entradas de dinheiro** (`credit`) não recebem candidatos — faturas e contas a pagar são de compras.
- **Excluídos**: faturas `cancelled` / `draft_ai`; contas a pagar `paid` / `cancelled` (contrato do port, que o adaptador não cumpria) — no adaptador e no caso de uso.
- **Nome**: palavras de setor e localidades deixam de identificar fornecedores (`energia`, `aguas`, `comunicacoes`, `porto`, `gaia`…) — «Águas e Energia do Porto» casava com «MAKRO GAIA PORTO».
- **Aprendizagem** (`ReconcileMovementUseCase`): o fornecedor aprendido vem da fatura/conta gravada (não do `supplierId` do pedido) e descrições genéricas não ensinam nem são consultadas (`isGenericDescriptionKey`: «duc», «pagserv instituto nacional»). Na leitura, o adaptador só devolve o fornecedor se tiver mais do dobro das vezes do segundo («duc» tinha Goldenergy ×2 e Tesouro ×1).

**Extratos XLSX e cartões de crédito (2026-12-07)** — (1) O `sheet_to_csv` escrevia as células de data no formato do Excel (o 14 é o americano «m/d/yy»): 1/6 virava 6/1 e os dias 13–31 eram descartados (medido no extrato do cartão: só 12 compras entraram, todas com a data trocada). O `XlsxStatementParser` lê sem `cellDates` e escreve cada célula de data como DD/MM/AAAA a partir do número de série (`SSF.parse_date_code`). (2) O extrato de um cartão de crédito mostra a DÍVIDA (compra positiva, pagamento negativo): numa conta `credit_card` (`BankAccountReadPort.findById` devolve o `type`) a importação troca o sentido de cada movimento e o sinal dos saldos (`toCreditCardPerspective`); associar depois um extrato a/de uma conta de cartão faz o mesmo (`BankMovement.switchCreditCardSide`, os intocados ficam com o estado inicial do novo sentido).

**Extrato do cartão de crédito em PDF (2026-12-07)** — Novo modelo `millennium_card_pdf` (`domain/services/statement-pdf/millennium-card-pdf.parser.ts`, no registo ao lado do «Extrato Combinado»): o PDF do cartão do Millennium («EXTRATO SILVER EMPRESAS N. 2026/007», o mesmo layout para outros cartões), um ou vários meses no mesmo ficheiro (um extrato mensal repetido no ficheiro é ignorado). Lê-se por posição: colunas «Débito»/«Crédito» tiradas do cabeçalho da tabela; datas «2026/05/30» (formato antigo, rede «VIS» na linha de baixo) ou «09/01» (formato novo, ano pelo período, descritivo partido em várias linhas). Débito = compra → **saída**; Crédito = «TRANSF P/CONTA EMPR» (a dívida do mês passa para o pagamento centralizado, que o banco debita na conta à ordem no dia ~20 do mês seguinte) → **entrada**, contrapartida desse pagamento — ambos se tratam como transferência interna e as compras são o gasto. O parser emite os movimentos **já no sentido da conta** (saldo = −dívida do titular, normalmente 0 → 0 em cada mês) e o controlador passa `movementsInAccountSense`, para a importação não os inverter (a inversão de `toCreditCardPerspective` fica só para CSV/XLSX importados num cartão). Validação sem saldo por linha: em cada extrato mensal, a soma das compras e dos créditos tem de bater com uma linha do «RESUMO DE MOVIMENTOS» (a do titular) e essa linha tem de fechar; senão a importação é bloqueada. A conta encontra-se/cria-se como **conta-cartão** (`StatementAccountHints.creditCard`: 4 últimos dígitos lidos de «COMPRA 0403 …», titular, limite, dia do débito) — nunca uma conta à ordem. Importar o PDF do cartão a partir de uma conta à ordem é recusado (`StatementAccountTypeMismatchError`, 422).

**Extrato da Caixa Geral de Depósitos em PDF (2026-12-07)** — Modelo `cgd_pdf` (`domain/services/statement-pdf/cgd-pdf.parser.ts`): o «Consultar extrato» da Caixadirecta Empresas. Lê-se por posição: colunas Data mov. | Data valor | Origem | Descrição | Movimento | Estorno | Saldo do cabeçalho repetido em cada página; o valor traz o sinal («-1.404,66» = saída), formato PT (ponto de milhar, vírgula decimal). O documento vem do mais recente para o mais antigo: inverte-se a ordem inteira (mantém a ordem dentro do mesmo dia, que a cadeia de saldos exige). O descritivo parte-se em linhas de ~10 caracteres e junta-se com espaço (o banco parte também a meio da palavra: «CONTRATACA O»). Conta, intervalo e saldos inicial/final vêm do cabeçalho; a cadeia de saldos valida a leitura. A conta é a conta à ordem com o mesmo nº (`matchesStatementAccount`). Formato do banco `cgd_pdf` (texto livre na BD, sem migração).

**Devoluções e estornos (ADR-0049, 2026-12-07)** — justificação `devolucao` (só entradas, com categoria — `ClassifyMovementUseCase` e a validação da regra recusam o resto) e estado `devolucao_por_classificar`: na importação, `BankMovement.create` usa `looksLikeRefund` (`domain/utils/refund-detection.ts`, palavras explícitas — «COMPRA» a crédito não, porque o extrato do cartão de crédito traz as compras a crédito) e a entrada fica por conciliar em vez de aceite sozinha; continua «intocada» (recebe regras) e `unreconcile` volta a esse estado. `GetMonthlySuggestionsUseCase` sugere-a como `repeatJustifications` com `kind: "refund"`: o gasto original de `findRefundOrigin` (`domain/services/refund-origin.service.ts`) e a sua categoria; uma devolução que se repete usa a repetição normal (`kind: "repeat"`). O abate na DRE e no fluxo de caixa está no módulo `cash-flow`.

**Precisão da conciliação — 2.ª ronda (2026-12-07)**:
- **Recorrências pagas no mês seguinte** (`paymentPeriodOffset = -1`, lido pelo `OccurrenceMatchReadPort`): a data esperada do pagamento passa a ser o vencimento + 1 mês. Antes, o salário de setembro pago a 5/10 era sugerido para a ocorrência de outubro.
- **Repetir classificação** só no mesmo sentido (chave `movementType:descrição`): um reembolso «COMPRA LOJA» não repete a classificação da compra.
- **Liquidação agrupada**: a «correspondência exata 1:1» e o fornecedor tirado do candidato de topo exigem o nome a bater (antes, uma fatura de outro fornecedor com o mesmo valor escondia a liquidação). O recurso «nome do fornecedor na descrição» usa palavra inteira (`supplierNameInDescription`, com as mesmas exclusões) e só decide com um único fornecedor. O `GroupedSettlementMatcherService` ordena TODAS as combinações exatas (até 5 000) antes de ficar com as 20 melhores, e o 1.º critério passou a ser «menos documentos posteriores ao movimento» (contar os anteriores favorecia combinações maiores).
- **Classificar um movimento conciliado com faturas** (`ClassifyMovementUseCase`, `ClassifyDetachDeps`): desfaz primeiro a conciliação pelo `UnreconcileMovementPort` — as faturas voltam a «por conciliar» em vez de ficarem pagas por um movimento classificado como outra coisa.
- **Associar um extrato a uma conta** (`LinkStatementToAccountUseCase`) passa os movimentos do extrato para a conta (`assignAccountByStatement`); antes não apareciam no mês da conta.
- **CSV/XLSX**: datas AAAA-MM-DD (XLSX convertido) aceites; uma data impossível (31-02) é erro (`ParseError`) em vez de descartar o movimento em silêncio; data-valor ilegível fica a do movimento.

**Candidatos filtram faturas totalmente conciliadas** — `InvoiceMatchReadPort.findCandidates` aplica `.neq("reconciliation_status", "reconciled")` na query ao Supabase, pelo que faturas com `reconciliation_status = 'reconciled'` nunca chegam ao motor de scoring. O `filteredSearchResults` no frontend aplica o mesmo filtro sobre os resultados de pesquisa manual. Desta forma o gestor nunca consegue conciliar um segundo movimento a uma fatura já fechada.

**Candidatos incluem faturas parcialmente conciliadas por saldo em aberto** — `FindMovementCandidatesUseCase` faz um segundo passe sobre todos os links de faturas (`findAllByEntityType("invoice")`), calcula o saldo em aberto de cada uma (`totalWithVat − sum(allocatedAmountCents)`) e inclui as que não foram encontradas pela query principal mas cujo saldo em aberto ≈ `movement.amount`. O scoring usa `openBalanceCents` como `candidateAmount` sempre que a fatura já tem pagamentos (desde 2026-12-06 também na lista principal). Assim o drawer de conciliação sugere automaticamente o pagamento residual de uma fatura paga em parcelas.

**`GetInvoiceOpenBalancesUseCase` para pesquisa manual** — quando o utilizador pesquisa uma fatura manualmente no drawer (fora das auto-sugestões), o frontend não tem o `openBalanceCents` da fatura porque este não vem da query de listagem de faturas. Para resolver sem N+1 queries, o drawer faz uma única chamada a `GET /invoices/open-balances?ids=...` para todas as faturas desconhecidas nos resultados de pesquisa. O saldo mostrado é assim sempre correcto, mesmo para faturas parcialmente pagas por outros movimentos.

**«Possíveis pagamentos no banco» a partir da fatura (2026-12-04)** — pedido do utilizador: as faturas por pagar devem mostrar movimentos do banco que coincidem, primeiro por data + valor e depois só pelo valor. `invoice-payment-suggestions.service.ts` (puro) usa **a mesma pontuação** da conciliação (`scoreCandidate`). Assim, o par fatura ↔ movimento é o mesmo que aparece no painel do movimento na aba de conciliação bancária. Há três níveis:
- 1: nome + valor com confiança ≥ 70% (= `isStrongSuggestion`);
- 2: valor com data a ≤ 30 dias do vencimento ou da data da fatura;
- 3: só o valor.

O valor compara-se com o **saldo em aberto**, com tolerância de 1 €. Movimentos com mais de 3 dias antes da data da fatura ficam de fora. Cada movimento só é proposto a uma fatura, a do melhor par, porque só pelo valor há falsos positivos (ex.: EDP 344,40 € × transferência de outro fornecedor). Os movimentos vêm de `findDebitsWithoutDocument`: débitos sem entidade conciliada.

Decisões do utilizador:
- Na fatura, a opção só aparece nas faturas **com mais de 30 dias de atraso** (`isEligibleForPaymentSuggestions`), para não haver informação a mais.
- Nunca concilia sozinho. Confirmar = `POST /movements/:movId/reconcile` normal, e a fatura fica paga (ADR-0047).

**Anulação de conciliação repõe estado de todas as faturas afectadas** — `UnreconcileMovementUseCase` apaga os links do movimento e, para cada fatura anteriormente ligada, verifica se restam alocações de outros movimentos. O resultado pode ser `none`, `partially_reconciled` ou `reconciled` consoante as alocações remanescentes — nunca se assume que a fatura volta a "none" automaticamente (pode ainda ter pagamentos parciais de outros movimentos).

**`balanceAfter` calculado ao vivo, não lido do DB** — o valor raw guardado em `bank_movements.balance_after` vem do CSV/XLSX importado e nunca é atualizado. O `GetBankStatementUseCase` recalcula o saldo acumulado a partir do `openingBalance` do extrato para cada movimento devolvido, em ordem cronológica. Assim, qualquer edição manual ao saldo inicial reflecte-se imediatamente sem necessidade de batch update aos movimentos.

**Sugestões de mês são calculadas ao vivo, nunca persistidas** — `GetMonthlySuggestionsUseCase` (aba "Sugestões" da vista de mês) recalcula tudo a cada chamada: nem grava o resultado, nem muda o `reconciliationStatus` do movimento (ao contrário de `SuggestMatchesUseCase`/`markAsSuggestion`, do fluxo antigo por import). Evita um novo estado para manter sincronizado — se um movimento for conciliado por outra via, ou o histórico mudar (ex: a fatura fonte for cancelada), a próxima abertura da aba já reflecte isso sem migração de dados nem job de limpeza.

**Repetição de classificação usa `justificationType` como sinal de elegibilidade, não um novo campo "recorrente"** — qualquer movimento histórico classificado via `classify()` sem fatura é um candidato válido a "modelo" para repetição; não é preciso o utilizador marcar nada como recorrente explicitamente. Filtro exacto (`buildRecurringJustificationIndex`): `isResolved && justificationType não-nulo && justificationType !== "fatura" && justificationType !== "sem_justificativa" && matchedEntityType === null`. Isto exclui (1) créditos, que se auto-resolvem como `conciliado_sem_fatura` na criação sem nunca passar por `classify()` (`justificationType` fica `null`); (2) `sem_justificativa`, que não resolve o movimento (`saida_nao_justificada` não é um status resolvido) — não há nada de útil para repetir; (3) movimentos ligados a uma ocorrência de recorrência (`matchedEntityType === "recurrence_occurrence"`) — o `matchedEntityId` aponta para uma ocorrência específica de um mês, não reutilizável noutro; (4) **movimentos conciliados com fatura** (`justificationType === "fatura"`) — este é o caso que importa: repetir "a mesma fatura" do mês passado não faz sentido (o fornecedor pode ter uma fatura diferente este mês), e esses movimentos devem continuar a passar pelo motor de `entityMatches`, nunca por aqui.
  - **Bug corrigido (set/2026)**: o filtro original excluía por `matchedEntityType !== null`, assumindo que essa era a marca de "conciliado com fatura". Errado — `BankMovement.multiReconcile()` (o método que a conciliação real com fatura chama) grava `justificationType: "fatura"` mas deixa `matchedEntityType: null` (os links reais vivem em `bank_movement_entity_links`, não neste campo legado). Resultado: fornecedores com fatura recorrente todos os meses (ex: Makro, EDP) apareciam incorretamente na secção "Movimentos recorrentes" a sugerir repetir a fatura antiga sempre que o motor de `entityMatches` não encontrava uma fatura nova dentro da tolerância. A exclusão agora é explícita por `justificationType === "fatura"`, não por `matchedEntityType`.

**Entity match tem sempre prioridade sobre repetir classificação** — quando `FindMovementCandidatesPort` encontra uma fatura/conta a pagar em aberto para o movimento, `GetMonthlySuggestionsUseCase` nem chega a consultar o índice de recorrência para esse movimento. Um match de fatura é um sinal mais forte (compara valor real em aberto, não só texto da descrição).

**`GetMonthlySuggestionsUseCase` reaproveita `FindMovementCandidatesPort` tal como está, um movimento de cada vez (em paralelo)** — em vez de duplicar o motor de scoring de `SuggestMatchesUseCase` (que trabalha por `statementImportId`, incompatível com a navegação por conta+mês), o novo use case chama o mesmo port já usado pelo drawer de classificação, uma vez por movimento pendente do mês, com `Promise.all`. Aceita o custo de N chamadas (uma por movimento pendente) em troca de reaproveitar scoring já testado e evitar duas implementações a divergir; aceitável nos volumes típicos do módulo (50–200 movimentos/mês).

**Modelo de alocação N:M em vez de exclusividade 1:1** — a ligação entre movimento e entidade armazena `allocatedAmountCents` (porção do movimento que paga aquela entidade) separado de `amountCents` (total da entidade, snapshot). Isto suporta: (1) pagamento parcial — um movimento cobre parte de uma fatura; (2) pagamento agrupado — um movimento cobre várias faturas; (3) pagamento faseado — várias movimentos cobrem a mesma fatura em prestações. A validação não é de exclusividade mas de saldo: `allocatedAmountCents ≤ openBalance` onde `openBalance = entityTotal − sum(todasAlocações) + alocaçõesSaintes`. O guard `EntityAlreadyReconciledError` foi removido. `FindMovementCandidatesUseCase` filtra entidades com `openBalance = 0` (totalmente pagas) mas inclui as com saldo residual, devolvendo `openBalanceCents` em cada candidato para o UI exibir.

---

### Conciliar uma fatura por inteiro paga-a só pelo módulo invoices (ADR-0047, 2026-12-01)

`InvoicesReconciliationWriteAdapter.markReconciled` (antes `SupabaseInvoiceReconciliationWriteAdapter`) escreve só `reconciliation_status`, pela porta do módulo invoices; o
estado «paga» vem sempre de `InvoicePaymentCascadeWrite` → `SettleInvoiceFromBank` (antes o adapter
também gravava `status`/`paid_at` diretamente). Por isso as portas `invoicePayment` são **obrigatórias**
em `createBankStatementsModule`. Notas de crédito passam também pelo módulo invoices (que não paga
contas ligadas). Desde a F6b-2 (migração `20261231210000`) também a função SQL da liquidação agrupada deixou de gravar o pagamento e o estado de conciliação nas faturas — ver «Liquidação agrupada sem escrever nas faturas».

### Cobertura dos extratos pelo período do extrato, com os dias de movimentos como recurso (2026-12-07)

`rangeCoverage` (`domain/services/statement-coverage.service.ts`) mede a cobertura pelo **período** (`periodStart`/`periodEnd`) dos extratos ligados à conta — um dia sem movimentos dentro do período está coberto — e soma os dias com movimentos importados, para não dar falsos avisos nas importações antigas sem período fiável (decisão do utilizador, Q4 da spec `.scratch/aviso-mes-incompleto/spec.md`; alinhado com `computeMonthFigures`, que já considera «importado» um mês com movimentos). `monthCoverage` (calendário da conta) passou a delegar nela com o mesmo resultado. Extratos sem conta associada não contam. A lista de contas vem do bank-accounts pela porta de entrada `ListBanksPort` (não pelo `accountRepo`), seguindo a regra 3 do CLAUDE.md.

### Extratos parciais sem saldos e o mês inteiro depois (2026-12-10)

A exportação «Consulta de movimentos» do Millennium (XLSX/PDF/TXT) pode ser de parte do mês (ex.: de 1 a 10,
com só a manhã do dia 10). Sem saldos no ficheiro, os saldos de abertura/fecho vêm da conta
(`ResolvePartialStatementBalancesUseCase`: fecho do último extrato anterior + movimentos já gravados entre
ele e o 1.º dia do ficheiro; sem extrato anterior, o utilizador indica-os) e os saldos por linha são
calculados pela ordem do banco (`partial-statement.service.ts`: ficheiros do mais recente para o mais
antigo também dentro do dia). O extrato do mês inteiro reconhece depois os mesmos movimentos
(`selectNewMovements`, um-para-um, pelo saldo e pela descrição) — dois movimentos iguais no mesmo dia
contam como dois. O saldo calculado do extrato conta agora o período inteiro (novos + já gravados nesses
dias): uma diferença para o saldo final do banco aponta duplicados ou movimentos em falta (antes, o
2.º extrato do mês mostrava sempre uma diferença falsa — ex.: outubro, 937,83 €).
`XLSX.SSF` não é exportado pelo nome em ESM: lê-se do `default` (todos os XLSX falhavam em produção
desde 2026-12-07).

### Regra sem recorrência escolhida paga a recorrência de quem recebe (2026-12-10)

Uma saída justificada por uma regra sem `recurrenceId` (ex.: salário em «Recibo/comprovativo») liga-se
à recorrência ativa sem fatura cujo nome de quem recebe corresponde à descrição
(`payee-recurrence-match.service.ts`: 1.º nome + outra palavra do nome; só com uma candidata) e paga a
ocorrência do mês pelo mesmo caminho das regras ligadas. Sem resposta segura, fica justificada pela
regra como antes. Antes, o movimento ficava «Justificado» e o salário continuava por pagar no calendário.

## Liquidação agrupada

Um único movimento bancário pode liquidar N documentos (faturas + notas de
crédito) do mesmo fornecedor de uma só vez, com sugestão automática de
combinações de soma exacta. Mantém o fluxo existente (movimento → aloca
documentos → "Classificar") na mesma forma — o que muda é permitir N
documentos e adicionar um caminho de escrita atómico e seguro para esse caso.

**Decisões de design (respostas às escolhas em aberto do ticket):**

**Subset-sum via meet-in-the-middle, nunca força bruta sobre a base toda** —
`GroupedSettlementMatcherService` (domínio puro, sem I/O) recebe um pool já
pré-filtrado (mesmo fornecedor, mesma moeda, em aberto, tipo compatível,
datado até ao movimento) e capado a 40 documentos (`DEFAULT_MAX_CANDIDATES`,
escolhidos pelos mais próximos da data do movimento — mesma noção de
"recência" da secção de calendário). Divide o pool em duas metades, enumera
todas as somas de subconjuntos de cada metade via DP de bitmask (`sums[mask]
= sums[mask sem o bit mais baixo] + valor desse documento`, O(2^n) em vez de
O(2^n·n)), e faz um hash-join das duas metades para encontrar TODAS as
combinações de soma exacta — nunca só a primeira. Só uma diferença de **0
cêntimos** é alguma vez apresentada como "Correspondência exata"; a
tolerância opcional de ±0,01€ do ticket foi deliberadamente omitida esta
ronda (ver nota abaixo) para não introduzir uma segunda noção ambígua de
"match". O número de combinações devolvidas está limitado a
`DEFAULT_MAX_COMBINATIONS = 20` como válvula de segurança adicional.

**Tolerância de ±0,01€ omitida, não implementada** — o ticket permite-a como
opcional; a esta ronda decidimos não a implementar: uma correspondência com
diferença não-nula teria sempre de ser mostrada com "Diferença: X€" e exigir
decisão manual (nunca absorvida em silêncio), o que a tornaria equivalente,
na prática, a simplesmente não encontrar combinação automática nenhuma e
deixar para a seleção manual — sem o risco de o utilizador confundir uma
correspondência de 1 cêntimo com uma exacta. Mais simples e sem ambiguidade;
documentado aqui para não ser re-derivado como "faltou implementar".

**Deteção de "stale document" por comparação de saldo esperado, não por
coluna de versão nova** — ao contrário de `stock-purchase-review`/
`stock-count` (que têm uma coluna `version` explícita para lock optimista),
este módulo nunca teve nenhuma coluna de versão em nenhuma das suas tabelas.
Introduzir uma só para este caso quebraria a convenção do módulo e obrigaria
a todo o resto do fluxo de conciliação (que continua sem versão) a conviver
com uma exceção. Em vez disso, o RPC recalcula o saldo em aberto
**verdadeiro** de cada documento dentro da própria transação (excluindo
sempre as ligações do próprio movimento, que estão prestes a ser
substituídas) e compara ao `expectedOpenBalanceCents` que o chamador
observou ao construir a selecção — uma leitura solta nunca decide isto, só a
leitura feita com `for update` dentro da transação do RPC. Qualquer
divergência (outro utilizador liquidou entretanto um dos documentos)
rejeita o lote inteiro com `StaleDocumentBalanceError` → HTTP 409 e a
mensagem exacta "Um ou mais documentos foram alterados ou já foram
liquidados. Atualize a conciliação para continuar." Esta mesma mecânica dá
idempotência "de borla": reenviar a mesma selecção ainda válida (duplo-clique,
refresh, retry de API) recalcula o mesmo saldo verdadeiro (nada mudou nas
alocações de outros movimentos) e reescreve o mesmo estado final.

**RPC único para leitura+escrita atómica, novo endpoint em vez de reaproveitar
`PATCH .../reconcile`** — `ReconcileMovementUseCase`/`ReconcileMovementPort`
(o caminho existente) ficam tal como estavam: sequência de awaits sem
transação, sem revalidação de saldo, só para faturas/payables sem notas de
crédito. Em vez de o reescrever para forçar todos os casos (incluindo os
simples, já testados, N:1/1:N sem risco de concorrência real) pelo RPC,
criámos um caminho novo e paralelo (`ConfirmGroupedSettlementPort` → `POST
.../grouped-settlement`) que é o único a passar pelo `fn_reconcile_movement_grouped`
RPC. Razão: (1) o caminho antigo tem 23 testes unitários que assumem
alocações só positivas — misturá-lo com notas de crédito (alocação
negativa) teria exigido reescrever essa validação de qualquer forma; (2) o
ticket✓ não pede a remoção do caminho simples, só que o agrupado seja seguro;
(3) menos superfície de risco — um bug no RPC novo não pode voltar a
quebrar o fluxo simples já em produção. `FindMovementCandidatesUseCase`
(usado por ambos os caminhos) ganhou o filtro de moeda (ver abaixo) — essa
correção é partilhada porque é um gap real do motor de scoring existente,
não específico da liquidação agrupada.

**Notas de crédito incluídas só no caminho de candidatos agrupados** —
`InvoiceMatchReadPort.findCandidates` (usado pelo drawer de classificação
normal, `FindMovementCandidatesUseCase`, `SuggestMatchesUseCase`) continua a
excluir `document_type = 'invoice'` só, tal como antes — mudar esse
comportamento arriscaria alterar sugestões já em uso para o fluxo de
classificação simples, que nunca lidou com o conceito de "NC compensa
fatura". O método novo `findBySupplier` é que devolve ambos os tipos,
usado exclusivamente por `GetGroupedSettlementSuggestionsUseCase`.
`Invoice.normalizeAmountSign()` já garante que o total de uma NC chega
sempre negativo — nenhuma inversão de sinal é feita neste módulo.

**Gap de moeda fechado** — `movement.currency` e `invoice.currency` estavam
guardados mas nunca comparados. `FindMovementCandidatesUseCase` (caminho
simples, ambos os endpoints) e `GetGroupedSettlementSuggestionsUseCase`
(via `findBySupplier`) agora exigem `currency` igual — um documento noutra
moeda nunca é elegível, mesmo que o montante coincida por acaso.
`payable_entries` não tem coluna de moeda (implicitamente EUR em toda a
base de dados actual) — o filtro de moeda não se aplica a essa entidade por
não haver dado nenhum para comparar; documentado aqui para não ser
confundido com uma omissão.

**Isolamento por fornecedor: filtro na query E guarda dura no RPC** — o
`findBySupplier` já filtra por `supplier_id`, mas o RPC valida de novo,
independentemente da query que gerou a selecção
(`count(distinct supplier_id) > 1 → mixed_suppliers`), porque a selecção
manual multi-seleção pode em teoria misturar IDs vindos de pesquisas
diferentes — a garantia de "nunca combina fornecedores diferentes" não pode
depender só de a UI ter filtrado bem.

**`GetGroupedSettlementSuggestionsUseCase` reaproveita `FindMovementCandidatesPort`
e `MovementMatchHintPort`, não implementa nova pontuação de fornecedor** —
tenta primeiro o match simples 1:1 através do motor já existente (mesmo
filtro de moeda, mesmo hint, mesmo fallback substring nome↔descrição); só
quando isso falha é que identifica o fornecedor. Nenhuma heurística nova de
reconhecimento de fornecedor foi criada — cumpre a secção 4 do ticket ("sem
aprendizagem/scoring novo esta ronda"). Escopo deliberado: este fluxo só
considera `entityType === "invoice"` (faturas e NC vivem na mesma tabela);
`payable_entry` fica de fora da "Liquidação agrupada" — é um conceito de
domínio diferente, sem moeda, sem agrupamento por fornecedor desta forma.

**Bug corrigido em produção local (30/09/2026) — identificação de fornecedor
tinha só 2 sinais, ambos inúteis no caso exacto que a feature existe para
resolver**: a implementação inicial identificava o fornecedor por (1) hint
aprendido ou (2) `supplierId` do candidato de topo de `FindMovementCandidatesPort`.
O sinal (2) só existe quando pelo menos um documento individual tem um valor
próximo do movimento inteiro — exatamente a condição que **não** se verifica
no cenário "Justdrinks" (7 documentos, nenhum perto de 815,97€ sozinho).
Testado ao vivo contra dados reais (fornecedor "Justdrinks Lda" com 20
faturas/NC em aberto): "Sugestões automáticas" e a pesquisa manual mostravam
sempre 0 resultados, porque `supplierId` nunca era resolvido. **Terceiro
sinal adicionado**: `SupplierNameReadPort` (D10 novo, `adapters/out/
financial-base-supplier-name-read.adapter.ts`, sobre `financial-base`'s
`ListSuppliersPort` já existente) lista os fornecedores ativos da
organização e `supplierNameMatchesDescription` (nova função exportada em
`domain/utils/bank-description.ts`, mesma heurística de substring por
palavra >3 caracteres já usada nos outros 2 sinais) compara cada nome
diretamente contra a descrição normalizada do movimento — sem depender de
já ter encontrado um candidato por montante. Só corre quando os 2 primeiros
sinais falham e não há match simples 1:1 (custo extra: 1 query de
fornecedores ativos, só no caminho "sem sinal ainda"). Teste de regressão:
`get-grouped-settlement-suggestions.test.ts` → "finds a grouped combination
via supplier-name fallback when there's no hint AND no single candidate".

## Como testar

```bash
# Domínio e use cases (rápido, sem I/O):
npx jest --testPathPattern=src/modules/bank-statements

# Inclui invoices (search param):
npx jest --testPathPattern="bank-statements|list-invoices"
```

## Pontos de atenção / dívidas conhecidas

- CSV parser suporta formato Millennium BCP; outros bancos podem requerer adapter próprio.
- `suggest-matches` faz N queries ao DB (uma por movimento não resolvido); para volumes grandes, considerar batch query futura.
- `calculatedClosingBalance` no `ListBankStatementsUseCase` usa o valor persistido (pode estar desatualizado se movimentos forem alterados sem update ao header); o `GetBankStatementUseCase` recalcula ao vivo.
- O bucket `bank-statement-documents` no Supabase Storage deve ser criado manualmente com política de acesso público de leitura.
- Créditos (entradas) ficam automaticamente como `conciliado_sem_fatura` ao importar. No drawer de classificação, ao clicar num crédito já conciliado, é exibido um cartão informativo a explicar que foi auto-resolvido — o gestor pode sempre usar "Alterar classificação" para reclassificar manualmente se necessário.
- **Liquidação agrupada — rollback transacional real não é testável sem BD viva**: `fn_reconcile_movement_grouped` conta com o Postgres reverter automaticamente todas as escritas de uma função ao dar `raise exception` (garantia da própria linguagem `plpgsql`/transação), incluindo uma falha a meio do loop de inserts (ex: 6º de 7 documentos). Os testes unitários deste ticket cobrem a rejeição-antes-de-escrever (validação falha → nada é escrito, via `FakeGroupedSettlementWrite`) mas não conseguem simular uma falha a meio da escrita em si sem uma BD real — essa parte fica coberta pela garantia da própria transação Postgres, não por um teste automatizado deste repositório. Nenhuma migração foi corrida contra uma BD viva como parte deste ticket (pedido explícito).
- **Liquidação agrupada — `payable_entries` fora do filtro de moeda**: essa tabela não tem coluna `currency` (implicitamente EUR); o filtro de moeda introduzido este ticket só se aplica a `invoices` por não haver dado do outro lado para comparar.

### Liquidação agrupada sem escrever nas faturas — F6b-2 (2026-12-12)

- Migração `20261231210000_grouped_settlement_no_invoice_writes` (rollback em `docs/migrations/rollback/`, repõe a função de `20260930130000`): `fn_reconcile_movement_grouped` continua atómica para as ligações e o estado do movimento, e continua a bloquear e validar as faturas (`for update`, saldo em aberto, fornecedor, moeda), mas já não grava `reconciliation_status`, `status` nem `paid_at` em `invoices`.
- `GroupedSettlementPaymentCascadeWrite` calcula a cobertura de cada documento afetado (novos ∪ anteriores) pelas ligações reais (`invoiceCoverage`, a mesma regra de conciliar/anular) e grava pelo módulo invoices: coberta → `markReconciled` + `settle`; em parte → `markPartiallyReconciled` + `reopen`; sem movimento → `reopen` + `markUnreconciled`. `reconciliationWrite` passou a obrigatório.
- **Notas de crédito** seguem o mesmo caminho da conciliação simples (antes a função SQL pagava-as sem a marca do banco).
- Compatível com a função antiga (não usa o que ela deixava na fatura), por isso o código pode ser publicado antes ou com a migração. O estado das faturas deixa de estar na mesma transação que as ligações; se a gravação falhar a meio, `npm run bank:repair-reconciliation` repõe-no pelas ligações.
- Simulação a seco (2026-12-12, só leitura): 2 liquidações agrupadas, 4 documentos, todos com o estado de acordo com as ligações. A migração não altera dados.

### Um só modelo de ligação — F3a (2026-12-11, ADR-0051)

- Migração `20261231200000_bank_links_recurrence_occurrence` (rollback em `docs/migrations/rollback/`): `entity_type` aceita `recurrence_occurrence`; reconstrói as ligações a partir de `matched_entity_*` (só `justificado`; 20 movimentos na simulação a seco de 2026-12-11).
- **Escrita nos dois modelos:** `BankMovement.associatedOccurrenceId` (associação real, não sugestão) e o repositório de movimentos sincroniza a ligação de ocorrência sempre que grava (`syncOccurrenceLinks`; importação e `update`). As ligações de fatura e conta a pagar não são tocadas.
- **Leituras ainda pelo campo** (transição): DTOs do extrato/mês, fluxo de caixa/DRE, «A pagar» (`allocatedByEntity`) e a limpeza ao apagar fatura ignoram `recurrence_occurrence`. Passam para a tabela na F3b.
- **Correção:** voltar a conciliar com faturas um movimento que pagava uma ocorrência (simples ou liquidação agrupada) reabre a ocorrência e tira a ligação — antes ficava paga sem movimento.
- **Atenção:** este código grava `recurrence_occurrence` na tabela; correr o backend local (BD de produção) com ele antes de a migração estar aplicada faz falhar a gravação de movimentos associados a ocorrências.

### F3b — leituras pela tabela (2026-12-11)

- **Recorrências** (`SupabaseBankMovementLinkReadAdapter` do payable-recurrences) e **Fluxo de caixa / DRE** (`collectExpenseReferences`/`categorizeDebit`) leem as ocorrências pela tabela de ligações. O campo `matched_entity_*` só conta como associação fora do estado `sugestao` — antes a DRE tratava uma sugestão como documento aceite (0 casos em produção a 2026-12-11).
- Equivalência garantida por teste (`expense-categorizer.test.ts`): a mesma saída pela ligação ou pelo campo dá as mesmas partes e referências. Os 20 movimentos da migração têm uma ligação cada, pelo valor inteiro — os números não mudam.
- Continuam a usar o campo, dentro do próprio módulo (estado do agregado, escrito nos dois modelos): reabrir a ocorrência ao anular/limpar/eliminar extrato, validação de regras, sugestões do mês, `findDebitsWithoutDocument`. Os DTOs do extrato/mês e «A pagar» continuam sem o tipo novo (o frontend só conhece faturas e contas a pagar nas ligações).

### F4 — «a confirmar no banco» (2026-12-12, D3–D5 da spec `.scratch/financeiro-modular/spec.md`)

- **Regra única no kernel** (`src/kernel/money/bank-confirmation.ts`): `awaitsBankConfirmation` = `status = paid`, fatura (não nota de crédito), canal ≠ `off_bank` (dados antigos: numerário no texto livre), paga a partir de `HISTORICAL_CUTOFF` e o banco ainda não cobre o valor (> 1 cêntimo). O módulo invoices usa o mesmo corte e a mesma inferência do meio (já não tem cópia própria).
- **D3:** `SuggestInvoicePaymentsUseCase` inclui estas faturas (data candidata = a do pagamento). `ListPendingBankConfirmationsUseCase` junta-lhes o estado do extrato; nunca concilia sozinho.
- **D4 — sem prazo fixo:** `bank-confirmation-status.service.ts` só diz `no_movement_in_statement` quando o extrato cobre **o dia do pagamento e os 5 dias seguintes** (`BANK_CONFIRMATION_DAYS_AFTER`, para a transferência chegar) em **todas** as contas possíveis — a indicada ao pagar ou, sem ela, todas as ativas. Senão `waiting_statement`.
- **D5:** `MovementCandidate.awaitingBankConfirmation` marca, nos candidatos do movimento, a fatura que espera por ele; o painel avisa antes de classificar «sem fatura».
- Simulação a seco (só leitura, 2026-12-12): 2 faturas «a confirmar no banco», 1 com movimento compatível.

### F5 — reparar o estado de conciliação (2026-12-12)

- `RepairInvoiceReconciliationStatusUseCase` + `ReconciliationRepairPort` (`SupabaseReconciliationRepairAdapter`): recalcula (a escrita vai pela porta `SetInvoiceReconciliationStatusPort.setIfCurrent` do módulo invoices desde a F6b-1; faturas e contas a pagar lidas por `listForReconciliationRepair` / `listInvoiceLinks` dos donos desde a F6b-4) o `reconciliation_status` de cada fatura pelas ligações reais (da fatura e das parcelas ligadas) com `expectedReconciliationStatus` (a regra de conciliar/anular da F1). Só o estado de conciliação; nunca o pagamento.
- Comando: `ORG_ID=… npm run bank:repair-reconciliation[:dev]` — a seco por omissão; `APPLY=true BACKUP_FILE=…` grava (compara antes de escrever) depois de guardar a cópia (só ids e estados); `RESTORE_FILE=…` repõe.
- Origem provável dos casos: faturas conciliadas cujo extrato foi apagado/reimportado antes da F1 (apagar extrato não repunha o estado). Com `reconciled` sem ligações, a fatura nunca voltava a ser candidata e o movimento real ficava «sem fatura».

