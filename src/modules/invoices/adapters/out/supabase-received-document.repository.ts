import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type { ReceivedDocument, ReceivedDocumentChannel, ReceivedDocumentStatus } from "../../domain/entities/received-document.js";
import type { NewReceivedDocument, ReceivedDocumentRepositoryPort, ReceivedDocumentUpdate } from "../../domain/ports/out/received-document.ports.js";

const TABLE = "invoice_received_documents";

function toEntity(r: Record<string, unknown>): ReceivedDocument {
  const date = (v: unknown) => (v ? new Date(v as string) : null);
  return {
    id: r.id as string,
    channel: r.channel as ReceivedDocumentChannel,
    filename: r.filename as string,
    contentType: r.content_type as string,
    sizeBytes: Number(r.size_bytes),
    storagePath: (r.storage_path as string | null) ?? null,
    status: r.status as ReceivedDocumentStatus,
    invoiceId: (r.invoice_id as string | null) ?? null,
    autoConfirmed: r.auto_confirmed === true,
    errorCode: (r.error_code as string | null) ?? null,
    errorMessage: (r.error_message as string | null) ?? null,
    attempts: Number(r.attempts ?? 0),
    nextAttemptAt: date(r.next_attempt_at),
    lockedAt: date(r.locked_at),
    forceAi: r.force_ai === true,
    createdBy: r.created_by as string,
    createdAt: new Date(r.created_at as string),
    updatedAt: new Date(r.updated_at as string),
  };
}

/** Tabela `invoice_received_documents` (migração 20261229100000). Mesmo padrão da fila do email. */
export class SupabaseReceivedDocumentRepository implements ReceivedDocumentRepositoryPort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async insertMany(organizationId: OrganizationId, docs: NewReceivedDocument[]): Promise<ReceivedDocument[]> {
    const { data, error } = await this.scopedQuery(organizationId)
      .table(TABLE)
      .insert(docs.map((d) => ({ id: d.id, channel: d.channel, filename: d.filename, content_type: d.contentType, size_bytes: d.sizeBytes, storage_path: d.storagePath, created_by: d.createdBy })))
      .select("*");
    if (error) throw new Error(error.message);
    return ((data ?? []) as unknown as Record<string, unknown>[]).map(toEntity);
  }

  async findDue(organizationId: OrganizationId, now: Date, staleBefore: Date, limit: number): Promise<ReceivedDocument[]> {
    const { data, error } = await this.scopedQuery(organizationId)
      .table(TABLE)
      .select("*")
      .or(`status.eq.received,and(status.eq.read_error,next_attempt_at.lte.${now.toISOString()}),and(status.eq.reading,locked_at.lt.${staleBefore.toISOString()})`)
      .order("created_at", { ascending: true })
      .limit(limit);
    if (error) throw new Error(error.message);
    return ((data ?? []) as unknown as Record<string, unknown>[]).map(toEntity);
  }

  async claim(organizationId: OrganizationId, d: ReceivedDocument, now: Date): Promise<ReceivedDocument | null> {
    // Condicional ao estado e ao nº de tentativas lidos (como na fila do email — nunca pela hora de alteração).
    const { data, error } = await this.scopedQuery(organizationId)
      .table(TABLE)
      .update({ status: "reading", locked_at: now.toISOString(), attempts: d.attempts + 1, updated_at: now.toISOString() })
      .eq("id", d.id)
      .eq("status", d.status)
      .eq("attempts", d.attempts)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? toEntity(data as unknown as Record<string, unknown>) : null;
  }

  async update(organizationId: OrganizationId, id: string, p: ReceivedDocumentUpdate): Promise<void> {
    const row: Record<string, unknown> = { status: p.status, updated_at: new Date().toISOString(), locked_at: null };
    if (p.invoiceId !== undefined) row.invoice_id = p.invoiceId;
    if (p.autoConfirmed !== undefined) row.auto_confirmed = p.autoConfirmed;
    if (p.errorCode !== undefined) row.error_code = p.errorCode;
    if (p.errorMessage !== undefined) row.error_message = p.errorMessage;
    if (p.nextAttemptAt !== undefined) row.next_attempt_at = p.nextAttemptAt ? p.nextAttemptAt.toISOString() : null;
    if (p.storagePath !== undefined) row.storage_path = p.storagePath;
    if (p.attempts !== undefined) row.attempts = p.attempts;
    if (p.forceAi !== undefined) row.force_ai = p.forceAi;
    const { error } = await this.scopedQuery(organizationId).table(TABLE).update(row).eq("id", id);
    if (error) throw new Error(error.message);
  }

  async delete(organizationId: OrganizationId, id: string): Promise<void> {
    const { error } = await this.scopedQuery(organizationId).table(TABLE).delete().eq("id", id);
    if (error) throw new Error(error.message);
  }

  async findById(organizationId: OrganizationId, id: string): Promise<ReceivedDocument | null> {
    const { data, error } = await this.scopedQuery(organizationId).table(TABLE).select("*").eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    return data ? toEntity(data as unknown as Record<string, unknown>) : null;
  }

  async listRecent(organizationId: OrganizationId, limit: number): Promise<ReceivedDocument[]> {
    const { data, error } = await this.scopedQuery(organizationId).table(TABLE).select("*").order("created_at", { ascending: false }).limit(limit);
    if (error) throw new Error(error.message);
    return ((data ?? []) as unknown as Record<string, unknown>[]).map(toEntity);
  }
}
