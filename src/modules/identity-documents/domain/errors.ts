/** Erros da importação de documentos de identificação. O controller converte-os em RFC 7807. */

/** 400: pedido inválido (sem ficheiros, demasiados, formato não aceite). */
export class IdentityDocumentsValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IdentityDocumentsValidationError";
  }
}

/** 503: leitura automática não configurada (sem chave da IA). */
export class IdentityReaderUnavailableError extends Error {
  constructor() {
    super("A leitura automática de documentos não está configurada.");
    this.name = "IdentityReaderUnavailableError";
  }
}
