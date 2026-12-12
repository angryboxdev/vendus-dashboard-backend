import type { InvoicePaymentSuggestion } from "../../services/invoice-payment-suggestions.service.js";
import type { BankConfirmationState } from "../../services/bank-confirmation-status.service.js";
import type { OrganizationId } from "../../../../../kernel/organization-id.js";
import type {
  JustificationType,
  MatchedEntityType,
  MovementType,
  ReconciliationStatus,
  RiskLevel,
} from "../../entities/bank-movement.js";
import type { StatementSourceType, StatementStatus } from "../../entities/bank-statement-import.js";
import type { MonthFigures } from "../../services/account-month-stats.service.js";
import type { MovementKind } from "../../services/movement-normalizer.service.js";
import type { StatementAccountHints, StatementAccountResolution } from "../out/statement-account-resolver.port.js";

// ─── Import ───────────────────────────────────────────────────────────────────

export interface ParsedMovement {
  bookingDate: Date;
  valueDate: Date;
  description: string;
  amount: number; // cents, absolute
  balanceAfter: number; // cents
  movementType: MovementType;
}

export interface ImportBankStatementCommand {
  organizationId: OrganizationId;
  /** If provided, links the import directly to this account (skips auto-detect). */
  bankAccountId?: string | null;
  bankName: string;
  accountNumber: string;
  periodStart: Date;
  periodEnd: Date;
  currency?: string;
  sourceType: StatementSourceType;
  sourceFileName?: string | null;
  openingBalance: number; // cents
  closingBalance: number; // cents
  movements: ParsedMovement[];
  /**
   * V2 (F3): extrato reconhecido sem conta escolhida — o banco e a conta são encontrados pelo IBAN/nº
   * ou criados automaticamente a partir destes dados.
   */
  autoAccount?: StatementAccountHints;
  /**
   * Os movimentos já vêm no sentido da conta (ex.: PDF do extrato do cartão: compra = saída, saldo =
   * −dívida). Sem isto, um ficheiro importado para um cartão de crédito é lido como «extrato da dívida»
   * (compra positiva) e invertido.
   */
  movementsInAccountSense?: boolean;
}

export interface ImportBankStatementResult {
  /** Movimentos novos conciliados logo na importação por «movimentos recorrentes» (regras). */
  autoClassifiedCount?: number;
  /** V2 (F3): o que aconteceu ao banco/conta quando vieram do extrato (`autoAccount`). */
  accountResolution?: StatementAccountResolution | null;
  id: string;
  bankAccountId: string | null;
  /** true when accountNumber matched a registered bank account automatically or via bankAccountId param */
  accountMatched: boolean;
  /** the accountNumber parsed from the file, so the UI can ask the user to link manually */
  parsedAccountNumber: string;
  bankName: string;
  accountNumber: string;
  importedMovementsCount: number;
  skippedDuplicates: number;
  calculatedClosingBalance: number;
  balanceDifference: number;
  reconciliationProgress: number;
  status: StatementStatus;
}

export interface ImportBankStatementPort {
  execute(command: ImportBankStatementCommand): Promise<ImportBankStatementResult>;
}

// ─── List ─────────────────────────────────────────────────────────────────────

export interface ListBankStatementsFilter {
  accountNumber?: string;
  status?: StatementStatus;
  from?: Date;
  to?: Date;
}

export interface ListBankStatementsQuery extends ListBankStatementsFilter {
  organizationId: OrganizationId;
}

export interface BankStatementSummary {
  id: string;
  bankAccountId: string | null;
  bankName: string;
  accountNumber: string;
  periodStart: Date;
  periodEnd: Date;
  currency: string;
  sourceType: StatementSourceType;
  importedMovementsCount: number;
  openingBalance: number;
  closingBalance: number;
  calculatedClosingBalance: number;
  balanceDifference: number;
  reconciliationProgress: number;
  status: StatementStatus;
  createdAt: Date;
}

export interface ListBankStatementsPort {
  execute(query: ListBankStatementsQuery): Promise<BankStatementSummary[]>;
}

// ─── Get ──────────────────────────────────────────────────────────────────────

export interface EntityLinkDto {
  id: string;
  entityType: "invoice" | "payable_entry";
  entityId: string;
  amountCents: number;           // entity's total at time of reconciliation
  allocatedAmountCents: number;  // portion of movement allocated to this entity
  entityLabel: string;
}

