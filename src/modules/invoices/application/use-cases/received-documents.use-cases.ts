import type { OrganizationId } from "../../../../kernel/organization-id.js";
import {
  canAutoConfirm,
  checkIncomingFile,
  INCOMING_REJECTION_MESSAGE,
  isFinal,
  MAX_ATTEMPTS,
  MAX_FILES_PER_SUBMIT,
  nextAttemptAfterFailure,
  STALE_READING_MS,
  type ReceivedDocument,
  type ReceivedDocumentChannel,
} from "../../domain/entities/received-document.js";
import { ReceivedDocumentNotCancellableError, ReceivedDocumentNotRetryableError } from "../../domain/errors.js";
import type { ImportInvoiceFromEmailPort } from "../../domain/ports/in/email-import.ports.js";
import type { ConfirmImportedInvoicePort } from "../../domain/ports/in/invoice.ports.js";
import type { InvoiceLineRepositoryPort } from "../../domain/ports/out/invoice-line-repository.port.js";
import type { InvoiceRepositoryPort } from "../../domain/ports/out/invoice-repository.port.js";
import type { InvoiceSettingsRepositoryPort } from "../../domain/ports/out/invoice-settings.port.js";
import type { CancelledReadingDraftDiscardPort, NewReceivedDocument, ReceivedDocumentFilePort, ReceivedDocumentRepositoryPort } from "../../domain/ports/out/received-document.ports.js";
import type { ReadAttemptLogPort, ReadAttemptOutcome } from "../../domain/ports/out/read-attempt-log.port.js";
import { findPossibleDuplicateInvoiceIds } from "../../domain/utils/duplicate-detection.js";

/** O que o ecrã vê de cada documento (sem o caminho do ficheiro). */
export interface ReceivedDocumentDTO {
  id: string;
  channel: ReceivedDocumentChannel;
  filename: string;
  status: ReceivedDocument["status"];
  /** Falhou mas volta a tentar sozinho. */
  retrying: boolean;
  /** Quando volta a tentar sozinho (ISO), para o ecrã dizer a hora; null se não vai tentar. */
  nextAttemptAt: string | null;
  attempts: number;
  invoiceId: string | null;
  autoConfirmed: boolean;
  errorCode: string | null;
  message: string | null;
  receivedAt: string;
  /** A ler desde (ISO), para o ecrã avisar quando demora mais do que o habitual. */
  readingSince: string | null;
  /** Lida pelo QR e já em «Por rever»; as linhas ainda se estão a ler em segundo plano (2026-12-06). */
  linesPending?: boolean;
}

export function toReceivedDocumentDTO(d: ReceivedDocument): ReceivedDocumentDTO {
  return {
    id: d.id,
    channel: d.channel,
    filename: d.filename,
    status: d.status,
    retrying: d.status === "read_error" && d.nextAttemptAt !== null,
    nextAttemptAt: d.status === "read_error" && d.nextAttemptAt ? d.nextAttemptAt.toISOString() : null,
    attempts: d.attempts,
    invoiceId: d.invoiceId,
    autoConfirmed: d.autoConfirmed,
    errorCode: d.errorCode,
    message: d.errorMessage,
    receivedAt: d.createdAt.toISOString(),
    readingSince: d.status === "reading" && d.lockedAt ? d.lockedAt.toISOString() : null,
  };
}

export interface IncomingUpload {
  buffer: Buffer;
  filename: string;
  contentType: string;
}

export interface SubmitResult {
  accepted: ReceivedDocumentDTO[];
  rejected: { filename: string; reason: "type" | "size" | "empty" | "content"; message: string }[];
  /** Mais ficheiros do que o limite por pedido (20): só os primeiros entram. */
  truncated: boolean;
}

/** Carregar vários ficheiros (ou uma fotografia): guarda-os e põe-nos na fila. Não lê nada aqui. */
export class SubmitReceivedDocumentsUseCase {
  constructor(
    private readonly repo: Pick<ReceivedDocumentRepositoryPort, "insertMany">,
    private readonly files: Pick<ReceivedDocumentFilePort, "put">,
    private readonly newId: () => string,
  ) {}

