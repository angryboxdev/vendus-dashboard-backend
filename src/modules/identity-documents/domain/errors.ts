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

/**
 * O leitor não conseguiu ler um ficheiro. `reason` distingue o que a pessoa
 * pode resolver (outra foto) do que só o administrador resolve (chave, limite).
 */
export type IdentityReadFailureReason = "auth" | "rate_limit" | "refused" | "unreadable" | "service";

const FAILURE_MESSAGES: Record<IdentityReadFailureReason, string> = {
  auth: "A leitura automática está indisponível: a chave da IA foi recusada — avise o administrador.",
  rate_limit: "A leitura automática atingiu o limite de utilização — tente daqui a alguns minutos.",
  refused: "A IA recusou ler este ficheiro — tente outra foto ou preencha à mão.",
  unreadable: "Não foi possível ler este ficheiro — tente outra foto ou digitalização, ou preencha à mão.",
  service: "O serviço de leitura falhou — tente de novo daqui a pouco.",
};

export class IdentityReadFailedError extends Error {
  constructor(readonly reason: IdentityReadFailureReason) {
    super(FAILURE_MESSAGES[reason]);
    this.name = "IdentityReadFailedError";
  }
}