export interface BankMovementDto {
  id: string;
  bookingDate: Date;
  valueDate: Date;
  description: string;
  /** V2 (F4): descrição legível e tipo do movimento, por regras (`normalizeMovement`), calculados na leitura. */
  normalizedDescription: string;
  movementKind: MovementKind;
  amount: number;
  balanceAfter: number;
  currency: string;
  movementType: MovementType;
  reconciliationStatus: ReconciliationStatus;
  justificationType: JustificationType | null;
  riskLevel: RiskLevel;
  requiresDocument: boolean;
  documentUrl: string | null;
  matchedEntityType: MatchedEntityType | null;
  matchedEntityId: string | null;
  confidenceScore: number | null;
  notes: string | null;
  isResolved: boolean;
  costCenterGroupId: string | null;
  costCenterCategoryId: string | null;
  supplierId: string | null;
  vatRate: number | null;
  vatIncluded: boolean | null;
  entityLinks: EntityLinkDto[];
  reconciliationAmountDiff: number | null;
  /** Regra («movimento recorrente») que o conciliou automaticamente; null = manual/nenhuma. */
  classifiedByRuleId: string | null;
}

export interface BankStatementDetail extends BankStatementSummary {
  sourceFileName: string | null;
  movements: BankMovementDto[];
  statusCounts: Partial<Record<ReconciliationStatus, number>>;
}

export interface GetBankStatementFilter {
  reconciliationStatus?: ReconciliationStatus;
  movementType?: MovementType;
  riskLevel?: RiskLevel;
}

export interface GetBankStatementQuery {
  organizationId: OrganizationId;
  id: string;
  filter?: GetBankStatementFilter;
}

export interface GetBankStatementPort {
  execute(query: GetBankStatementQuery): Promise<BankStatementDetail | null>;
}

// ─── Reconcile movement ───────────────────────────────────────────────────────

export interface EntityLinkInput {
  entityType: "invoice" | "payable_entry";
  entityId: string;
  /** Amount of the movement allocated to this entity (cents). Must be > 0 and ≤ entity open balance. */
  allocatedAmountCents: number;
  /** supplierId — used to save the description→supplier learning hint. */
  supplierId?: string | null;
}

export interface ReconcileMovementCommand {
  organizationId: OrganizationId;
  movementId: string;
  /** One or more entities to link to this movement. */
  entityLinks: EntityLinkInput[];
}

export interface ReconcileMovementPort {
  execute(command: ReconcileMovementCommand): Promise<void>;
}

// ─── Unreconcile movement ──────────────────────────────────────────────────────

export interface UnreconcileMovementCommand {
  organizationId: OrganizationId;
  movementId: string;
}

export interface UnreconcileMovementPort {
  execute(command: UnreconcileMovementCommand): Promise<void>;
}

// ─── Classify movement ────────────────────────────────────────────────────────

export interface ClassifyMovementCommand {
  organizationId: OrganizationId;
  movementId: string;
  /**
   * `justify` (omissão) = justificar/conciliar; `classify` = só classificar (categoria obrigatória, fica à
   * espera da fatura); `clear` = remover a classificação e a conciliação.
   */
  mode?: "justify" | "classify" | "clear";
  /** Obrigatório em `justify`. */
  justificationType?: JustificationType;
  matchedEntityType?: MatchedEntityType;
  matchedEntityId?: string;
  riskLevel?: RiskLevel;
  notes?: string;
  documentUrl?: string;
  costCenterGroupId?: string;
  costCenterCategoryId?: string;
  supplierId?: string;
  vatRate?: number;
  vatIncluded?: boolean;
}

export interface ClassifyMovementPort {
  execute(command: ClassifyMovementCommand): Promise<void>;
}

// ─── Apply auto rules ─────────────────────────────────────────────────────────

export interface ApplyAutoRulesResult {
  statementImportId: string;
  appliedCount: number;
  reconciliationProgress: number;
}

export interface ApplyAutoRulesCommand {
  organizationId: OrganizationId;
  statementImportId: string;
}

export interface ApplyAutoRulesPort {
  execute(command: ApplyAutoRulesCommand): Promise<ApplyAutoRulesResult>;
}

// ─── Suggest matches ──────────────────────────────────────────────────────────

