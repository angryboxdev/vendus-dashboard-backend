import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import {
  Invoice,
  type InvoiceStatus,
  type InvoiceSource,
  type InvoiceDocumentType,
  type AiExtractionStatus,
  type ReconciliationStatus,
  type LineDetailMode,
  type StockReviewOverride,
} from "../../domain/entities/invoice.js";
import type { InvoiceFilter, InvoiceRepositoryPort } from "../../domain/ports/out/invoice-repository.port.js";
import { normalizeNif } from "../../domain/utils/nif.js";

function toEntity(row: Record<string, unknown>): Invoice {
  return Invoice.reconstitute({
    id: row.id as string,
    supplierId: (row.supplier_id as string | null) ?? null,
    supplierName: row.supplier_name as string,
    supplierNifSnapshot: (row.supplier_nif_snapshot as string | null) ?? null,
    invoiceNumber: row.invoice_number as string,
    invoiceDate: new Date(row.invoice_date as string),
    dueDate: row.due_date ? new Date(row.due_date as string) : null,
    paidAt: row.paid_at ? new Date(row.paid_at as string) : null,
    isDirectDebit: (row.is_direct_debit as boolean | null) ?? false,
    directDebitDate: row.direct_debit_date ? new Date(row.direct_debit_date as string) : null,
    subtotalWithoutVat: row.subtotal_without_vat as number,
    totalVat: row.total_vat as number,
    totalWithVat: row.total_with_vat as number,
    documentType: ((row.document_type as string | null) ?? "invoice") as InvoiceDocumentType,
    status: row.status as InvoiceStatus,
    reconciliationStatus: ((row.reconciliation_status as string | null) ?? "none") as ReconciliationStatus,
    lineDetailMode: ((row.line_detail_mode as string | null) ?? "simple") as LineDetailMode,
    paymentBankAccountId: (row.payment_bank_account_id as string | null) ?? null,
    paymentMethod: (row.payment_method as string | null) ?? null,
    paymentNotes: (row.payment_notes as string | null) ?? null,
    competenceDate: row.competence_date ? new Date(row.competence_date as string) : null,
    notes: (row.notes as string | null) ?? null,
    attachmentUrl: (row.attachment_url as string | null) ?? null,
    source: ((row.source as string | null) ?? "manual") as InvoiceSource,
    aiExtractionStatus: (row.ai_extraction_status as AiExtractionStatus | null) ?? null,
    aiConfidence: (row.ai_confidence as number | null) ?? null,
    requiresReview: (row.requires_review as boolean | null) ?? false,
    costCenterGroupId: (row.cost_center_group_id as string | null) ?? null,
    costCenterCategoryId: (row.cost_center_category_id as string | null) ?? null,
    financialType: (row.financial_type as string | null) ?? null,
    affectsDre: (row.affects_dre as boolean | null) ?? true,
    affectsCashflow: (row.affects_cashflow as boolean | null) ?? true,
    affectsProfitability: (row.affects_profitability as boolean | null) ?? false,
    currency: (row.currency as string | null) ?? "EUR",
    stockReviewOverride: ((row.stock_review_override as string | null) ?? "auto") as StockReviewOverride,
    stockReviewOverrideReason: (row.stock_review_override_reason as string | null) ?? null,
    importOrigin: row.import_origin === "stock" ? "stock" : null,
    intakeSource: row.intake_source === "email" ? "email" : null,
    paymentGroupId: (row.payment_group_id as string | null) ?? null,
    manualPaidCents: row.manual_paid_cents == null ? null : Number(row.manual_paid_cents),
    paymentChannel: row.payment_channel === "company_account" || row.payment_channel === "off_bank" ? row.payment_channel : null,
    // Só leitura (escritos à parte pelo adapter de leitura; `toRow` não os toca).
    readingSource: row.reading_source === "deterministic" || row.reading_source === "ai" ? row.reading_source : null,
    fiscalQrFields: row.fiscal_qr && typeof row.fiscal_qr === "object" ? (row.fiscal_qr as Record<string, string>) : null,
    // Atribuído pelo trigger da migração 20261231100000; `toRow` nunca o escreve.
    entryNumber: row.entry_number == null ? null : Number(row.entry_number),
    obligation:
      row.document_kind === "tax_obligation" || row.document_kind === "contribution_obligation"
        ? { kind: row.document_kind, paymentReference: (row.payment_reference as string | null) ?? null, mbEntity: (row.mb_entity as string | null) ?? null, period: (row.obligation_period as string | null) ?? null }
        : null,
    createdAt: new Date(row.created_at as string),
    updatedAt: new Date(row.updated_at as string),
    version: (row.version as number | null) ?? 1,
  });
}

