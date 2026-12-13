import type { AiExtractionResult } from "../../entities/ai-extraction-result.js";
import type { FiscalQr } from "../../entities/invoice-reading.js";
import { applyQrToExtraction, enforceQrLines } from "./reading-to-extraction.js";

/**
 * «O QR da AT manda» (decisão de 2026-12-05): uma fatura com QR válido de um fornecedor conhecido
 * lê-se SÓ pelo QR — emitente, número, data, tipo, bases, IVA por taxa e total — sem chamar a IA.
 * As linhas ficam as bases do QR por taxa de IVA (classificam-se na revisão; «Ler linhas» pede-as à IA).
 * Do texto do PDF aproveita-se o que o QR não tem: o vencimento impresso (nada é inventado).
 */
export function qrOnlyExtraction(qrs: FiscalQr[], known: { supplierName: string | null; dueDate: string | null }): AiExtractionResult {
  const base: AiExtractionResult = {
    supplierName: known.supplierName,
    supplierNif: null,
    supplierAddress: null,
    supplierEmail: null,
    invoiceNumber: null,
    issueDate: null,
    dueDate: known.dueDate ? new Date(`${known.dueDate}T00:00:00Z`) : null,
    subtotalWithoutVat: null,
    vatAmount: null,
    totalWithVat: null,
    currency: "EUR",
    confidence: 1,
    documentType: null,
    lines: [],
    validationIssues: [],
  };
  return enforceQrLines(applyQrToExtraction(base, qrs), qrs).extraction;
}

export const QR_ONLY_NOTE = {
  code: "read_by_qr_only",
  blocking: false,
  detail: "Lida pelo QR da AT (sem IA): valores e IVA por taxa certificados. As linhas são as bases por taxa — use «Ler linhas» se precisar do detalhe.",
} as const;

/** A IA falhou mas o QR da AT foi lido (2026-12-13): a fatura entra pelo QR, com o motivo da falha. */
export const qrOnlyAfterAiFailureNote = (reason: string) => ({
  code: "read_by_qr_ai_failed",
  blocking: false,
  detail: `Lida pelo QR da AT: valores e IVA por taxa certificados. A IA não leu o resto (${reason}) — confirme o fornecedor; as linhas são as bases por taxa até se lerem com «Ler linhas».`,
});