  async execute(organizationId: OrganizationId, uploads: IncomingUpload[], channel: ReceivedDocumentChannel, actor: string): Promise<SubmitResult> {
    const truncated = uploads.length > MAX_FILES_PER_SUBMIT;
    const rejected: SubmitResult["rejected"] = [];
    const toInsert: NewReceivedDocument[] = [];
    for (const u of uploads.slice(0, MAX_FILES_PER_SUBMIT)) {
      const check = checkIncomingFile({ contentType: u.contentType, sizeBytes: u.buffer.length, head: u.buffer.subarray(0, 1024) });
      if (!check.ok) {
        rejected.push({ filename: u.filename, reason: check.reason, message: INCOMING_REJECTION_MESSAGE[check.reason] });
        continue;
      }
      const id = this.newId();
      const storagePath = await this.files.put(organizationId, id, u.buffer, check.contentType, u.filename);
      toInsert.push({ id, channel, filename: u.filename, contentType: check.contentType, sizeBytes: u.buffer.length, storagePath, createdBy: actor });
    }
    const saved = toInsert.length ? await this.repo.insertMany(organizationId, toInsert) : [];
    return { accepted: saved.map(toReceivedDocumentDTO), rejected, truncated };
  }
}

export interface AutoConfirmDeps {
  settings: Pick<InvoiceSettingsRepositoryPort, "get">;
  invoiceRepo: Pick<InvoiceRepositoryPort, "findById" | "findAll">;
  lineRepo: Pick<InvoiceLineRepositoryPort, "findByInvoiceIds">;
  confirm: ConfirmImportedInvoicePort;
}

const AUTO_ACTOR = "sistema (confirmação automática)";

/**
 * Uma leitura que passe disto é dada como falhada (tenta de novo mais tarde) e a fila segue. Normal: QR/modelo
 * em segundos, IA 10–40 s (no piloto, ~8 s e ~15 s); 60 s cobre a mais lenta e corta cedo o que pendura.
 */
export const READ_TIMEOUT_MS = 60_000;
/**
 * Documentos lidos ao mesmo tempo. Um: o servidor (Render «starter») tem 512 MB para tudo e cada leitura
 * de PDF abre um processo — 3 em paralelo esgotavam a memória e derrubavam o servidor (piloto, 2026-12-05).
 * Com «o QR da AT manda», uma fatura lê-se em segundos.
 */
export const READ_CONCURRENCY = 1;

class ReadTimeoutError extends Error {}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ReadTimeoutError("timeout")), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Lê os documentos em fila, um de cada vez, pelo import das faturas (o mesmo do email, com o tipo de
 * ficheiro). Falha passageira → tenta de novo mais tarde (5, 30, 120 min); à 4.ª, fica para tentar à mão.
 * Com «confirmar automaticamente com QR» ligado, confirma o rascunho quando tudo bate certo; se a
 * confirmação recusar, fica «pronto a rever» com o motivo — nunca se perde nada.
 */
export class ProcessReceivedDocumentsUseCase {
  constructor(
    private readonly repo: ReceivedDocumentRepositoryPort,
    private readonly files: ReceivedDocumentFilePort,
    private readonly importer: ImportInvoiceFromEmailPort,
    private readonly autoConfirm?: AutoConfirmDeps,
    private readonly log: (msg: string) => void = () => undefined,
    private readonly opts: {
      timeoutMs?: number;
      concurrency?: number;
      timings?: ReadAttemptLogPort;
      clock?: () => number;
      /** «Linhas por ler» (2026-12-06): lidas no fim de cada ronda, depois de as faturas já estarem em «Por rever». */
      pendingLines?: { list(organizationId: OrganizationId, limit: number): Promise<string[]>; read(organizationId: OrganizationId, invoiceId: string): Promise<string> };
      pendingLinesTimeoutMs?: number;
      /** Documento cancelado enquanto era lido: o rascunho que a leitura criou é apagado (2026-12-14). */
      discardDraft?: CancelledReadingDraftDiscardPort;
    } = {},
  ) {}

