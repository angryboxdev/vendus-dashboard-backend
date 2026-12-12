# Financeiro interligado: uma só verdade por informação

Status: aprovado 2026-12-11 (grilling) — F0, F1, F2, F3a, F3b e F4 feitas, F5 aplicada em produção 2026-12-12 (15 faturas), F6a (frontend) feita; F6b-1 (escritas por portas) feita 2026-12-12; F6b-2 (função SQL) preparada, migração 20261231210000 por aplicar; F6b-3 (cash-flow), F6b-4 (bank-statements), F6b-5 (payable-recurrences), F6b-6 (invoices), F6b-7 (payable-entries) e F6b-8 (financial-base, bank-accounts; Stock em «porta aberta») feitas 2026-12-12; migração 20261231200000 por aplicar
Ramo: `faturas-v2` (backend; frontend no ramo de mesmo nome quando houver alterações)
Âmbito: **funcionamento**, não visual. Faturas, Recorrências (incl. empréstimos), Bancos/Conciliação,
Fluxo de caixa + DRE, Contabilidade/IVA. Stock e Fechos de caixa ficam fora.

## 1. Decisões (utilizador, 2026-12-11)

| # | Decisão |
|---|---|
| D1 | **Sem interruptores por módulo.** Tudo vem ligado por omissão e a informação fica sempre amarrada. Os módulos passam a falar entre si só por portas, para que um interruptor futuro (SaaS) seja só acrescentar — mas não se constrói agora. Um módulo ligado sem dados (ex.: sem extratos) tem de funcionar bem. |
| D2 | **Pago à mão vs banco (ADR-0047):** o pagamento à mão é a verdade até haver movimento; associar o movimento **confirma**, sem mudar a data. A fatura paga à mão com a conta da empresa fica «Paga · a confirmar no banco». |
| D3 | **Ao importar o extrato**, as faturas «a confirmar no banco» com movimento de mesmo valor e data próxima aparecem no topo como «Confirmar pagamento» (1 clique, **nunca automático**). «Possíveis pagamentos» (B8) passa a incluir as pagas à mão. |
| D4 | **Alerta «a confirmar»** como na ADR-0047: quando chega o extrato que cobre a data do pagamento e não há movimento compatível — **não** por prazo fixo (rejeitado na ADR por dar falsos alarmes). |
| D5 | **Classificar «sem fatura»** um movimento que bate certo com uma fatura «a confirmar no banco» → aviso antes (evita contar a dobrar e a fatura ficar por confirmar para sempre). |
| D6 | **Ocorrência com fatura: a fatura manda.** Pagar a ocorrência paga a fatura (pela porta das faturas); a ocorrência mostra o estado da fatura. Sem fatura, a ocorrência tem o seu próprio pagamento. |
| D7 | **Um só modelo de ligação movimento ↔ documento** (ADR-0051): as ocorrências passam a usar `bank_movement_entity_links`, como as faturas. |
| D8 | **Categoria na DRE:** se o movimento tem documento associado, vale a categoria do documento. *Já é assim:* conciliar limpa a classificação própria do movimento (`bank-movement.ts` `multiReconcile`). Falta confirmar o caminho agrupado (SQL). |
| D9 | **Dados antigos:** contagem só de leitura → correção com simulação a seco → aprovação. |
| D10 | **Fora desta revisão:** pagamento por compensação, compromissos gravados no servidor, página real «A pagar». |
| D11 | **Parcelas (`payable-entries`):** o glossário já diz que «A pagar» as substitui. Não se desenvolvem; associar um movimento a uma parcela passa a pagá-la pela porta das faturas enquanto existirem (proposta — ver §5). |

## 2. Mapa de hoje (verificado no código, 2026-12-11)

### 2.1 Caminhos que põem uma fatura «paga»

| Caminho | Atualiza ocorrência / parcela? | Problema |
|---|---|---|
| `PATCH /invoices/:id/paid` (`MarkInvoicePaidUseCase`) | sim / sim | — (caminho certo) |
| Conciliação de um movimento → `SettleInvoiceFromBankUseCase` | sim / sim | escreve `reconciliation_status` diretamente a partir de bank-statements |
| Conciliação agrupada (`fn_reconcile_movement_grouped`, SQL) | via cascata | **SQL grava `invoices.status`/`paid_at` diretamente** |
| Parcela marcada paga → porta `markInvoicePaid` | sim / sim | — |
| Débito direto (cron `process-direct-debits`) | **não** / sim | ocorrência fica por pagar |
| `PATCH /:id/status` = `paid` (`SetInvoiceStatus`) | **não** / sim | **sem `paid_at` nem meio** |
| Confirmar importação com «já paga» | **não** / **não** | — |
| Ocorrência marcada paga (`/occurrences/:id/pay`) | — | **a fatura ligada nunca fica paga** |
| Movimento associado a uma parcela | **nada muda** | parcela e fatura ficam por pagar |

