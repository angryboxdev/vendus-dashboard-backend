import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import { DEFAULT_INVOICE_SETTINGS, type InvoiceSettings, type InvoiceSettingsRepositoryPort } from "../../domain/ports/out/invoice-settings.port.js";

/** Tabela `invoice_settings` (migração 20261228100000): uma linha por empresa. */
export class SupabaseInvoiceSettingsRepository implements InvoiceSettingsRepositoryPort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async get(organizationId: OrganizationId): Promise<InvoiceSettings> {
    const { data, error } = await this.scopedQuery(organizationId).table("invoice_settings").select("auto_confirm_with_qr, updated_at, updated_by").maybeSingle();
    if (error) throw new Error(error.message);
    const row = data as { auto_confirm_with_qr: boolean; updated_at: string | null; updated_by: string | null } | null;
    return row ? { autoConfirmWithQr: row.auto_confirm_with_qr === true, updatedAt: row.updated_at, updatedBy: row.updated_by } : DEFAULT_INVOICE_SETTINGS;
  }

  async save(organizationId: OrganizationId, settings: { autoConfirmWithQr: boolean }, actor: string): Promise<InvoiceSettings> {
    const updatedAt = new Date().toISOString();
    const { error } = await this.scopedQuery(organizationId)
      .table("invoice_settings")
      .upsert({ auto_confirm_with_qr: settings.autoConfirmWithQr, updated_by: actor, updated_at: updatedAt }, { onConflict: "org_id" });
    if (error) throw new Error(error.message);
    return { autoConfirmWithQr: settings.autoConfirmWithQr, updatedAt, updatedBy: actor };
  }
}
