import type { Invoice } from "./invoice.js";

/**
 * Documento recebido (fase 3, B1): cada ficheiro carregado (vários de uma vez, ou uma fotografia) entra
 * numa fila e é lido em segundo plano pelo MESMO import das faturas (QR → modelo → IA). O mesmo padrão da
 * fila do email (`invoice-email-intake`): estados, tentativas com espera e bloqueio por tentativa.
 *
 * received    → à espera de ser lido
 * reading     → a ser lido (bloqueado por uma tentativa)
 * ready       → rascunho criado («pronto a rever») — ou confirmado sozinho (`autoConfirmed`)
 * duplicate   → já existia (mesmo ficheiro ou mesma fatura): nada criado
 * not_invoice → não é uma fatura (ou é um documento de cobrança: lança-se à parte)
 * read_error  → falhou; com `nextAttemptAt` volta a tentar sozinho, sem ele é final (tentar de novo à mão)
 */
export type ReceivedDocumentStatus = "received" | "reading" | "ready" | "duplicate" | "not_invoice" | "read_error";
export type ReceivedDocumentChannel = "upload" | "photo";

export interface ReceivedDocument {
  id: string;
  channel: ReceivedDocumentChannel;
  filename: string;
  contentType: string;
  sizeBytes: number;
  /** Caminho do ficheiro na fila (apagado quando deixa de ser preciso). */
  storagePath: string | null;
  status: ReceivedDocumentStatus;
  invoiceId: string | null;
  autoConfirmed: boolean;
  errorCode: string | null;
  errorMessage: string | null;
  attempts: number;
  nextAttemptAt: Date | null;
  lockedAt: Date | null;
  /** «É fatura — ler com IA»: ler mesmo sem QR da AT. */
  forceAi: boolean;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export const ACCEPTED_CONTENT_TYPES = ["application/pdf", "image/jpeg", "image/png"] as const;
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
/** Por pedido (memória do servidor: até 20 × 20 MB); o ecrã envia lotes maiores em vários pedidos. */
export const MAX_FILES_PER_SUBMIT = 20;

export const MAX_ATTEMPTS = 4;
/** Espera depois da 1.ª, 2.ª e 3.ª falha (minutos); a 4.ª falha é final. */
export const RETRY_DELAYS_MIN = [5, 30, 120] as const;
/** Uma leitura parada há mais do que isto é retomada (o processo pode ter reiniciado). */
export const STALE_READING_MS = 15 * 60_000;

export function nextAttemptAfterFailure(attempts: number, now: Date): Date | null {
  const delay = RETRY_DELAYS_MIN[attempts - 1];
  return delay === undefined || attempts >= MAX_ATTEMPTS ? null : new Date(now.getTime() + delay * 60_000);
}

export const isFinal = (d: Pick<ReceivedDocument, "status" | "nextAttemptAt">) =>
  d.status === "ready" || d.status === "duplicate" || d.status === "not_invoice" || (d.status === "read_error" && d.nextAttemptAt === null);

export type IncomingFileCheck = { ok: true } | { ok: false; reason: "type" | "size" | "empty" };

/** Antes de guardar: só PDF, JPG ou PNG, até 20 MB, não vazio. */
export function checkIncomingFile(file: { contentType: string; sizeBytes: number }): IncomingFileCheck {
  if (!(ACCEPTED_CONTENT_TYPES as readonly string[]).includes(file.contentType)) return { ok: false, reason: "type" };
  if (file.sizeBytes <= 0) return { ok: false, reason: "empty" };
  if (file.sizeBytes > MAX_FILE_BYTES) return { ok: false, reason: "size" };
  return { ok: true };
}

/**
 * Confirmação automática (Configurações › Faturas, fase 2): só quando a leitura foi pelo QR da AT,
 * o fornecedor já existe, há categoria e não há aviso de possível duplicado. Na dúvida, fica para rever.
 */
export function canAutoConfirm(inv: Pick<Invoice, "readingSource" | "fiscalQrFields" | "supplierId" | "costCenterCategoryId" | "status" | "documentType">, opts: { enabled: boolean; possibleDuplicate: boolean; linesCategorized: boolean }): boolean {
  if (!opts.enabled || opts.possibleDuplicate) return false;
  if (inv.status !== "draft_ai" && inv.status !== "pending_review") return false;
  if (inv.documentType !== "invoice") return false;
  if (inv.readingSource !== "deterministic" || !inv.fiscalQrFields || Object.keys(inv.fiscalQrFields).length === 0) return false;
  if (!inv.supplierId) return false;
  return inv.costCenterCategoryId !== null || opts.linesCategorized;
}
