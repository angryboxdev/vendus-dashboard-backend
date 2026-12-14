export class InvoiceNotFoundError extends Error {
  constructor(id: string) {
    super(`Invoice not found: ${id}`);
    this.name = "InvoiceNotFoundError";
  }
}

export class InvoiceLineNotFoundError extends Error {
  constructor(id: string) {
    super(`Invoice line not found: ${id}`);
    this.name = "InvoiceLineNotFoundError";
  }
}

export class InvoiceAlreadyCancelledError extends Error {
  constructor(id: string) {
    super(`Invoice is already cancelled: ${id}`);
    this.name = "InvoiceAlreadyCancelledError";
  }
}

/** Tipos de documento (QR fiscal, campo D) aceites como fatura de compra. */
export const ACCEPTED_FISCAL_DOCUMENT_TYPES = ["FT", "FS", "FR", "NC", "ND"] as const;

const DOCUMENT_TYPE_NAMES: Record<string, string> = {
  PF: "fatura pró-forma", OR: "orçamento", NE: "nota de encomenda", FO: "folha de obra", CM: "consulta de mesa",
  GT: "guia de transporte", GR: "guia de remessa", GA: "guia de movimentação de ativos", GC: "guia de consignação",
  GD: "guia de devolução", RC: "recibo (IVA de caixa)", RG: "recibo", FC: "fatura de consignação", CC: "crédito de consignação",
};

/** O QR diz que o documento não é uma fatura (pró-forma, orçamento, guia, recibo…): não se lança. */
export class NotAFiscalInvoiceError extends Error {
  constructor(readonly documentType: string) {
    super(
      `Documento não aceite: ${DOCUMENT_TYPE_NAMES[documentType] ?? `tipo «${documentType}»`} (${documentType}). ` +
        "Só são aceites faturas (FT, FS, FR), notas de crédito (NC) e notas de débito (ND) — este documento não gera conta a pagar.",
    );
    this.name = "NotAFiscalInvoiceError";
  }
}

/** O ficheiro enviado como obrigação não é um documento de cobrança reconhecido (Finanças / Segurança Social). */
export class NotAPaymentDocumentError extends Error {
  constructor(detail = "O ficheiro não é um documento de cobrança reconhecido (Finanças — retenções na fonte, ou Segurança Social — referência para pagamento).") {
    super(detail);
    this.name = "NotAPaymentDocumentError";
  }
}

/** Já existe uma obrigação que é claramente esta (mesmo número/referência, ou mesmo valor e prazo). */
export class ObligationAlreadyRegisteredError extends Error {
  constructor(readonly existing: { invoiceId: string | null; label: string; supplierName: string }[]) {
    super("Esta obrigação já está registada no Financeiro. Abra o registo existente em vez de criar outro.");
    this.name = "ObligationAlreadyRegisteredError";
  }
}

export class DuplicateInvoiceError extends Error {
  constructor(invoiceNumber: string, supplierName: string) {
    super(`Já existe uma fatura "${invoiceNumber}" para o fornecedor "${supplierName}"`);
    this.name = "DuplicateInvoiceError";
  }
}

export class ChannelRequiredError extends Error {
  constructor(categoryId: string) {
    super(`Canal obrigatório para a subcategoria: ${categoryId}`);
    this.name = "ChannelRequiredError";
  }
}

export class LineDetailModeError extends Error {
  constructor(invoiceId: string) {
    super(`A fatura ${invoiceId} está em modo simples. Ative o modo detalhado antes de adicionar linhas.`);
    this.name = "LineDetailModeError";
  }
}

export class LinesTotalMismatchError extends Error {
  constructor(invoiceId: string) {
    super(`A soma das linhas da fatura ${invoiceId} não coincide com os totais do cabeçalho (tolerância: 0,01 EUR).`);
    this.name = "LinesTotalMismatchError";
  }
}

export class InvoiceAlreadyReconciledError extends Error {
  constructor(id: string) {
    super(`A fatura ${id} já está conciliada.`);
    this.name = "InvoiceAlreadyReconciledError";
  }
}

export class InvoiceNotPaidError extends Error {
  constructor(id: string) {
    super(`A fatura ${id} ainda não foi paga. Só é possível conciliar faturas pagas.`);
    this.name = "InvoiceNotPaidError";
  }
}

/**
 * Override de dedutibilidade de IVA por linha (módulo Contabilidade) — a
 * subcategoria só sugere; um override explícito (0-100) exige sempre motivo.
 */