export interface MatchSuggestion {
  movementId: string;
  entityType: MatchedEntityType;
  entityId: string;
  entityLabel: string; // e.g. supplier name + invoice number
  confidence: number; // 0–1
}

export interface SuggestMatchesQuery {
  organizationId: OrganizationId;
  statementImportId: string;
}

export interface SuggestMatchesPort {
  execute(query: SuggestMatchesQuery): Promise<MatchSuggestion[]>;
}

// ─── Monthly reconciliation suggestions ────────────────────────────────────────
// Two independent suggestion sources for the "por conciliar" view of a month:
//  - entityMatches: same engine as FindMovementCandidatesPort (invoice/payable
//    matching by amount+date+hint), run for every pending movement in the month.
//  - repeatJustifications: movements whose (normalized) description matches a
//    movement classified without an invoice in a previous month for the same
//    account (e.g. a recurring salary transfer) — proposes repeating that
//    classification. Never overlaps with entityMatches for the same movement:
//    an entity match, when found, takes priority.

export interface MonthlyEntityMatchSuggestion {
  movementId: string;
  entityType: "invoice" | "payable_entry";
  entityId: string;
  entityLabel: string;
  amountCents: number;
  openBalanceCents: number;
  supplierId: string | null;
  confidence: number;
}

export interface RepeatJustificationSuggestion {
  movementId: string;
  /** The past movement this suggestion is copied from — shown to the user as "igual a …". */
  sourceMovementId: string;
  sourceDescription: string;
  sourceDate: string; // YYYY-MM-DD
  justificationType: JustificationType;
  costCenterGroupId: string | null;
  costCenterCategoryId: string | null;
  supplierId: string | null;
  notes: string | null;
  riskLevel: RiskLevel;
  vatRate: number | null;
  vatIncluded: boolean | null;
  /**
   * «refund»: a entrada parece devolver este gasto (`sourceMovementId` é a saída original) — sugere
   * «Devolução / estorno» com a categoria dela (pode vir sem categoria: o utilizador escolhe).
   */
  kind?: "repeat" | "refund";
}

/** Ocorrência de recorrência sem fatura (salário, renda, seguro…) que bate com o movimento (nome e valor). */
export interface MonthlyOccurrenceMatchSuggestion {
  movementId: string;
  occurrenceId: string;
  recurrenceName: string;
  supplierName: string;
  period: string; // YYYY-MM
  amountCents: number; // valor previsto (real ?? estimado)
  confidence: number;
  supplierId: string | null;
  costCenterGroupId: string | null;
  costCenterCategoryId: string | null;
  vatRate: number | null;
  vatIncluded: boolean | null;
}

export interface MonthlySuggestions {
  entityMatches: MonthlyEntityMatchSuggestion[];
  /** Recorrências sem fatura — conciliar deixa a ocorrência paga. */
  occurrenceMatches: MonthlyOccurrenceMatchSuggestion[];
  repeatJustifications: RepeatJustificationSuggestion[];
}

export interface GetMonthlySuggestionsQuery {
  organizationId: OrganizationId;
  bankAccountId: string;
  year: number;
  month: number;
}

export interface GetMonthlySuggestionsPort {
  execute(query: GetMonthlySuggestionsQuery): Promise<MonthlySuggestions>;
}

// ─── Create rule ──────────────────────────────────────────────────────────────

export interface CreateReconciliationRuleCommand {
  organizationId: OrganizationId;
  name: string;
  descriptionContains: string;
  movementType?: MovementType | null;
  /** Conta de origem («movimento recorrente» criado a partir de um movimento); null/omitido = todas as contas. */
  bankAccountId?: string | null;
  /** Valor fixo (cêntimos) ± margem; null/omitido = qualquer valor. */
  amountCents?: number | null;
  amountToleranceCents?: number;
  costCenterGroupId?: string | null;
  costCenterCategoryId?: string | null;
  supplierId?: string | null;
  vatRate?: number | null;
  vatIncluded?: boolean | null;
  /** Recorrência sem fatura (renda, salário): cada movimento paga a ocorrência do mês. Exige «contrato_recorrencia» e conta. */
  recurrenceId?: string | null;
  /** Só classifica (categoria para a DRE); o movimento fica à espera da fatura. */
  classifyOnly?: boolean;
  justificationType: JustificationType;
  /** Aplica já aos movimentos intocados da conta (todos os meses importados). Só com bankAccountId. */
  applyToExisting?: boolean;
  requiresDocument?: boolean;
  affectsDre?: boolean;
  affectsCashflow?: boolean;
  affectsProfitability?: boolean;
  riskLevel?: RiskLevel;
}

