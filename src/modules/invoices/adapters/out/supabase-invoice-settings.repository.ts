import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import { DEFAULT_INVOICE_SETTINGS, type InvoiceSettings, type InvoiceSettingsPatch, type InvoiceSettingsRepositoryPort } from "../../domain/ports/out/invoice-settings.port.js";

/** Tabela `invoice_settings` (migrações 20261228100000 e 20261230100000): uma linha por empresa. */
export class SupabaseInvoiceSettingsRepository implements InvoiceSettingsRepositoryPort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async get(organizationId: OrganizationId): Promise<InvoiceSettings> {
    const { data, error } = await this.scopedQuery(organizationId).table("invoice_settings").select("*").maybeSingle();
    if (error) throw new Error(error.message);
    const row = data as { auto_confirm_with_qr?: boolean; new_screen_enabled?: boolean; updated_at?: string | null; updated_by?: string | null } | null;
    return row
      ? { autoConfirmWithQr: row.auto_confirm_with_qr === true, newScreenEnabled: row.new_screen_enabled === true, updatedAt: row.updated_at ?? null, updatedBy: row.updated_by ?? null }
      : DEFAULT_INVOICE_SETTINGS;
  }

  async save(organizationId: OrganizationId, patch: InvoiceSettingsPatch, actor: string): Promise<InvoiceSettings> {
    const updatedAt = new Date().toISOString();
    const row: Record<string, unknown> = { updated_by: actor, updated_at: updatedAt };
    if (patch.autoConfirmWithQr !== undefined) row.auto_confirm_with_qr = patch.autoConfirmWithQr;
    if (patch.newScreenEnabled !== undefined) row.new_screen_enabled = patch.newScreenEnabled;
    const { error } = await this.scopedQuery(organizationId).table("invoice_settings").upsert(row, { onConflict: "org_id" });
    if (error) throw new Error(error.message);
    return this.get(organizationId);
  }
}