  /** Regista a tentativa (duração, como foi lida, resultado). Nunca faz falhar a leitura. */
  private async logAttempt(organizationId: OrganizationId, doc: ReceivedDocument, startedAt: number, outcome: ReadAttemptOutcome, reading?: { source: "deterministic" | "ai"; aiCalls: number }) {
    if (!this.opts.timings) return;
    const end = (this.opts.clock ?? Date.now)();
    await this.opts.timings
      .record(organizationId, { documentId: doc.id, attempt: doc.attempts, startedAt: new Date(startedAt), durationMs: end - startedAt, outcome, readingSource: reading?.source ?? null, aiCalls: reading?.aiCalls ?? null, contentType: doc.contentType, sizeBytes: doc.sizeBytes, filename: doc.filename })
      .catch((e) => this.log(`[received-documents] registo do tempo ${doc.id}: ${String(e)}`));
  }

  async execute(input: { organizationId: OrganizationId; now?: Date; limit?: number }): Promise<{ processed: number }> {
    const { organizationId } = input;
    const now = input.now ?? new Date();
    const due = await this.repo.findDue(organizationId, now, new Date(now.getTime() - STALE_READING_MS), input.limit ?? 20);
    let processed = 0;
    // Até READ_CONCURRENCY documentos ao mesmo tempo, cada um com limite de tempo: um documento que
    // empanca (ex.: a IA não responde) não prende os outros (pedido do piloto, 2026-12-05).
    const queue = [...due];
    const worker = async () => {
      for (let doc = queue.shift(); doc; doc = queue.shift()) {
        // Uma leitura que «morreu» já com todas as tentativas gastas fica final.
        if (doc.status === "reading" && doc.attempts >= MAX_ATTEMPTS) {
          await this.repo.update(organizationId, doc.id, { status: "read_error", errorCode: "crashed", errorMessage: "A leitura foi interrompida várias vezes. Tente de novo.", nextAttemptAt: null });
          continue;
        }
        const claimed = await this.repo.claim(organizationId, doc, now);
        if (!claimed) continue;
        await this.processOne(organizationId, claimed, now);
        processed += 1;
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, this.opts.concurrency ?? READ_CONCURRENCY) }, worker));
    await this.readPendingLines(organizationId);
    return { processed };
  }

  /** Documentos lidos só pelo QR à espera das linhas: a confirmação automática fica para depois delas. */
  private readonly awaitingLines = new Map<string, ReceivedDocument>();

  /**
   * Linhas por ler (as desta ronda e as que ficaram, ex.: faturas por email): uma de cada vez, com limite de
   * tempo. Nunca faz falhar a ronda; o que não se ler fica com as bases do QR e «Ler linhas» à mão.
   */
  private async readPendingLines(organizationId: OrganizationId): Promise<void> {
    const p = this.opts.pendingLines;
    if (!p) return;
    const ids = await p.list(organizationId, 20).catch((e) => (this.log(`[received-documents] linhas por ler: ${String(e)}`), [] as string[]));
    for (const invoiceId of ids) {
      const outcome = await withTimeout(p.read(organizationId, invoiceId), this.opts.pendingLinesTimeoutMs ?? READ_TIMEOUT_MS).catch((e) => {
        this.log(`[received-documents] linhas de ${invoiceId}: ${e instanceof Error ? e.message : String(e)}`);
        return "failed";
      });
      if (outcome === "later") continue;
      const doc = this.awaitingLines.get(invoiceId);
      this.awaitingLines.delete(invoiceId);
      if (!doc) continue;
      const auto = await withTimeout(this.tryAutoConfirm(organizationId, invoiceId), 30_000).catch(() => ({ confirmed: false, note: null }));
      if (auto.confirmed || auto.note) await this.repo.update(organizationId, doc.id, { status: "ready", autoConfirmed: auto.confirmed, errorMessage: auto.note }).catch(() => undefined);
    }
  }

  private async processOne(organizationId: OrganizationId, doc: ReceivedDocument, now: Date): Promise<void> {
    const startedAt = (this.opts.clock ?? Date.now)();
    const fail = (code: string, message: string) =>
      this.repo.update(organizationId, doc.id, { status: "read_error", errorCode: code, errorMessage: message, nextAttemptAt: nextAttemptAfterFailure(doc.attempts, now) });
    try {
      if (!doc.storagePath) {
        await this.repo.update(organizationId, doc.id, { status: "read_error", errorCode: "file_missing", errorMessage: "O ficheiro já não está disponível. Carregue-o de novo.", nextAttemptAt: null });
        return;
      }
      // Tudo com limite de tempo: descarregar o ficheiro, ler e confirmar (nada pode prender a fila).
      const buffer = await withTimeout(this.files.get(organizationId, doc.storagePath), 20_000);
      const r = await withTimeout(
        this.importer.execute({ organizationId, destination: "finance", fileBuffer: buffer, filename: doc.filename, mimeType: doc.contentType, actor: doc.createdBy, markEmailIntake: false, allowAiWithoutQr: doc.forceAi }),
        this.opts.timeoutMs ?? READ_TIMEOUT_MS,
      );

      // Cancelado na fila enquanto era lido: nada do que a leitura deu fica (o rascunho criado é apagado).
      if (!(await this.repo.findById(organizationId, doc.id))) {
        await this.discardCancelled(organizationId, doc, r);
        return;
      }
      if (r.outcome === "retry_later") {
        await this.logAttempt(organizationId, doc, startedAt, "retry_later");
        await fail("retry_later", r.message);
        return;
      }
      if (r.outcome === "duplicate") {
        await this.logAttempt(organizationId, doc, startedAt, "duplicate");
        await this.done(organizationId, doc, { status: "duplicate", invoiceId: r.invoiceId, errorCode: "duplicate", errorMessage: r.message });
        return;
      }
      if (r.outcome === "rejected") {
        await this.logAttempt(organizationId, doc, startedAt, "not_invoice");
        // Sem QR: o ficheiro fica guardado para «É fatura — ler com IA».
        await this.done(organizationId, doc, { status: "not_invoice", invoiceId: null, errorCode: r.code, errorMessage: r.message }, r.code === "no_qr");
        return;
      }
      // O tempo da leitura (sem a confirmação automática, que é à parte).
      await this.logAttempt(organizationId, doc, startedAt, "ready", r.reading);
      const invoiceId = r.invoiceIds[0] ?? null;
      if (invoiceId && r.linesPending) {
        // Já em «Por rever» (lida pelo QR); as linhas e a confirmação automática vêm no fim da ronda.
        if (r.invoiceIds.length === 1) this.awaitingLines.set(invoiceId, doc);
        await this.done(organizationId, doc, { status: "ready", invoiceId, autoConfirmed: false, errorCode: null, errorMessage: r.warning ?? null });
        return;
      }
      const auto = invoiceId && r.invoiceIds.length === 1
        ? await withTimeout(this.tryAutoConfirm(organizationId, invoiceId), 30_000).catch(() => ({ confirmed: false, note: "Não foi confirmada sozinha (demorou demasiado)." }))
        : { confirmed: false, note: null };
      await this.done(organizationId, doc, { status: "ready", invoiceId, autoConfirmed: auto.confirmed, errorCode: null, errorMessage: [r.warning, auto.note].filter(Boolean).join(" ") || null });
    } catch (e) {
      if (e instanceof ReadTimeoutError) {
        await this.logAttempt(organizationId, doc, startedAt, "timeout");
        this.log(`[received-documents] ${doc.id}: leitura passou de ${(this.opts.timeoutMs ?? READ_TIMEOUT_MS) / 1000}s`);
        // Se a leitura acabar depois, a nova tentativa encontra a fatura (mesmo ficheiro) e marca «duplicado» com ela.
        await fail("timeout", "A leitura está a demorar demasiado. Vamos tentar de novo daqui a pouco.");
        return;
      }
      const message = e instanceof Error ? e.message : String(e);
      this.log(`[received-documents] ${doc.id}: ${message}`);
      await this.logAttempt(organizationId, doc, startedAt, "error");
      await fail("transient", `Não foi possível ler agora (${message}). Vamos tentar de novo.`);
    }
  }

  private async discardCancelled(organizationId: OrganizationId, doc: ReceivedDocument, r: Awaited<ReturnType<ImportInvoiceFromEmailPort["execute"]>>) {
    this.log(`[received-documents] ${doc.id}: cancelado durante a leitura — resultado descartado`);
    // Só o que esta leitura criou: um «duplicado» aponta para uma fatura que já existia e fica.
    if (r.outcome !== "imported") return;
    for (const invoiceId of r.invoiceIds) {
      await this.opts.discardDraft?.discard(organizationId, invoiceId).catch((e) => this.log(`[received-documents] apagar rascunho ${invoiceId} (leitura cancelada): ${e instanceof Error ? e.message : String(e)}`));
    }
  }

  /** Estado final: grava e apaga o ficheiro da fila (a fatura guarda a sua própria cópia). */
  private async done(organizationId: OrganizationId, doc: ReceivedDocument, patch: { status: "ready" | "duplicate" | "not_invoice"; invoiceId: string | null; autoConfirmed?: boolean; errorCode: string | null; errorMessage: string | null }, keepFile = false) {
    await this.repo.update(organizationId, doc.id, { ...patch, nextAttemptAt: null, ...(keepFile ? {} : { storagePath: null }) });
    if (doc.storagePath && !keepFile) await this.files.remove(doc.storagePath).catch((e) => this.log(`[received-documents] remover ${doc.id}: ${String(e)}`));
  }

  private async tryAutoConfirm(organizationId: OrganizationId, invoiceId: string): Promise<{ confirmed: boolean; note: string | null }> {
    const deps = this.autoConfirm;
    if (!deps) return { confirmed: false, note: null };
    const settings = await deps.settings.get(organizationId);
    if (!settings.autoConfirmWithQr) return { confirmed: false, note: null };
    const inv = await deps.invoiceRepo.findById(organizationId, invoiceId);
    if (!inv) return { confirmed: false, note: null };
    const sameSupplier = inv.supplierId ? await deps.invoiceRepo.findAll(organizationId, { supplierId: inv.supplierId }) : [inv];
    const possibleDuplicate = findPossibleDuplicateInvoiceIds(sameSupplier.some((i) => i.id === inv.id) ? sameSupplier : [...sameSupplier, inv]).has(inv.id);
    const lines = await deps.lineRepo.findByInvoiceIds(organizationId, [invoiceId]);
    const linesCategorized = lines.length > 0 && lines.every((l) => l.costCenterCategoryId !== null);
    if (!canAutoConfirm(inv, { enabled: true, possibleDuplicate, linesCategorized })) return { confirmed: false, note: null };
    try {
      await deps.confirm.execute({ organizationId, id: invoiceId, actor: AUTO_ACTOR });
      return { confirmed: true, note: null };
    } catch (e) {
      return { confirmed: false, note: `Não foi confirmada sozinha: ${e instanceof Error ? e.message : String(e)}` };
    }
  }
}