export interface ReconciliationRuleDto {
  id: string;
  name: string;
  descriptionContains: string;
  movementType: MovementType | null;
  bankAccountId: string | null;
  amountCents: number | null;
  amountToleranceCents: number;
  costCenterGroupId: string | null;
  costCenterCategoryId: string | null;
  supplierId: string | null;
  vatRate: number | null;
  vatIncluded: boolean | null;
  recurrenceId: string | null;
  classifyOnly: boolean;
  justificationType: JustificationType;
  requiresDocument: boolean;
  affectsDre: boolean;
  affectsCashflow: boolean;
  affectsProfitability: boolean;
  riskLevel: RiskLevel;
  isActive: boolean;
  createdAt: Date;
  /** Movimentos conciliados por esta regra (só na listagem). */
  usage?: { movementsCount: number; lastBookingDate: string | null };
}

/** Resultado de criar/alterar uma regra: quantos movimentos já existentes ficaram conciliados por ela. */
export interface ReconciliationRuleWriteResult extends ReconciliationRuleDto {
  appliedCount: number;
}

export interface CreateReconciliationRulePort {
  execute(command: CreateReconciliationRuleCommand): Promise<ReconciliationRuleWriteResult>;
}

// ─── Update rule ──────────────────────────────────────────────────────────────

export interface UpdateReconciliationRuleCommand {
  organizationId: OrganizationId;
  id: string;
  name?: string;
  descriptionContains?: string;
  /** null = deixa de ter valor fixo. */
  amountCents?: number | null;
  amountToleranceCents?: number;
  costCenterGroupId?: string | null;
  costCenterCategoryId?: string | null;
  supplierId?: string | null;
  vatRate?: number | null;
  vatIncluded?: boolean | null;
  /** null = deixa de estar ligada a uma recorrência. */
  recurrenceId?: string | null;
  classifyOnly?: boolean;
  justificationType?: JustificationType;
  isActive?: boolean;
  /** Depois de alterar, aplica aos movimentos intocados da conta da regra. */
  applyToExisting?: boolean;
}

export interface UpdateReconciliationRulePort {
  execute(command: UpdateReconciliationRuleCommand): Promise<ReconciliationRuleWriteResult>;
}

// ─── List rules ───────────────────────────────────────────────────────────────

export interface ListReconciliationRulesQuery {
  organizationId: OrganizationId;
  activeOnly?: boolean;
}

export interface ListReconciliationRulesPort {
  execute(query: ListReconciliationRulesQuery): Promise<ReconciliationRuleDto[]>;
}

// ─── Delete rule ──────────────────────────────────────────────────────────────

export interface DeleteReconciliationRuleCommand {
  organizationId: OrganizationId;
  id: string;
}

export interface DeleteReconciliationRulePort {
  execute(command: DeleteReconciliationRuleCommand): Promise<void>;
}

// ─── Close statement ──────────────────────────────────────────────────────────

export interface CloseStatementCommand {
  organizationId: OrganizationId;
  statementImportId: string;
}

export interface CloseStatementPort {
  execute(command: CloseStatementCommand): Promise<void>;
}

export interface DeleteBankStatementCommand {
  organizationId: OrganizationId;
  statementImportId: string;
}

export interface DeleteBankStatementPort {
  execute(command: DeleteBankStatementCommand): Promise<void>;
}

// ─── Upload movement document ─────────────────────────────────────────────────

export interface UploadMovementDocumentCommand {
  organizationId: OrganizationId;
  movementId: string;
  buffer: Buffer;
  filename: string;
  mimeType: string;
}

export interface UploadMovementDocumentPort {
  execute(command: UploadMovementDocumentCommand): Promise<{ documentUrl: string }>;
}

export interface UpdateStatementBalancesCommand {
  organizationId: OrganizationId;
  statementImportId: string;
  openingBalance: number;
  closingBalance: number;
}

export interface UpdateStatementBalancesPort {
  execute(command: UpdateStatementBalancesCommand): Promise<void>;
}

// ─── Link statement to bank account ──────────────────────────────────────────