export class InvalidDeductibilityOverrideError extends Error {
  constructor(reason: "range" | "reason_required", percentage: number) {
    super(
      reason === "range"
        ? `Percentagem dedutível inválida: ${percentage} (tem de estar entre 0 e 100)`
        : "É obrigatório indicar o motivo quando a percentagem dedutível diverge da sugestão da subcategoria",
    );
    this.name = "InvalidDeductibilityOverrideError";
  }
}

/**
 * Módulo Stock (Compra por rever, D10) — a fatura já foi incluída no stock
 * (a revisão associada tem movimentos reais aplicados); editar o impacto em
 * stock ou descartar as linhas detalhadas ficaria inconsistente com esses
 * movimentos. Bloqueia sempre, nunca aceita confirmação.
 */
export class InvoiceLinesLockedByAppliedStockReviewError extends Error {
  // Mensagem sem o id interno: é mostrada tal e qual a quem edita a fatura.
  constructor(_invoiceId: string) {
    super(
      "Esta fatura já deu entrada no stock (em «Compras por rever»), por isso não se podem mudar as linhas, o impacto no stock nem apagá-la. A classificação de cada linha continua editável no separador «Linhas»; para o resto, anule primeiro a entrada no Stock.",
    );
    this.name = "InvoiceLinesLockedByAppliedStockReviewError";
  }
}

/**
 * Módulo Stock (Compra por rever, D10) — a fatura tem uma revisão associada
 * ainda não aplicada; a alteração pedida (mudar `stockReviewOverride` ou
 * descartar linhas detalhadas) removeria essa revisão. Nunca bloqueia nem
 * descarta silenciosamente — exige confirmação explícita do utilizador
 * (`confirmRemoveStockReview: true`) antes de prosseguir.
 */
export class StockReviewRemovalConfirmationRequiredError extends Error {
  constructor(_invoiceId: string) {
    super(
      "Esta fatura está em «Compras por rever» no Stock (ainda sem entrada no stock). Para gravar esta alteração, essa compra é retirada do Stock e o trabalho de conciliação feito lá perde-se. Continuar?",
    );
    this.name = "StockReviewRemovalConfirmationRequiredError";
  }
}

/**
 * Identidade fiscal (task v1.2 §1.2): o documento já existe, só no Stock, é
 * um possível duplicado ou não tem identidade completa. O ecrã usa `code`
 * para oferecer a ação certa (abrir original, completar, comparar, corrigir).
 */
export class FiscalIdentityConflictError extends Error {
  constructor(
    readonly code: "existing_finance" | "existing_stock_only" | "possible_duplicate" | "identity_incomplete",
    message: string,
    readonly details: { existingInvoiceId?: string | null; identityId?: string; candidates?: { invoiceId: string | null; seriesNumber: string }[]; missing?: string[] } = {},
  ) {
    super(message);
    this.name = "FiscalIdentityConflictError";
  }
}

/** A conta a pagar já tem pagamento: total/vencimento não mudam em silêncio (corrigir por NC/ajuste). */
export class InvoicePayableSettledError extends Error {
  constructor(id: string) {
    super(`A conta a pagar da fatura ${id} já foi paga. Corrija o valor por nota de crédito ou ajuste, não alterando o total.`);
    this.name = "InvoicePayableSettledError";
  }
}

/** Valores não reconciliados ao cêntimo (task v1.2 §1.3): a fatura fica em rascunho, não finaliza. */
export class InvoiceAmountsNotReconciledError extends Error {
  constructor(
    readonly description: string,
    readonly details: { differenceCents: number | null; issues: { code: string }[]; computed: { netCents: number; vatCents: number; totalCents: number } },
  ) {
    super(`Os valores não batem com a fatura: ${description}. Pode guardar como rascunho e corrigir.`);
    this.name = "InvoiceAmountsNotReconciledError";
  }
}

/** Outra pessoa alterou a fatura entretanto (bloqueio otimista, F1 §1.4). */
export class InvoiceVersionConflictError extends Error {
  constructor(id: string, readonly currentVersion: number | null) {
    super(`A fatura ${id} foi alterada entretanto por outra pessoa. Recarregue e volte a aplicar a alteração.`);
    this.name = "InvoiceVersionConflictError";
  }
}