export interface ReceivedDocumentsView {
  recent: ReceivedDocumentDTO[];
  counts: { pending: number; ready: number; needsAttention: number };
}

/** A fila para o ecrã: os 50 mais recentes e contagens. */
export class ListReceivedDocumentsUseCase {
  constructor(
    private readonly repo: Pick<ReceivedDocumentRepositoryPort, "listRecent">,
    /** Faturas com linhas por ler: o ecrã continua a acompanhar até chegarem. */
    private readonly linesPending?: { listPending(organizationId: OrganizationId, limit: number): Promise<string[]> } | null,
  ) {}

  async execute(organizationId: OrganizationId): Promise<ReceivedDocumentsView> {
    const [recent, pendingIds] = await Promise.all([
      this.repo.listRecent(organizationId, 50),
      this.linesPending ? this.linesPending.listPending(organizationId, 100).catch(() => [] as string[]) : Promise.resolve([] as string[]),
    ]);
    const pending = new Set(pendingIds);
    const dtos = recent.map((d) => {
      const dto = toReceivedDocumentDTO(d);
      return d.status === "ready" && d.invoiceId && pending.has(d.invoiceId) ? { ...dto, linesPending: true } : dto;
    });
    return {
      recent: dtos,
      counts: {
        pending: dtos.filter((d) => d.status === "received" || d.status === "reading" || d.retrying).length,
        ready: dtos.filter((d) => d.status === "ready" && !d.autoConfirmed).length,
        needsAttention: dtos.filter((d) => (d.status === "read_error" && !d.retrying) || d.status === "not_invoice").length,
      },
    };
  }
}