function toRow(invoice: Invoice): Record<string, unknown> {
  return {
    id: invoice.id,
    supplier_id: invoice.supplierId,
    supplier_name: invoice.supplierName,
    supplier_nif_snapshot: invoice.supplierNifSnapshot,
    invoice_number: invoice.invoiceNumber,
    invoice_date: invoice.invoiceDate.toISOString().slice(0, 10),
    due_date: invoice.dueDate?.toISOString().slice(0, 10) ?? null,
    paid_at: invoice.paidAt?.toISOString().slice(0, 10) ?? null,
    is_direct_debit: invoice.isDirectDebit,
    direct_debit_date: invoice.directDebitDate?.toISOString().slice(0, 10) ?? null,
    subtotal_without_vat: invoice.subtotalWithoutVat,
    total_vat: invoice.totalVat,
    total_with_vat: invoice.totalWithVat,
    document_type: invoice.documentType,
    status: invoice.status,
    reconciliation_status: invoice.reconciliationStatus,
    line_detail_mode: invoice.lineDetailMode,
    payment_bank_account_id: invoice.paymentBankAccountId,
    payment_method: invoice.paymentMethod,
    payment_notes: invoice.paymentNotes,
    competence_date: invoice.competenceDate?.toISOString().slice(0, 10) ?? null,
    notes: invoice.notes,
    attachment_url: invoice.attachmentUrl,
    source: invoice.source,
    ai_extraction_status: invoice.aiExtractionStatus,
    ai_confidence: invoice.aiConfidence,
    requires_review: invoice.requiresReview,
    cost_center_group_id: invoice.costCenterGroupId,
    cost_center_category_id: invoice.costCenterCategoryId,
    financial_type: invoice.financialType,
    affects_dre: invoice.affectsDre,
    affects_cashflow: invoice.affectsCashflow,
    affects_profitability: invoice.affectsProfitability,
    currency: invoice.currency,
    stock_review_override: invoice.stockReviewOverride,
    stock_review_override_reason: invoice.stockReviewOverrideReason,
    // Migração 20261109100000: obrigações (Finanças/Segurança Social); faturas de compra = 'purchase'.
    document_kind: invoice.obligation?.kind ?? "purchase",
    // Migração 20261112150000: só escrita quando definida (não depende da coluna nas faturas normais).
    ...(invoice.importOrigin && { import_origin: invoice.importOrigin }),
    // Migração 20261227100000 (fase 1, ADR-0047): só escrita quando definida.
    ...(invoice.manualPaidCents != null && { manual_paid_cents: invoice.manualPaidCents }),
    ...(invoice.paymentChannel && { payment_channel: invoice.paymentChannel }),
    payment_reference: invoice.obligation?.paymentReference ?? null,
    mb_entity: invoice.obligation?.mbEntity ?? null,
    obligation_period: invoice.obligation?.period ?? null,
    created_at: invoice.createdAt.toISOString(),
    updated_at: invoice.updatedAt.toISOString(),
  };
}

/**
 * Nunca guarda um `SupabaseClient` — recebe o factory `createScopedQuery`
 * (`ScopedQueryFactory`) injectado pelo composition root e constrói um
 * `ScopedQuery` por chamada (D2).
 */