/** «Enviar para Stock» precisa de decisão explícita (política «Decidir») ou de motivo (contraria a predefinição). */
export class StockDecisionRequiredError extends Error {
  constructor(
    readonly code: "decision_required" | "reason_required",
    message: string,
  ) {
    super(message);
    this.name = "StockDecisionRequiredError";
  }
}

/** «Por valores»: alocações que não somam a base líquida ou com subcategoria inválida (F2 §2.2). */
export class AllocationsNotReconciledError extends Error {
  constructor(
    readonly description: string,
    readonly details: { remainingCents: number; issues: { code: string }[] },
  ) {
    super(`Repartição «Por valores» por conferir: ${description}.`);
    this.name = "AllocationsNotReconciledError";
  }
}

/** «Guardar rascunho» só se aplica a rascunhos (importados por rever). */
export class InvoiceNotDraftError extends Error {
  constructor(id: string) {
    super(`A fatura ${id} já foi lançada — use a edição normal.`);
    this.name = "InvoiceNotDraftError";
  }
}

// ── F3c: importar no Stock ────────────────────────────────────────────────

/** A fatura já deu entrada no Stock (revisão movimentada/excluída ou importação antiga) — bloqueia. */
export class InvoiceAlreadyInStockError extends Error {
  constructor(readonly reviewId: string | null, message: string) {
    super(message);
    this.name = "InvoiceAlreadyInStockError";
  }
}

/** A fatura já está em Compras por rever — abrir essa revisão. */
export class InvoiceAlreadyInStockReviewError extends Error {
  constructor(readonly reviewId: string, message: string) {
    super(message);
    this.name = "InvoiceAlreadyInStockReviewError";
  }
}

/** A fatura está em rascunho no Financeiro — concluir lá com «Enviar para Stock». */
export class InvoiceDraftInFinanceError extends Error {
  constructor(readonly invoiceId: string, message: string) {
    super(message);
    this.name = "InvoiceDraftInFinanceError";
  }
}

/** A fatura já foi lançada no Financeiro sem ir ao Stock — pode ser encaminhada (`routeExisting`). */
export class InvoiceExistsNotRoutedError extends Error {
  constructor(readonly invoiceId: string, message: string) {
    super(message);
    this.name = "InvoiceExistsNotRoutedError";
  }
}

/** Importação no Stock sem linhas lidas (falha de extração explícita, sem processamento infinito). */
export class StockImportNoLinesError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StockImportNoLinesError";
  }
}

/** Orçamento diário de IA da organização esgotado — faturas com QR continuam a ser lidas sem IA. */
export class AiBudgetExceededError extends Error {
  constructor(readonly limit: number) {
    super(`Atingido o limite diário de leituras com IA (${limit}). As faturas com código QR continuam a ser lidas; esta (sem QR) pode ser importada amanhã ou lançada à mão.`);
    this.name = "AiBudgetExceededError";
  }
}

/** Porque é que a leitura pela IA falhou (decide a mensagem; nunca se grava um rascunho vazio). */
export type AiReadingFailureReason = "auth" | "quota" | "rate_limit" | "timeout" | "unreadable_response" | "unavailable";

const AI_FAILURE_MESSAGE: Record<AiReadingFailureReason, string> = {
  auth: "A leitura pela IA está indisponível: o serviço de IA recusou a chave de acesso (verificar GEMINI_API_KEY ou OPENAI_API_KEY no servidor).",
  quota: "A leitura pela IA está indisponível: a conta do serviço de IA não tem crédito.",
  rate_limit: "O serviço de IA recusou por excesso de pedidos. Tenta-se de novo daqui a pouco.",
  timeout: "O serviço de IA não respondeu a tempo.",
  unreadable_response: "A IA respondeu, mas a resposta não se conseguiu ler.",
  unavailable: "O serviço de IA falhou",
};

/**
 * A leitura pela IA falhou (2026-12-13): antes, a falha virava um rascunho vazio («Fornecedor
 * desconhecido», 0 €) sem aviso. Agora a importação pára com o motivo exato e a fila volta a tentar.
 */
export class AiReadingFailedError extends Error {
  constructor(readonly reason: AiReadingFailureReason, detail?: string) {
    super(reason === "unavailable" && detail ? `${AI_FAILURE_MESSAGE.unavailable}: ${detail}` : reason === "unavailable" ? `${AI_FAILURE_MESSAGE.unavailable}.` : AI_FAILURE_MESSAGE[reason]);
    this.name = "AiReadingFailedError";
  }
}