export interface LinkStatementToAccountCommand {
  organizationId: OrganizationId;
  statementImportId: string;
  bankAccountId: string;
}

export interface LinkStatementToAccountPort {
  execute(command: LinkStatementToAccountCommand): Promise<void>;
}

// ─── Account calendar ─────────────────────────────────────────────────────────

/**
 * Um mês da vista anual (task «Conciliação bancária V2»): vêm sempre os 12 meses. Estado do extrato e da
 * conciliação independentes; fluxo de caixa pelos movimentos importados, não pela conciliação.
 */
export interface AccountMonthStat extends MonthFigures {
  year: number;
  month: number; // 1–12
  /** Há extrato mas não cobre o mês todo (os totais são só dos dias cobertos). */
  partialPeriod: boolean;
  /** @deprecated use `reconciledPercent` (dava 100 sem movimentos). Mantido para o frontend anterior durante o deploy. */
  salesReconciledPercent: number; // 0–100
  /** @deprecated use `reconciledPercent` (dava 100 sem movimentos). */
  expensesReconciledPercent: number; // 0–100
  /** @deprecated = `inflowCents`. */
  totalCreditCents: number;
  /** @deprecated = `outflowCents`. */
  totalDebitCents: number;
  /** @deprecated = `netCents`. */
  balanceCents: number;
}

export interface GetAccountCalendarQuery {
  organizationId: OrganizationId;
  bankAccountId: string;
  year: number;
}

export interface GetAccountCalendarPort {
  execute(query: GetAccountCalendarQuery): Promise<AccountMonthStat[]>;
}

// ─── Account month detail ─────────────────────────────────────────────────────

export interface DaySlot {
  date: string; // YYYY-MM-DD
  movements: BankMovementDto[];
  totalDebitCents: number;
  totalCreditCents: number;
  totalMovements: number;
  reconciledCount: number;
}

export interface GetAccountMonthDetailQuery {
  organizationId: OrganizationId;
  bankAccountId: string;
  year: number;
  month: number; // 1–12
}

export interface GetAccountMonthDetailPort {
  execute(query: GetAccountMonthDetailQuery): Promise<DaySlot[]>;
}

// ─── Find movement candidates ─────────────────────────────────────────────────

export interface MovementCandidate {
  entityType: "invoice" | "payable_entry";
  entityId: string;
  entityLabel: string;
  supplierId: string | null;
  amountCents: number;       // entity's full amount (total with VAT)
  openBalanceCents: number;  // unpaid balance = total - sum of existing allocations
  date: string;              // best available date (paid_at ?? due_date ?? invoice_date)
  confidence: number;
  /** Fornecedor aprendido ou nome do fornecedor na descrição do movimento. */
  nameMatched: boolean;
  /** Total ou saldo em aberto a ≤ 1 € do movimento. */
  amountMatched: boolean;
  /** Pontuação sem teto e sinais de data para ordenar e desempatar (ver `compareCandidates`). */
  rankScore: number;
  issuedLate: boolean;
  dueOnDay: boolean;
  nearestDays: number;
  /**
   * Fatura «Paga · a confirmar no banco» (paga à mão pela conta da empresa, à espera do extrato): este
   * movimento é provavelmente esse pagamento. O painel avisa antes de classificar «sem fatura» (D5).
   */
  awaitingBankConfirmation?: boolean;
}

export interface FindMovementCandidatesQuery {
  organizationId: OrganizationId;
  movementId: string;
}

export interface FindMovementCandidatesPort {
  execute(query: FindMovementCandidatesQuery): Promise<MovementCandidate[]>;
}

// ─── Get movements linked to invoice ──────────────────────────────────────────

export interface InvoiceLinkedMovement {
  movementId: string;
  bookingDate: string;          // YYYY-MM-DD
  description: string;
  allocatedAmountCents: number; // portion of the movement allocated to this invoice
  movementType: MovementType;
}

export interface GetMovementsLinkedToInvoiceQuery {
  organizationId: OrganizationId;
  invoiceId: string;
}

export interface GetMovementsLinkedToInvoicePort {
  execute(query: GetMovementsLinkedToInvoiceQuery): Promise<InvoiceLinkedMovement[]>;
}

// ─── Search recurrence occurrence candidates ──────────────────────────────────

