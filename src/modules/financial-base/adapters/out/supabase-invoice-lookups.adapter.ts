import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type {
  CategoryCatalogEntryDto,
  CategoryLookupDto,
  CategoryRulesDto,
  SupplierLookupDto,
} from "../../domain/ports/in/invoice-lookups.port.js";
import type { InvoiceLookupsStorePort } from "../../domain/ports/out/invoice-lookups-store.port.js";

const SUPPLIER_COLUMNS =
  "id, name, nif, default_cost_center_group_id, default_cost_center_category_id, default_financial_type, default_location_id, default_financial_mode, logo_url";

function toSummary(row: Record<string, unknown>): SupplierLookupDto {
  return {
    id: row.id as string,
    name: row.name as string,
    nif: (row.nif as string | null) ?? null,
    defaultCostCenterGroupId: (row.default_cost_center_group_id as string | null) ?? null,
    defaultCostCenterCategoryId: (row.default_cost_center_category_id as string | null) ?? null,
    defaultFinancialType: (row.default_financial_type as string | null) ?? null,
    defaultLocationId: (row.default_location_id as string | null) ?? null,
    defaultFinancialMode: (row.default_financial_mode as SupplierLookupDto["defaultFinancialMode"]) ?? null,
    logoUrl: (row.logo_url as string | null | undefined) ?? null,
  };
}

/**
 * Subcategorias, catálogo, fornecedores e identidade da organização (só leitura) para as Faturas.
 * SQL vindo do módulo invoices (F6b-6), igual.
 */
export class SupabaseInvoiceLookupsAdapter implements InvoiceLookupsStorePort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async categoryRules(organizationId: OrganizationId, id: string): Promise<CategoryRulesDto | null> {
    const { data, error } = await this.scopedQuery(organizationId)
      .table("cost_center_categories")
      .select("id, financial_type, affects_dre, affects_cashflow, affects_profitability, requires_channel, requires_allocation")
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    const row = data as unknown as Record<string, unknown>;
    return {
      id: row.id as string,
      financialType: row.financial_type as string,
      affectsDre: Boolean(row.affects_dre),
      affectsCashflow: Boolean(row.affects_cashflow),
      affectsProfitability: Boolean(row.affects_profitability),
      requiresChannel: Boolean(row.requires_channel),
      requiresAllocation: Boolean(row.requires_allocation),
    };
  }

  async categoriesByIds(organizationId: OrganizationId, ids: string[]): Promise<CategoryLookupDto[]> {
    if (ids.length === 0) return [];
    const { data, error } = await this.scopedQuery(organizationId)
      .table("cost_center_categories")
      .select("id, code, name, financial_type, group_id, is_active")
      .in("id", ids);
    if (error) throw new Error(error.message);
    return ((data ?? []) as unknown as Record<string, unknown>[]).map((row) => ({
      id: row.id as string,
      code: row.code as string,
      name: row.name as string,
      financialType: (row.financial_type as string | null) ?? null,
      groupId: row.group_id as string,
      isActive: row.is_active !== false,
    }));
  }

  async categoryCatalog(organizationId: OrganizationId): Promise<CategoryCatalogEntryDto[]> {
    const [cats, groups] = await Promise.all([
      this.scopedQuery(organizationId).table("cost_center_categories").select("id, group_id, code, name, is_active"),
      this.scopedQuery(organizationId).table("cost_center_groups").select("id, name, is_active"),
    ]);
    if (cats.error) throw new Error(cats.error.message);
    if (groups.error) throw new Error(groups.error.message);
    const groupById = new Map(((groups.data ?? []) as unknown as { id: string; name: string; is_active: boolean }[]).map((g) => [g.id, g]));
    return ((cats.data ?? []) as unknown as { id: string; group_id: string; code: string; name: string; is_active: boolean }[]).map((c) => {
      const g = groupById.get(c.group_id);
      return { id: c.id, code: c.code, name: c.name, groupName: g?.name ?? "", isActive: c.is_active && (g?.is_active ?? true) };
    });
  }

  async supplierByNif(organizationId: OrganizationId, nif: string): Promise<SupplierLookupDto | null> {
    const { data, error } = await this.scopedQuery(organizationId)
      .table("suppliers")
      .select(SUPPLIER_COLUMNS)
      .eq("nif", nif)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    return toSummary(data as unknown as Record<string, unknown>);
  }

  async supplierById(organizationId: OrganizationId, id: string): Promise<SupplierLookupDto | null> {
    const { data, error } = await this.scopedQuery(organizationId)
      .table("suppliers")
      .select(SUPPLIER_COLUMNS)
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? toSummary(data as unknown as Record<string, unknown>) : null;
  }

  async suppliersByName(organizationId: OrganizationId, query: string): Promise<SupplierLookupDto[]> {
    const { data, error } = await this.scopedQuery(organizationId)
      .table("suppliers")
      .select(SUPPLIER_COLUMNS)
      .ilike("name", `%${query}%`)
      .limit(10);
    if (error) throw new Error(error.message);
    return ((data ?? []) as unknown as Record<string, unknown>[]).map((r) => toSummary(r));
  }

  async allSuppliers(organizationId: OrganizationId): Promise<SupplierLookupDto[]> {
    const { data, error } = await this.scopedQuery(organizationId).table("suppliers").select(SUPPLIER_COLUMNS);
    if (error) throw new Error(error.message);
    return ((data ?? []) as unknown as Record<string, unknown>[]).map((r) => toSummary(r));
  }

  async supplierForHint(organizationId: OrganizationId, supplierId: string): Promise<SupplierLookupDto | null> {
    const { data: supplier, error: supplierError } = await this.scopedQuery(organizationId)
      .table("suppliers")
      .select("id, name, nif, default_cost_center_group_id, default_cost_center_category_id, default_financial_type")
      .eq("id", supplierId)
      .maybeSingle();
    if (supplierError) throw new Error(supplierError.message);
    if (!supplier) return null;
    const s = supplier as unknown as Record<string, unknown>;
    return {
      id: s.id as string,
      name: s.name as string,
      nif: (s.nif as string | null) ?? null,
      defaultCostCenterGroupId: (s.default_cost_center_group_id as string | null) ?? null,
      defaultCostCenterCategoryId: (s.default_cost_center_category_id as string | null) ?? null,
      defaultFinancialType: (s.default_financial_type as string | null) ?? null,
    };
  }

  async organizationNif(organizationId: OrganizationId): Promise<string | null> {
    const { data, error } = await this.scopedQuery(organizationId)
      .table("organizations")
      .select("nif")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return (data as { nif: string | null } | null)?.nif ?? null;
  }

  async organizationTimezone(organizationId: OrganizationId): Promise<string> {
    const { data, error } = await this.scopedQuery(organizationId).table("organizations").select("timezone").maybeSingle();
    if (error) throw new Error(error.message);
    return (data as { timezone: string | null } | null)?.timezone || "Europe/Lisbon";
  }
}