/** A leitura terminou sem nada de uma fatura (sem QR, sem fornecedor, sem total, sem linhas): nada é gravado. */
export class NothingReadError extends Error {
  constructor() {
    super("Não foi possível encontrar uma fatura neste ficheiro: sem QR da AT legível, sem fornecedor e sem total. Tire uma fotografia mais próxima e nítida (com o QR da AT visível) ou lance a fatura à mão.");
    this.name = "NothingReadError";
  }
}

/**
 * O QR da AT diz que o documento foi emitido pela própria empresa (2026-12-13): é uma venda, não uma
 * fatura de fornecedor — recusado antes de gravar (o NIF do emitente no QR é certificado).
 */
export class OwnCompanyDocumentError extends Error {
  constructor(readonly documentNumber: string) {
    super(`O documento ${documentNumber} foi emitido pela sua própria empresa (o NIF do emitente no QR da AT é o seu): é uma venda, não uma fatura de fornecedor.`);
    this.name = "OwnCompanyDocumentError";
  }
}

/** PDF que só abre com palavra-passe (2026-12-13): não se consegue ler — nem localmente, nem pela IA. */
export class ProtectedPdfError extends Error {
  constructor() {
    super("O PDF está protegido por palavra-passe e não se consegue abrir. Peça ao fornecedor a fatura sem palavra-passe, ou abra-a e guarde/imprima para um PDF novo.");
    this.name = "ProtectedPdfError";
  }
}

/** O registo escolhido não é um dos que a procura de obrigações aponta para este documento. */
export class ObligationLinkMismatchError extends Error {
  constructor() {
    super("Este registo não corresponde ao documento de cobrança (valor, referência, número ou período) — não foi ligado.");
    this.name = "ObligationLinkMismatchError";
  }
}

/** Pagamento à mão com valor ou meio inválidos (fase 1, ADR-0047). */
export class InvalidManualPaymentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidManualPaymentError";
  }
}

/** Definições de faturas inválidas (fase 2, B6). */
export class InvalidInvoiceSettingsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidInvoiceSettingsError";
  }
}

/** «Tentar de novo» só num documento da fila com erro final e com o ficheiro ainda guardado (fase 3). */
export class ReceivedDocumentNotRetryableError extends Error {
  constructor() {
    super("Este documento não pode ser lido de novo (já foi tratado ou o ficheiro já não existe).");
    this.name = "ReceivedDocumentNotRetryableError";
  }
}

/** «Cancelar» (2026-12-14): só o que ainda não deu uma fatura — o que já está em «Por rever» apaga-se lá. */
export class ReceivedDocumentNotCancellableError extends Error {
  constructor() {
    super("Este documento já foi lido e está nas faturas: abra-o em «Por rever» para o apagar.");
    this.name = "ReceivedDocumentNotCancellableError";
  }
}

/**
 * PDF sem QR fiscal da AT (decisão do utilizador, 2026-12-05): as faturas de empresas nacionais têm-no
 * obrigatoriamente — sem ele, o documento é recusado sem chamar a IA (circulares, orçamentos, avisos).
 * «É fatura — ler com IA» passa por cima (fornecedor estrangeiro, QR ilegível).
 */
export class MissingFiscalQrError extends Error {
  constructor() {
    super("Sem QR da AT: não parece uma fatura de um fornecedor nacional. Se for fatura, escolha «É fatura — ler com IA».");
    this.name = "MissingFiscalQrError";
  }
}

/** «Ler linhas» só num rascunho com o ficheiro guardado (fase QR, 2026-12-05). */
export class CannotReadLinesError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "CannotReadLinesError";
  }
}

/** «Paga» só se regista com o meio (Registar pagamento) — nunca pelo seletor de estado (ADR-0047). */
export class PaidStatusRequiresPaymentError extends Error {
  constructor() {
    super("Para marcar a fatura como paga use «Registar pagamento», com o meio de pagamento.");
    this.name = "PaidStatusRequiresPaymentError";
  }
}

/** O pagamento está provado por movimentos do banco: desfaz-se anulando a associação na conciliação. */
export class InvoicePaidByBankError extends Error {
  constructor(id: string) {
    super(`A fatura ${id} tem movimentos do banco associados. Para desfazer o pagamento, anule a associação na Conciliação bancária.`);
    this.name = "InvoicePaidByBankError";
  }
}