export interface OccurrenceCandidateDto {
  id: string;
  recurrenceId: string;
  recurrenceName: string;
  supplierId: string | null;
  supplierName: string;
  period: string;             // YYYY-MM
  effectiveAmountCents: number;
  dueDate: string;            // YYYY-MM-DD
  status: string;
  /** Classificação da recorrência-mãe, para auto-preencher o drawer (só campos ainda vazios). */
  costCenterGroupId: string | null;
  costCenterCategoryId: string | null;
  vatRate: number | null;
  vatIncluded: boolean | null;
}

export interface SearchOccurrenceCandidatesQuery {
  organizationId: OrganizationId;
  q?: string;
  dateFrom?: string; // YYYY-MM-DD
  dateTo?: string;   // YYYY-MM-DD
  /** Normalmente a bookingDate do movimento a justificar — usada para ORDENAR os resultados por proximidade (nunca para os excluir). */
  referenceDate?: string; // YYYY-MM-DD
  limit?: number;
}

export interface SearchOccurrenceCandidatesPort {
  execute(query: SearchOccurrenceCandidatesQuery): Promise<OccurrenceCandidateDto[]>;
}

// ─── Get open balances for multiple invoices ───────────────────────────────────

export interface GetInvoiceOpenBalancesQuery {
  organizationId: OrganizationId;
  invoiceIds: string[];
}

/**
 * Returns the remaining open balance (cents) for each invoice ID.
 * Invoices with no links have an open balance equal to their totalWithVat.
 * Result key is the invoiceId.
 */
export interface GetInvoiceOpenBalancesPort {
  execute(query: GetInvoiceOpenBalancesQuery): Promise<Record<string, number>>;
}

export interface SuggestInvoicePaymentsQuery {
  organizationId: OrganizationId;
  invoiceIds: string[];
  /** YYYY-MM-DD (data civil da organização). */
  today: string;
}

/**
 * «Possíveis pagamentos no banco» das faturas com mais de 30 dias de atraso (as outras são ignoradas).
 * Só leitura; resultado por id de fatura. Ver `invoice-payment-suggestions.service.ts`.
 */
export interface SuggestInvoicePaymentsPort {
  execute(query: SuggestInvoicePaymentsQuery): Promise<Record<string, InvoicePaymentSuggestion[]>>;
}

export interface ListPendingBankConfirmationsQuery {
  organizationId: OrganizationId;
  /** YYYY-MM-DD (data civil da organização). */
  today: string;
}

/** Uma fatura «Paga · a confirmar no banco» e o que o extrato diz dela (F4, D3/D4). */
export interface PendingBankConfirmationDto {
  invoiceId: string;
  /** Para a pista aprendida (fornecedor ↔ descrição) ao confirmar, como no painel do movimento. */
  supplierId: string | null;
  supplierName: string;
  invoiceNumber: string;
  /** YYYY-MM-DD: data do pagamento à mão (ou da fatura, sem data guardada). */
  paidAt: string;
  /** O que o banco ainda não cobriu (cêntimos). */
  openCents: number;
  state: BankConfirmationState;
  /** Movimentos compatíveis (os mesmos de «Possíveis pagamentos no banco»). Vazio fora de `movement_found`. */
  suggestions: InvoicePaymentSuggestion[];
}

/** Faturas pagas à mão pela conta da empresa que esperam pelo extrato. Só leitura; confirmar = conciliar. */
export interface ListPendingBankConfirmationsPort {
  execute(query: ListPendingBankConfirmationsQuery): Promise<PendingBankConfirmationDto[]>;
}

// ─── Grouped settlement ("Liquidação agrupada") ───────────────────────────────
// One bank movement settling N documents (invoices + credit notes) from the
// same supplier at once. See the module README, section "Liquidação
// agrupada", for the full design (subset-sum matcher, RPC-backed atomic
// confirm, stale-document detection).

export interface GroupedSettlementDocDto {
  entityId: string;
  documentType: "invoice" | "credit_note";
  entityLabel: string;
  supplierId: string | null;
  /** Signed cents: positive for invoices, negative for credit notes. */
  openBalanceCents: number;
  invoiceDate: string; // YYYY-MM-DD
  dueDate: string | null; // YYYY-MM-DD
  isOverdue: boolean;
  /** true when this document's best date (dueDate ?? invoiceDate) is on/before the movement's booking date. */
  isBeforeMovementDate: boolean;
}