/** «Tentar de novo» à mão: só um documento com erro final e com o ficheiro ainda guardado. */
export class RetryReceivedDocumentUseCase {
  constructor(private readonly repo: Pick<ReceivedDocumentRepositoryPort, "findById" | "update">) {}

  async execute(organizationId: OrganizationId, id: string, now: Date = new Date()): Promise<void> {
    const doc = await this.repo.findById(organizationId, id);
    if (!doc || doc.status !== "read_error" || !doc.storagePath) throw new ReceivedDocumentNotRetryableError();
    // Ainda vai tentar sozinho (2026-12-14): «Tentar agora» só antecipa a próxima tentativa — as tentativas
    // continuam a contar (limite MAX_ATTEMPTS), para não se gastar a IA sem fim. Antes era recusado e a
    // pessoa ficava horas a ver «A ler…» sem poder fazer nada (a espera entre tentativas chega às 2 h).
    if (!isFinal(doc)) {
      await this.repo.update(organizationId, id, { status: "read_error", nextAttemptAt: now });
      return;
    }
    await this.repo.update(organizationId, id, { status: "received", errorCode: null, errorMessage: null, nextAttemptAt: null, attempts: 0 });
  }
}

/**
 * «Cancelar» (2026-12-14): tira da fila um documento que ainda não deu fatura (por ler, a ler, com erro ou
 * recusado) e apaga o ficheiro. Se estiver a ser lido, a leitura acaba mas o resultado é descartado
 * (ProcessReceivedDocumentsUseCase). Pausar = cancelar e voltar a enviar (sem estado novo na tabela).
 */
