import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/** Definições de faturas por empresa (fase 2, B6). */
export interface InvoiceSettings {
  /** Confirmar sozinhas as faturas lidas pelo QR da AT sem problemas (aplicado pela fila de leitura, fase 3). */
  autoConfirmWithQr: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
}

export const DEFAULT_INVOICE_SETTINGS: InvoiceSettings = { autoConfirmWithQr: false, updatedAt: null, updatedBy: null };

export interface InvoiceSettingsRepositoryPort {
  /** Sem registo → as definições por defeito. */
  get(organizationId: OrganizationId): Promise<InvoiceSettings>;
  save(organizationId: OrganizationId, settings: { autoConfirmWithQr: boolean }, actor: string): Promise<InvoiceSettings>;
}