### 2.2 Desfazer
- Anular associação: reabre só o que foi pago pelo banco (pagamento à mão sobrevive ✅), mas
  **`markUnreconciled` grava `pending_reconciliation` em vez de `none`** (adapter e SQL) → a DRE só conta
  como «por pagar» faturas com `none` → **a fatura sai da DRE**.
- `reopenBankPayment` não limpa `reconciliation_status` nem a conta de pagamento.
- `PATCH /status` de volta a por pagar não reabre ocorrência/parcela nem limpa `paid_at`.

### 2.3 Conciliação
- Faturas e parcelas: tabela de ligações (N:N, valores parciais). Ocorrências: campo único
  `bank_movements.matched_entity_*` (1:1). Dois modelos.
- **Notas de crédito:** a cobertura é `totalAllocated >= totalWithVat - 1` com total negativo → sempre
  verdade → qualquer associação parcial conta como «conciliada». O SQL usa `abs()`: os dois caminhos discordam.
- «Pago pelo banco» é reconhecido pelo texto em `payment_notes` — editar as notas quebra a reabertura.

### 2.4 Quem lê o quê
- Fluxo de caixa / DRE / Controle geral: leem **diretamente** as tabelas de faturas, linhas, ocorrências,
  contratos, parcelas e banco. Sem extrato não há gasto real (coerente).
- DRE «faturas por pagar»: `status in (pending, overdue)` **e** `reconciliation_status = none` → ignora
  pagamentos parciais (banco ou à mão) e as reabertas com o bug acima.
- Contabilidade/IVA: por portas; não depende de pagamento nem banco.
- Frontend: Faturas V2 pede saldos em aberto a Bancos **sem tratar erro** (falha a página toda).

### 2.5 Contagem nos dados (2026-12-11, só leitura, 1 organização com casos)
| Caso | Nº |
|---|---:|
| Por pagar, sem ligações, estado ≠ `none` (sai da DRE) | 1 |
| Por pagar com ligação parcial / com pagamento manual parcial | 0 / 0 |
| NC «conciliada» sem cobertura total | 0 |
| Paga sem data | 0 |
| Fatura paga ↔ ocorrência por pagar (ambos sentidos) | 0 |
| Fatura paga ↔ parcela por pagar (ambos sentidos) | 0 |
| Paga à mão sem movimento total (a confirmar / fora do banco / histórico) | 51 |
| Parcelas: pagas 54, pendentes 18, canceladas 8; sem fatura 14; com movimento 6 | 80 |
| Movimentos ligados a ocorrência pelo campo único (a migrar em D7) | 20 |

Os bugs existem no código mas quase não estragaram dados: corrigir agora é barato.

## 3. Fases

Cada fase: testes verdes → relatório → autorização para a seguinte. Migrações e produção só com aprovação.

| Fase | Conteúdo | Migração |
|---|---|---|
| **F1 — bugs da conciliação** | anular → `none` quando não resta cobertura (adapter + SQL); cobertura das NC por valor absoluto (alinhar com SQL); `reopenBankPayment` limpa conciliação; DRE «por pagar» pelo valor em dívida (ligações + pagamento manual parcial), não pelo `reconciliation_status` | só a função SQL (`create or replace`) |
| **F2 — um só caminho para «paga»** | ocorrência com fatura paga a fatura (D6); `SetInvoiceStatus` deixa de aceitar `paid` (usa Registar pagamento); débito direto e confirmar importação passam pelo mesmo caso de uso que sincroniza ocorrência/parcela; parcela associada a movimento paga-se (D11); SQL agrupado deixa de gravar `invoices.status` | função SQL |
| **F3 — um só modelo de ligação** (D7, ADR-0051) | `entity_type = recurrence_occurrence` nas ligações; reconstruir as 20 ligações; leituras (cash-flow, recorrências) passam a usar a tabela | sim (aditiva + backfill) |
| **F4 — «a confirmar no banco»** (D3–D5) | «Confirmar pagamento» no topo após importação; B8 inclui pagas à mão; alerta por extrato que cobre a data; aviso ao classificar sem fatura | não |
| **F5 — dados antigos** (D9) | corrigir o que a contagem mostrar depois de F1–F3 (hoje: 1 fatura), a seco primeiro | só dados, com aprovação |
| **F6 — fronteiras** (D1) | cash-flow e outros deixam de ler/escrever tabelas de outros módulos; passam por portas. Frontend: erros de outra área não derrubam a página | não |

## 4. Riscos
- F1 muda a DRE «por pagar» (passa a contar parciais): hoje 0 casos, mas confirmar com a conferência.
- F2 muda o comportamento de `/occurrences/:id/pay` com fatura: o frontend tem de mostrar que a fatura também fica paga.
- F3 toca o caminho mais usado da conciliação: testes de integração + simulação a seco nos 20 movimentos.

