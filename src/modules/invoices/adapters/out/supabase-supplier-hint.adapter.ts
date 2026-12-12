import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type { SupplierHintPort } from "../../domain/ports/out/supplier-hint.port.js";
import type { SupplierSummary } from "../../domain/ports/out/supplier-lookup.port.js";
import type { InvoiceLookupsPort } from "../../../financial-base/domain/ports/in/invoice-lookups.port.js";

/**
 * Sugestões (`supplier_import_hints`, deste módulo); o fornecedor é lido pela porta da Base financeira
 * (F6b-6). Nunca guarda um `SupabaseClient` — recebe o factory `createScopedQuery` (D2).
 */
export class SupabaseSupplierHintAdapter implements SupplierHintPort {
  constructor(
    private readonly scopedQuery: ScopedQueryFactory,
    private readonly lookups: InvoiceLookupsPort,
  ) {}

  async findByNormalizedName(organizationId: OrganizationId, normalizedName: string): Promise<SupplierSummary | null> {
    const { data: hint, error: hintError } = await this.scopedQuery(organizationId)
      .table("supplier_import_hints")
      .select("supplier_id")
      .eq("normalized_name", normalizedName)
      .order("use_count", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (hintError) throw new Error(hintError.message);
    if (!hint) return null;

    const supplierId = (hint as unknown as Record<string, unknown>).supplier_id as string;

    return this.lookups.supplierForHint(organizationId, supplierId);
  }

  async save(organizationId: OrganizationId, normalizedName: string, supplierId: string): Promise<void> {
    const { data: existing, error: selectError } = await this.scopedQuery(organizationId)
      .table("supplier_import_hints")
      .select("id, use_count")
      .match({ normalized_name: normalizedName, supplier_id: supplierId })
      .maybeSingle();

    if (selectError) throw new Error(selectError.message);

    if (existing) {
      const row = existing as unknown as Record<string, unknown>;
      const { error } = await this.scopedQuery(organizationId)
        .table("supplier_import_hints")
        .update({
          use_count: (row.use_count as number) + 1,
          updated_at: new Date().toISOString(),
        })
        .eq("id", row.id as string);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await this.scopedQuery(organizationId)
        .table("supplier_import_hints")
        .insert({ normalized_name: normalizedName, supplier_id: supplierId });
      if (error) throw new Error(error.message);
    }
  }
}