export interface GroupedSettlementCombinationDto {
  docs: GroupedSettlementDocDto[];
  documentCount: number;
  invoiceCount: number;
  creditNoteCount: number;
  /** Sum of the positive (invoice) open balances in this combination. */
  invoiceTotalCents: number;
  /** Sum of the negative (credit note) open balances in this combination (≤ 0). */
  creditNoteTotalCents: number;
  /** invoiceTotalCents + creditNoteTotalCents — always equals the movement's amount for a combination returned here. */
  netTotalCents: number;
  /** Always true — only true 0-cent-difference combinations are ever surfaced (see matcher service doc comment). */
  isExactMatch: true;
  /** Presente quando a combinação é um documento de pagamento com várias faturas (ex.: águas + resíduos, emitentes diferentes). */
  paymentGroupId?: string;
}

export interface GetGroupedSettlementSuggestionsQuery {
  organizationId: OrganizationId;
  movementId: string;
}

export interface GetGroupedSettlementSuggestionsResult {
  movementId: string;
  movementAmountCents: number;
  currency: string;
  supplierId: string | null;
  supplierName: string | null;
  /** Simple 1:1 match, tried first — reuses FindMovementCandidatesPort's own scoring/currency-filtering. Present only when its openBalanceCents matches the movement exactly. */
  singleExactMatch: MovementCandidate | null;
  /** Best-ranked exact-sum combination (task's 4-level tie-break), or null when none was found. Null whenever `singleExactMatch` is present — combinatorics are skipped once a simple match exists (task section 7: "try simple 1:1 match first"). */
  primaryCombination: GroupedSettlementCombinationDto | null;
  /** Other exact-sum combinations found, ranked after the primary one. Non-empty ⇒ "Foram encontradas várias combinações possíveis" (task section 13). */
  alternateCombinations: GroupedSettlementCombinationDto[];
  /** Full eligible pool (same supplier/currency/open/compatible-type/on-or-before-movement-date) for manual multi-select search — already filters out fully-settled documents. */
  eligibleDocuments: GroupedSettlementDocDto[];
  /** How many eligible documents existed before the ~40 cap was applied to the combinatorics; null when no capping occurred. */
  totalEligibleBeforeCap: number;
  candidatePoolCap: number;
}

export interface GetGroupedSettlementSuggestionsPort {
  execute(query: GetGroupedSettlementSuggestionsQuery): Promise<GetGroupedSettlementSuggestionsResult>;
}

export interface GroupedEntityLinkInput {
  entityId: string;
  documentType: "invoice" | "credit_note";
  /** Signed cents: positive for invoices, negative for credit notes — the portion of this document's open balance being settled now. */
  allocatedAmountCents: number;
  /** The open balance the caller observed when building the selection — revalidated server-side before writing; a mismatch rejects the whole operation (see StaleDocumentBalanceError). */
  expectedOpenBalanceCents: number;
}

export interface ConfirmGroupedSettlementCommand {
  organizationId: OrganizationId;
  movementId: string;
  entityLinks: GroupedEntityLinkInput[];
}

export interface ConfirmGroupedSettlementResult {
  movementId: string;
  reconciliationStatus: ReconciliationStatus;
}

/**
 * Atomically settles a movement against N documents (invoices/credit notes).
 * Backed by the `fn_reconcile_movement_grouped` RPC — see the module README
 * for why this is a distinct write path from `ReconcileMovementPort` (which
 * remains the simple, non-credit-note, non-transactional path).
 */
export interface ConfirmGroupedSettlementPort {
  execute(command: ConfirmGroupedSettlementCommand): Promise<ConfirmGroupedSettlementResult>;
}

/**
 * Extrato parcial sem saldos (ex.: «Consulta de movimentos» do Millennium em XLSX/PDF): saldos de
 * abertura e de fecho a partir do que a conta já tem (último extrato anterior + movimentos gravados
 * depois dele). `null` quando a conta não tem extrato anterior — o utilizador indica os saldos.
 */
export interface ResolvePartialStatementBalancesPort {
  execute(
    organizationId: OrganizationId,
    bankAccountId: string,
    movements: { bookingDate: Date; amount: number; movementType: "debit" | "credit" }[],
  ): Promise<{ openingBalance: number; closingBalance: number } | null>;
}