## 5. Em aberto
- **D11 — parcelas:** confirmar se se encerram (migrar para «A pagar») ou se continuam com o comportamento de D11. 14 não têm fatura.
- ~~Ocorrência que exige fatura paga antes de a fatura chegar~~ — **resolvido** (c12d5124, F2): vale a adenda da
  ADR-0047; paga-se com o aviso «falta a fatura» e a fatura que chega depois fica paga na mesma data.

## F4 — decisões de implementação (2026-12-12)

- «No topo após importar» (D3): painel nas páginas de Bancos e da conta (o separador «A pagar» só existe no protótipo); atualiza depois de cada importação. «Confirmar» = conciliar, 1 clique; nível 3 (só o valor) nunca se confirma daqui.
- D4: o extrato tem de cobrir o dia do pagamento e os **5 dias seguintes** (tempo da transferência) em todas as contas possíveis (a indicada ao pagar ou todas as ativas). Não há prazo fixo.
- D5: aviso no painel de classificação; um segundo clique classifica mesmo assim.

## F5 — simulação a seco (2026-12-12, só leitura)

Regra: o estado de conciliação segue as ligações reais (fatura + parcelas ligadas): coberta → `reconciled`; parte → `partially_reconciled`; nada → `pending_reconciliation` (paga à mão) ou `none`.
- 10 `reconciled` → `pending_reconciliation`: pagas à mão antes do corte, sem movimento (provável extrato apagado/reimportado antes da F1). 10 têm débito livre compatível → voltam a ser sugeridas na conciliação (nada se liga sozinho). O estado visível não muda («Paga (histórico)»).
- 4 `none` → `pending_reconciliation` (pagas à mão; só coerência).
- 1 `pending_reconciliation` → `none` (por pagar, A1).
- 1 `reconciled` coberta pela parcela ligada: fica.

## F6 — fronteiras (2026-12-12)

**F6a feita (frontend):** saldos do banco sem resposta já não derrubam as Faturas (aviso com a mensagem exata); leitura falhada não fica guardada nem deixa a página a carregar.

**F6b — inventário do backend (adapters que tocam tabelas de outro módulo): 27.**

Escritas noutro módulo (o risco maior para «um só caminho»):
- invoices → `recurring_occurrences` (`supabase-occurrence-sync`: paga/reabre a ocorrência sem passar pela entidade — ignora p.ex. «falta a fatura»);
- invoices → `payable_entries` e payable-recurrences → `payable_entries` (`supabase-payable-entry-write`, dois);
- bank-statements → `invoices.reconciliation_status` (`supabase-invoice-reconciliation-write`, `supabase-reconciliation-repair`);
- SQL `fn_reconcile_movement_grouped` → `invoices.status`/`paid_at` (precisa de migração).

Leituras (22): cash-flow 5 (a maior: `supabase-expense-source-read` lê 7 tabelas de 4 módulos), bank-statements 4, payable-recurrences 4, invoices 9, payable-entries 1.

**F6b-1 feita (2026-12-12, sem migrações nem rotas):** as 4 escritas passam pelo dono da tabela — ocorrências por `SyncOccurrencePaymentFromInvoicePort` (pela entidade; ao reabrir limpa também método/notas/conta), contas a pagar por `InvoicePayablesPort` (SQL movido para o payable-entries, igual), estado de conciliação por `SetInvoiceReconciliationStatusPort` (SQL movido para o invoices, igual; também a reparação F5). Removido o `PayableEntryWritePort` do payable-recurrences (nunca usado). Testes de equivalência com fakes.

**F6b-2 preparada (2026-12-12):** migração `20261231210000_grouped_settlement_no_invoice_writes` (por aplicar; rollback repõe a função de `20260930130000`) — a liquidação agrupada deixa de gravar `reconciliation_status`/`status`/`paid_at` nas faturas; o decorador calcula a cobertura pelas ligações e grava pelas portas das Faturas (notas de crédito como na conciliação simples). Código compatível com a função antiga. Simulação a seco: 2 liquidações agrupadas, 4 documentos, 0 diferenças; a migração não altera dados.

**F6b-3 feita (2026-12-12, sem migrações nem rotas):** o cash-flow deixou de ler tabelas de outros módulos — 5 adapters (movimentos, fontes de despesa, catálogo, IVA médio, saldos) passaram a delegar em portas de entrada de 6 donos (bank-statements, invoices, payable-entries, payable-recurrences, bank-accounts, financial-base), com o SQL movido sem alterações. Comparação a seco antes/depois do que os adapters devolvem (5 organizações, jun–dez 2026): igual byte a byte. Ficam por migrar as leituras cruzadas de bank-statements (4), payable-recurrences (4), invoices (9) e payable-entries (1).

