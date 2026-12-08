import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/** Definições de faturas por empresa (fase 2, B6). */
export interface InvoiceSettings {
  /** Confirmar sozinhas as faturas lidas pelo QR da AT sem problemas (aplicado pela fila de leitura, fase 3). */
  autoConfirmWithQr: boolean;
  /** Fase 4: o novo ecrã de Faturas está ligado para esta empresa (piloto). */
  newScreenEnabled: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
}

export const DEFAULT_INVOICE_SETTINGS: InvoiceSettings = { autoConfirmWithQr: false, newScreenEnabled: false, updatedAt: null, updatedBy: null };

export type InvoiceSettingsPatch = Partial<Pick<InvoiceSettings, "autoConfirmWithQr" | "newScreenEnabled">>;

export interface InvoiceSettingsRepositoryPort {
  /** Sem registo → as definições por defeito. */
  get(organizationId: OrganizationId): Promise<InvoiceSettings>;
  /** Só os campos indicados mudam; os outros ficam como estão. */
  save(organizationId: OrganizationId, patch: InvoiceSettingsPatch, actor: string): Promise<InvoiceSettings>;
}
