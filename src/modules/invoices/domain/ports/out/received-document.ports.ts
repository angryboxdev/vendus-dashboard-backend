import type { OrganizationId } from "../../../../../kernel/organization-id.js";
import type { ReceivedDocument, ReceivedDocumentChannel, ReceivedDocumentStatus } from "../../entities/received-document.js";

export interface NewReceivedDocument {
  id: string;
  channel: ReceivedDocumentChannel;
  filename: string;
  contentType: string;
  sizeBytes: number;
  storagePath: string;
  createdBy: string;
}

export interface ReceivedDocumentUpdate {
  status: ReceivedDocumentStatus;
  invoiceId?: string | null;
  autoConfirmed?: boolean;
  errorCode?: string | null;
  errorMessage?: string | null;
  nextAttemptAt?: Date | null;
  storagePath?: string | null;
  /** «Tentar de novo» à mão recomeça a contagem. */
  attempts?: number;
  forceAi?: boolean;
}

/** Tabela `invoice_received_documents` (migração 20261229100000). */
export interface ReceivedDocumentRepositoryPort {
  insertMany(organizationId: OrganizationId, docs: NewReceivedDocument[]): Promise<ReceivedDocument[]>;
  /** Por ler, a tentar de novo (com a hora chegada) ou com a leitura parada há muito. Mais antigos primeiro. */
  findDue(organizationId: OrganizationId, now: Date, staleBefore: Date, limit: number): Promise<ReceivedDocument[]>;
  /** Fica com o documento para esta tentativa (`reading`, +1 tentativa); null se outro processo já o apanhou. */
  claim(organizationId: OrganizationId, doc: ReceivedDocument, now: Date): Promise<ReceivedDocument | null>;
  update(organizationId: OrganizationId, id: string, patch: ReceivedDocumentUpdate): Promise<void>;
  findById(organizationId: OrganizationId, id: string): Promise<ReceivedDocument | null>;
  listRecent(organizationId: OrganizationId, limit: number): Promise<ReceivedDocument[]>;
  /** «Cancelar» (2026-12-14): tira o documento da fila. */
  delete(organizationId: OrganizationId, id: string): Promise<void>;
}

/** Apagar o rascunho criado por uma leitura que foi cancelada enquanto decorria. */
export interface CancelledReadingDraftDiscardPort {
  discard(organizationId: OrganizationId, invoiceId: string): Promise<void>;
}

/** Os ficheiros da fila, até serem lidos. */
export interface ReceivedDocumentFilePort {
  put(organizationId: OrganizationId, id: string, buffer: Buffer, contentType: string, filename: string): Promise<string>;
  get(organizationId: OrganizationId, path: string): Promise<Buffer>;
  remove(path: string): Promise<void>;
}
