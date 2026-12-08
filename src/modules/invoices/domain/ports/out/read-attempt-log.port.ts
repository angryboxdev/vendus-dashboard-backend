import type { OrganizationId } from "../../../../../kernel/organization-id.js";

export type ReadAttemptOutcome = "ready" | "duplicate" | "not_invoice" | "retry_later" | "timeout" | "error";

/** Uma leitura de um documento da fila: quanto demorou, como foi lida e o resultado (para medir e otimizar). */
export interface ReadAttemptEntry {
  documentId: string;
  attempt: number;
  startedAt: Date;
  durationMs: number;
  outcome: ReadAttemptOutcome;
  /** `deterministic` = QR/modelo; `ai` = IA. Null quando não se chegou a saber (pendurou, falhou, duplicado). */
  readingSource: "deterministic" | "ai" | null;
  aiCalls: number | null;
  contentType: string;
  sizeBytes: number;
  filename: string;
}

export interface ReadAttemptLogPort {
  /** Só acrescenta. Uma falha aqui nunca faz falhar a leitura. */
  record(organizationId: OrganizationId, entry: ReadAttemptEntry): Promise<void>;
  /** Para o relatório: as leituras desde uma data. */
  listSince(organizationId: OrganizationId, since: Date): Promise<ReadAttemptEntry[]>;
}
