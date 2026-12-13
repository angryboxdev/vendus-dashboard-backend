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

export type AcceptedContentType = (typeof ACCEPTED_CONTENT_TYPES)[number];
export type IncomingFileCheck = { ok: true; contentType: AcceptedContentType } | { ok: false; reason: "type" | "size" | "empty" | "content" };

/**
 * O tipo pelo conteúdo (2026-12-13), não pela extensão: um executável ou um HEIC renomeado para «.jpg»
 * chega como «image/jpeg». PDF: «%PDF-» nos primeiros 1024 bytes (a norma tolera lixo antes);
 * JPEG: FF D8 FF; PNG: assinatura de 8 bytes. null = nenhum dos três.
 */
export function sniffContentType(bytes: Uint8Array): AcceptedContentType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length >= 8 && png.every((b, i) => bytes[i] === b)) return "image/png";
  const head = bytes.subarray(0, 1024);
  for (let i = 0; i + 5 <= head.length; i++) {
    if (head[i] === 0x25 && head[i + 1] === 0x50 && head[i + 2] === 0x44 && head[i + 3] === 0x46 && head[i + 4] === 0x2d) return "application/pdf";
  }
  return null;
}

/**
 * Antes de guardar: só PDF, JPG ou PNG, até 20 MB, não vazio — e o conteúdo tem de ser mesmo um dos três.
 * Um PNG com nome «.jpg» (engano comum) entra com o tipo verdadeiro.
 */
export function checkIncomingFile(file: { contentType: string; sizeBytes: number; head?: Uint8Array }): IncomingFileCheck {
  if (!(ACCEPTED_CONTENT_TYPES as readonly string[]).includes(file.contentType)) return { ok: false, reason: "type" };
  if (file.sizeBytes <= 0) return { ok: false, reason: "empty" };
  if (file.sizeBytes > MAX_FILE_BYTES) return { ok: false, reason: "size" };
  if (!file.head) return { ok: true, contentType: file.contentType as AcceptedContentType };
  const sniffed = sniffContentType(file.head);
  if (!sniffed) return { ok: false, reason: "content" };
  return { ok: true, contentType: sniffed };
}

/** Mensagem exata para um ficheiro recusado à entrada. */
export const INCOMING_REJECTION_MESSAGE: Record<"type" | "size" | "empty" | "content", string> = {
  type: "Só PDF, JPG ou PNG.",
  size: "Maior do que 20 MB.",
  empty: "O ficheiro está vazio.",
  content: "O conteúdo não é um PDF, JPG ou PNG válido (o nome do ficheiro não corresponde ao que está lá dentro). Fotografias HEIC do iPhone: exporte como JPG.",
};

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