**F6b-4 feita (2026-12-12, sem migrações nem rotas):** o bank-statements deixou de ler tabelas de outros módulos — faturas (`InvoiceBankMatchReadPort`), contas a pagar (`PayableBankMatchReadPort`) e ocorrências (`OccurrenceBankMatchReadPort`) pelos donos, incluindo as leituras do comando de reparação. SQL movido sem alterações; comparação a seco antes/depois (5 organizações: candidatos de 60 movimentos, por id, por fornecedor, pesquisa de ocorrências, a confirmar no banco, cobertura da reparação) igual byte a byte. Ficam por migrar: payable-recurrences 4, invoices 9, payable-entries 1.

**F6b-5 feita (2026-12-12, sem migrações nem rotas):** o payable-recurrences deixou de ler tabelas de outros módulos — faturas (`RecurrenceInvoiceReadPort`), banco (`RecurrenceBankReadPort`: movimentos das ocorrências e valor ligado às faturas) e colaboradores (`EmployeeDirectoryPort`, módulo people), por fábricas à parte (este módulo é criado antes desses no `server.ts`). SQL movido sem alterações; comparação a seco antes/depois igual byte a byte (as ligações de ocorrências só existem depois da migração 20261231200000 — teste unitário cobre a passagem). Outros módulos de RH também leem `hr_employees` diretamente (fora do âmbito do financeiro). Ficam por migrar: invoices 9, payable-entries 1.

**F6b-6 feita (2026-12-12, sem migrações nem rotas):** o módulo invoices deixou de ler e escrever tabelas de outros módulos — subcategorias, catálogo, fornecedores e organização (`InvoiceLookupsPort`, financial-base), ligações do banco (`InvoiceBankAccessPort`, bank-statements — inclui a **escrita** da limpeza ao apagar/renumerar uma fatura, que faltava no inventário), contas a pagar do razão e candidatas a obrigação (`PayableInvoiceSupportPort`, payable-entries) e sugestão de categoria pela recorrência (`SupplierCategoryHintPort`, payable-recurrences). Fábricas à parte (`createInvoiceLookups`, `createInvoiceBankAccess`, `createPayableInvoiceSupport`), também usadas pelo job de conferência. SQL movido sem alterações; comparação a seco igual byte a byte (5 organizações). `ai_usage_daily` é partilhada e fica fora. Fica por migrar: payable-entries 1.

**F6b-7 feita (2026-12-12, sem migrações nem rotas):** o payable-entries lê a fatura ligada pela `PayableInvoiceReadPort` do invoices (`payableInvoiceRead`), em vez da tabela `invoices`. SQL movido sem alterações; comparação a seco igual byte a byte (5 organizações, todas as faturas). Com isto, os 5 módulos do inventário (cash-flow, bank-statements, payable-recurrences, invoices, payable-entries) só leem e escrevem as suas tabelas. Leituras cruzadas que o inventário da F6b não apanhou (encontradas na verificação final, por migrar com autorização): financial-base → `invoices`/`invoice_lines` (estatísticas e planeamento do fornecedor), `bank_movement_entity_links` (pagamentos no extrato do fornecedor), `stock_items`/`stock_purchase_reviews`/`stock_review_lines` (Stock) e `locations`; bank-accounts → `bank_statement_imports` (contar extratos antes de apagar uma conta).

**F6b-8 feita (2026-12-12, sem migrações nem rotas):** a financial-base lê as faturas do fornecedor pelo invoices (`SupplierInvoicesReadPort`: totais, lista, linhas compradas, planeamento) e os pagamentos do extrato do fornecedor pelo bank-statements (`InvoicePaymentLinksPort`); o bank-accounts conta os extratos de uma conta pelo bank-statements (`AccountStatementsCountPort`). Stock: **«porta aberta»** (decisão do utilizador) — a financial-base declara `SupplierStockReadPort`, servida por agora por `SupabaseSupplierStockReadAdapter` (ainda lê `stock_items`/`stock_purchase_reviews`/`stock_review_lines`); trocar só esse adapter quando se tratar do Stock. `locations` fica também para depois. Comparação a seco: o código antigo e o novo, corridos ao mesmo tempo, dão o mesmo resultado byte a byte (5 organizações); a primeira fotografia diferia só na ordem de 3 listas sem `ORDER BY`, porque a BD mudou a ordem física entre execuções (o código antigo também mudou entre as suas duas execuções). Com isto, os 7 módulos do financeiro só tocam nas suas tabelas, menos as duas exceções acima.

Proposta: F6b-1 as escritas por portas de entrada do dono (ligadas em `server.ts`), F6b-2 a função SQL (migração), F6b-3 as leituras do cash-flow, depois as restantes, módulo a módulo. Sem mudança de comportamento; cada passo com teste de equivalência.