export class CancelReceivedDocumentUseCase {
  constructor(
    private readonly repo: Pick<ReceivedDocumentRepositoryPort, "findById" | "delete">,
    private readonly files: Pick<ReceivedDocumentFilePort, "remove">,
    private readonly log: (msg: string) => void = () => undefined,
  ) {}

  async execute(organizationId: OrganizationId, id: string): Promise<void> {
    const doc = await this.repo.findById(organizationId, id);
    if (!doc) return; // já não está na fila (duplo clique): nada a fazer
    if (doc.status === "ready" || doc.status === "duplicate") throw new ReceivedDocumentNotCancellableError();
    await this.repo.delete(organizationId, id);
    if (doc.storagePath) await this.files.remove(doc.storagePath).catch((e) => this.log(`[received-documents] remover ${id} (cancelado): ${String(e)}`));
  }
}

/** «É fatura — ler com IA» (decisão B, 2026-12-05): só num documento recusado por não ter QR, com o ficheiro guardado. */
export class ReadReceivedDocumentWithAiUseCase {
  constructor(private readonly repo: Pick<ReceivedDocumentRepositoryPort, "findById" | "update">) {}

  async execute(organizationId: OrganizationId, id: string): Promise<void> {
    const doc = await this.repo.findById(organizationId, id);
    if (!doc || doc.status !== "not_invoice" || doc.errorCode !== "no_qr" || !doc.storagePath) throw new ReceivedDocumentNotRetryableError();
    await this.repo.update(organizationId, id, { status: "received", errorCode: null, errorMessage: null, nextAttemptAt: null, attempts: 0, forceAi: true });
  }
}
