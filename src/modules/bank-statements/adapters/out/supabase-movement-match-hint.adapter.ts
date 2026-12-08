import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type { MovementMatchHintPort } from "../../domain/ports/out/movement-match-hint.port.js";

export class SupabaseMovementMatchHintAdapter implements MovementMatchHintPort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async findSupplierByDescription(
    organizationId: OrganizationId,
    normalizedDesc: string
  ): Promise<string | null> {
    const { data, error } = await this.scopedQuery(organizationId)
      .table("bank_movement_match_hints")
      .select("supplier_id, use_count")
      .eq("normalized_description", normalizedDesc)
      .order("use_count", { ascending: false })
      .limit(2);

    if (error) throw new Error(error.message);
    const rows = (data ?? []) as unknown as { supplier_id: string; use_count: number }[];
    const [top, second] = rows;
    if (!top) return null;
    // Só um fornecedor claramente dominante (mais do dobro das vezes do segundo) — senão a descrição
    // não decide (ex.: «duc» Goldenergy ×2 vs Tesouro ×1).
    if (second && top.use_count <= 2 * second.use_count) return null;
    return top.supplier_id;
  }

  async save(organizationId: OrganizationId, normalizedDesc: string, supplierId: string): Promise<void> {
    const { data: existing, error: selectError } = await this.scopedQuery(organizationId)
      .table("bank_movement_match_hints")
      .select("id, use_count")
      .match({ normalized_description: normalizedDesc, supplier_id: supplierId })
      .maybeSingle();

    if (selectError) throw new Error(selectError.message);

    if (existing) {
      const row = existing as unknown as Record<string, unknown>;
      const { error } = await this.scopedQuery(organizationId)
        .table("bank_movement_match_hints")
        .update({
          use_count: (row.use_count as number) + 1,
          updated_at: new Date().toISOString(),
        })
        .eq("id", row.id as string);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await this.scopedQuery(organizationId)
        .table("bank_movement_match_hints")
        .insert({ normalized_description: normalizedDesc, supplier_id: supplierId });
      if (error) throw new Error(error.message);
    }
  }
}