export class SupabaseInvoiceRepository implements InvoiceRepositoryPort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async save(organizationId: OrganizationId, invoice: Invoice): Promise<void> {
    const { error } = await this.scopedQuery(organizationId).table("invoices").insert(toRow(invoice));
    if (error) throw new Error(error.message);
  }

  async findById(organizationId: OrganizationId, id: string): Promise<Invoice | null> {
    const { data, error } = await this.scopedQuery(organizationId)
      .table("invoices")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    return toEntity(data as unknown as Record<string, unknown>);
  }

  async findAll(organizationId: OrganizationId, filter?: InvoiceFilter): Promise<Invoice[]> {
    // Handle costCenterId filter via subquery on invoice_lines
    if (filter?.costCenterId) {
      const { data: lineRows } = await this.scopedQuery(organizationId)
        .table("invoice_lines")
        .select("invoice_id")
        .eq("cost_center_id", filter.costCenterId);
      const ids = [
        ...new Set(((lineRows ?? []) as unknown as Record<string, unknown>[]).map((r) => r.invoice_id as string)),
      ];
      if (ids.length === 0) return [];

      let q = this.scopedQuery(organizationId)
        .table("invoices")
        .select("*")
        .in("id", ids)
        .order("invoice_date", { ascending: false });
      if (filter.supplierId) q = q.eq("supplier_id", filter.supplierId);
      if (filter.status) q = q.eq("status", filter.status);
      if (filter.reconciliationStatus) q = q.eq("reconciliation_status", filter.reconciliationStatus);
      if (filter.from) q = q.gte("invoice_date", filter.from.toISOString().slice(0, 10));
      if (filter.to) q = q.lte("invoice_date", filter.to.toISOString().slice(0, 10));
      if (filter.isDirectDebit !== undefined) q = q.eq("is_direct_debit", filter.isDirectDebit);
      if (filter.documentType) q = q.eq("document_type", filter.documentType);
      if (filter.search) {
        const like = `%${filter.search}%`;
        q = q.or(`supplier_name.ilike.${like},invoice_number.ilike.${like}`);
      }
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      return ((data ?? []) as unknown as Record<string, unknown>[]).map((r) => toEntity(r));
    }

    let q = this.scopedQuery(organizationId)
      .table("invoices")
      .select("*")
      .order("invoice_date", { ascending: false });

    if (filter?.supplierId) q = q.eq("supplier_id", filter.supplierId);
    if (filter?.status) q = q.eq("status", filter.status);
    if (filter?.reconciliationStatus) q = q.eq("reconciliation_status", filter.reconciliationStatus);
    if (filter?.from) q = q.gte("invoice_date", filter.from.toISOString().slice(0, 10));
    if (filter?.to) q = q.lte("invoice_date", filter.to.toISOString().slice(0, 10));
    if (filter?.isDirectDebit !== undefined) q = q.eq("is_direct_debit", filter.isDirectDebit);
    if (filter?.documentType) q = q.eq("document_type", filter.documentType);
    if (filter?.search) {
      const like = `%${filter.search}%`;
      q = q.or(`supplier_name.ilike.${like},invoice_number.ilike.${like}`);
    }

    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return ((data ?? []) as unknown as Record<string, unknown>[]).map((r) => toEntity(r));
  }

  async update(organizationId: OrganizationId, invoice: Invoice): Promise<void> {
    const row = toRow(invoice);
    const { id, created_at, ...updateFields } = row;
    const { error } = await this.scopedQuery(organizationId)
      .table("invoices")
      .update(updateFields)
      .eq("id", id);
    if (error) throw new Error(error.message);
  }

  async delete(organizationId: OrganizationId, id: string): Promise<void> {
    const { error } = await this.scopedQuery(organizationId).table("invoices").delete().eq("id", id);
    if (error) throw new Error(error.message);
  }

  async findDuplicate(
    organizationId: OrganizationId,
    invoiceNumber: string,
    supplierId: string,
    excludeId?: string,
  ): Promise<Invoice | null> {
    // ilike sem wildcards é uma comparação exacta case-insensitive — tolera
    // faturas gravadas com capitalização diferente do mesmo número.
    let q = this.scopedQuery(organizationId)
      .table("invoices")
      .select("*")
      .ilike("invoice_number", invoiceNumber.trim())
      .eq("supplier_id", supplierId)
      .neq("status", "cancelled")
      .limit(1);
    if (excludeId) q = q.neq("id", excludeId);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) return null;
    return toEntity(data[0] as unknown as Record<string, unknown>);
  }

  async findSameDateAndTotal(
    organizationId: OrganizationId,
    criteria: { supplierId: string | null; supplierNif: string | null; invoiceDate: Date; totalWithVat: number; documentType: InvoiceDocumentType },
    excludeId?: string,
  ): Promise<Invoice | null> {
    const targetNif = criteria.supplierNif ? normalizeNif(criteria.supplierNif) : null;
    if (!criteria.supplierId && !targetNif) return null;
    let q = this.scopedQuery(organizationId)
      .table("invoices")
      .select("*")
      .eq("invoice_date", criteria.invoiceDate.toISOString().slice(0, 10))
      .eq("total_with_vat", criteria.totalWithVat)
      .eq("document_type", criteria.documentType)
      .neq("status", "cancelled")
      .limit(20);
    if (excludeId) q = q.neq("id", excludeId);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    // Mesmo fornecedor: pelo supplierId ligado ou pelo NIF (normalizado em memória, como em findDuplicateByNif).
    const match = ((data ?? []) as unknown as Record<string, unknown>[]).find((row) =>
      (criteria.supplierId && row["supplier_id"] === criteria.supplierId) ||
      (targetNif && row["supplier_nif_snapshot"] && normalizeNif(String(row["supplier_nif_snapshot"])) === targetNif),
    );
    return match ? toEntity(match) : null;
  }

  async findByFileHash(organizationId: OrganizationId, sha256: string): Promise<Invoice | null> {
    const { data, error } = await this.scopedQuery(organizationId)
      .table("invoices")
      .select("*")
      .eq("file_sha256", sha256)
      .neq("status", "cancelled")
      .order("created_at", { ascending: true })
      .limit(1);
    if (error) throw new Error(error.message);
    const row = ((data ?? []) as unknown as Record<string, unknown>[])[0];
    return row ? toEntity(row) : null;
  }

  async setPaymentGroup(organizationId: OrganizationId, invoiceIds: string[], groupId: string): Promise<void> {
    if (!invoiceIds.length) return;
    const { error } = await this.scopedQuery(organizationId).table("invoices").update({ payment_group_id: groupId }).in("id", invoiceIds);
    if (error) throw new Error(error.message);
  }

  async findByPaymentGroup(organizationId: OrganizationId, groupId: string): Promise<Invoice[]> {
    const { data, error } = await this.scopedQuery(organizationId)
      .table("invoices")
      .select("*")
      .eq("payment_group_id", groupId)
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    return ((data ?? []) as unknown as Record<string, unknown>[]).map(toEntity);
  }

  async setIntakeSource(organizationId: OrganizationId, invoiceId: string, source: "email"): Promise<void> {
    const { error } = await this.scopedQuery(organizationId).table("invoices").update({ intake_source: source }).eq("id", invoiceId);
    if (error) throw new Error(error.message);
  }

  async setFileHash(organizationId: OrganizationId, invoiceId: string, sha256: string): Promise<void> {
    const { error } = await this.scopedQuery(organizationId).table("invoices").update({ file_sha256: sha256 }).eq("id", invoiceId);
    if (error) throw new Error(error.message);
  }

  async claimVersion(organizationId: OrganizationId, invoiceId: string, expectedVersion: number | null): Promise<number | null> {
    // Sem versão esperada: lê a atual e incrementa condicionalmente (repete se outra escrita passar à frente).
    for (let attempt = 0; attempt < (expectedVersion === null ? 3 : 1); attempt++) {
      let current = expectedVersion;
      if (current === null) {
        const { data, error } = await this.scopedQuery(organizationId).table("invoices").select("version").eq("id", invoiceId).maybeSingle();
        if (error) throw new Error(error.message);
        if (!data) return null;
        current = ((data as unknown as { version: number | null }).version) ?? 1;
      }
      const { data, error } = await this.scopedQuery(organizationId)
        .table("invoices")
        .update({ version: current + 1 })
        .eq("id", invoiceId)
        .eq("version", current)
        .select("version");
      if (error) throw new Error(error.message);
      if ((data ?? []).length) return current + 1;
    }
    return null;
  }

  async findIdsByLineDetailMode(organizationId: OrganizationId, modes: LineDetailMode[]): Promise<Set<string>> {
    if (modes.length === 0) return new Set();
    const { data, error } = await this.scopedQuery(organizationId).table("invoices").select("id").in("line_detail_mode", modes);
    if (error) throw new Error(error.message);
    return new Set(((data ?? []) as unknown as { id: string }[]).map((r) => r.id));
  }

  async findPendingDirectDebits(organizationId: OrganizationId): Promise<Invoice[]> {
    const today = new Date().toISOString().slice(0, 10);
    const { data, error } = await this.scopedQuery(organizationId)
      .table("invoices")
      .select("*")
      .eq("is_direct_debit", true)
      .lte("direct_debit_date", today)
      .not("status", "in", '("paid","cancelled")');
    if (error) throw new Error(error.message);
    return ((data ?? []) as unknown as Record<string, unknown>[]).map((r) => toEntity(r));
  }

  async findDuplicateByNif(
    organizationId: OrganizationId,
    invoiceNumber: string,
    supplierNif: string,
    excludeId?: string,
  ): Promise<Invoice | null> {
    // supplier_nif_snapshot é gravado tal como a IA o extraiu (ou o utilizador
    // o editou), sem normalização — comparar com .eq() falha sempre que o
    // mesmo NIF aparece formatado de forma diferente entre duas faturas (ex:
    // espaços, pontos, hífens). Filtra candidatos por número (case-insensitive)
    // e status, e decide o match final em memória usando normalizeNif().
    let q = this.scopedQuery(organizationId)
      .table("invoices")
      .select("*")
      .ilike("invoice_number", invoiceNumber.trim())
      .not("supplier_nif_snapshot", "is", null)
      .neq("status", "cancelled");
    if (excludeId) q = q.neq("id", excludeId);
    const { data, error } = await q;
    if (error) throw new Error(error.message);

    const target = normalizeNif(supplierNif);
    const match = ((data ?? []) as unknown as Record<string, unknown>[]).find(
      (row) => normalizeNif(String(row["supplier_nif_snapshot"] ?? "")) === target,
    );
    return match ? toEntity(match) : null;
  }
}
