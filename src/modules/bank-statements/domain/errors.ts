export class StatementNotFoundError extends Error {
  constructor(id: string) {
    super(`Bank statement import not found: ${id}`);
    this.name = "StatementNotFoundError";
  }
}

export class MovementNotFoundError extends Error {
  constructor(id: string) {
    super(`Bank movement not found: ${id}`);
    this.name = "MovementNotFoundError";
  }
}

/** Dados de um «movimento recorrente» (regra) inválidos — 400. */
export class InvalidRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidRuleError";
  }
}

export class RuleNotFoundError extends Error {
  constructor(id: string) {
    super(`Reconciliation rule not found: ${id}`);
    this.name = "RuleNotFoundError";
  }
}

export class StatementAlreadyClosedError extends Error {
  constructor(id: string) {
    super(`Statement ${id} is already closed`);
    this.name = "StatementAlreadyClosedError";
  }
}

export class StatementBalanceDifferenceError extends Error {
  constructor(id: string, diffCents: number) {
    super(
      `Statement ${id} has a balance difference of ${diffCents} cents. ` +
        `Resolve all divergences before closing.`
    );
    this.name = "StatementBalanceDifferenceError";
  }
}

export class BlockingMovementsError extends Error {
  constructor(id: string, count: number) {
    super(
      `Statement ${id} has ${count} blocking movement(s) (unjustified or divergent with high/critical risk). ` +
        `Resolve or justify them before closing.`
    );
    this.name = "BlockingMovementsError";
  }
}

export class DuplicateMovementError extends Error {
  constructor(hash?: string) {
    super(
      hash
        ? `Movement with deduplication hash ${hash} already exists`
        : "One or more movements already exist (duplicate deduplication hash)",
    );
    this.name = "DuplicateMovementError";
  }
}

export class EntityAlreadyReconciledError extends Error {
  constructor(entityType: string, entityId: string) {
    super(`${entityType} ${entityId} is already reconciled with another movement`);
    this.name = "EntityAlreadyReconciledError";
  }
}

/**
 * Thrown by `ConfirmGroupedSettlementUseCase` when the RPC
 * `fn_reconcile_movement_grouped` detects that at least one document's true
 * open balance (recomputed inside the transaction, row-locked) no longer
 * matches the `expectedOpenBalanceCents` the caller observed when building
 * the selection — i.e. someone else settled it concurrently. The whole
 * grouped write is rolled back; nothing is partially applied.
 */
export class StaleDocumentBalanceError extends Error {
  readonly entityIds: string[];

  constructor(entityIds: string[]) {
    super(
      "Um ou mais documentos foram alterados ou já foram liquidados. " +
        "Atualize a conciliação para continuar."
    );
    this.name = "StaleDocumentBalanceError";
    this.entityIds = entityIds;
  }
}

/**
 * Extrato em PDF que não se consegue ler: ficheiro danificado ou layout de um banco ainda sem
 * modelo (task V2 §4.3 — por agora só o «Extrato Combinado» do Millennium BCP).
 */
export class StatementPdfNotRecognizedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StatementPdfNotRecognizedError";
  }
}

/** A ocorrência escolhida tem (ou exige) fatura: o movimento concilia-se com a fatura, não com a ocorrência. */
export class OccurrenceRequiresInvoiceError extends Error {
  constructor(readonly occurrenceId: string) {
    super(
      "Esta recorrência tem (ou exige) fatura: concilie o movimento com a fatura em «Justificar com documentos» — " +
        "a recorrência fica paga em cadeia. Ligá-lo só à recorrência deixaria a fatura por pagar.",
    );
    this.name = "OccurrenceRequiresInvoiceError";
  }
}

/** Pedido de classificação inválido (ex.: «só classificar» sem categoria, justificar sem justificação). */
export class InvalidClassificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidClassificationError";
  }
}

/** Extrato de cartão de crédito a importar para uma conta que não é um cartão (ou o contrário). */
export class StatementAccountTypeMismatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StatementAccountTypeMismatchError";
  }
}
