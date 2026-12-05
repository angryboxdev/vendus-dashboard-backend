import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type { ReadAttemptEntry, ReadAttemptLogPort, ReadAttemptOutcome } from "../../domain/ports/out/read-attempt-log.port.js";

/** Tabela `invoice_read_attempts` (migração 20261231110000). */
export class SupabaseReadAttemptLogAdapter implements ReadAttemptLogPort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async record(organizationId: OrganizationId, e: ReadAttemptEntry): Promise<void> {
    const { error } = await this.scopedQuery(organizationId).table("invoice_read_attempts").insert({
      document_id: e.documentId,
      attempt: e.attempt,
      started_at: e.startedAt.toISOString(),
      duration_ms: Math.max(0, Math.round(e.durationMs)),
      outcome: e.outcome,
      reading_source: e.readingSource,
      ai_calls: e.aiCalls,
      content_type: e.contentType,
      size_bytes: e.sizeBytes,
      filename: e.filename,
    });
    if (error) throw new Error(error.message);
  }

  async listSince(organizationId: OrganizationId, since: Date): Promise<ReadAttemptEntry[]> {
    const { data, error } = await this.scopedQuery(organizationId)
      .table("invoice_read_attempts")
      .select("document_id, attempt, started_at, duration_ms, outcome, reading_source, ai_calls, content_type, size_bytes, filename")
      .gte("started_at", since.toISOString())
      .order("started_at", { ascending: true })
      .limit(5000);
    if (error) throw new Error(error.message);
    type Row = { document_id: string; attempt: number; started_at: string; duration_ms: number; outcome: ReadAttemptOutcome; reading_source: "deterministic" | "ai" | null; ai_calls: number | null; content_type: string; size_bytes: number; filename: string };
    return ((data ?? []) as unknown as Row[]).map((r) => ({
      documentId: r.document_id,
      attempt: r.attempt,
      startedAt: new Date(r.started_at),
      durationMs: r.duration_ms,
      outcome: r.outcome,
      readingSource: r.reading_source,
      aiCalls: r.ai_calls,
      contentType: r.content_type,
      sizeBytes: r.size_bytes,
      filename: r.filename,
    }));
  }
}
