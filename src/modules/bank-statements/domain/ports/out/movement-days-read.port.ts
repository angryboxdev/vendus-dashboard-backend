import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/** Dias com movimentos importados, por conta, entre duas datas (inclusive), `YYYY-MM-DD`, sem repetidos. */
export interface MovementDaysReadPort {
  listMovementDays(organizationId: OrganizationId, from: string, to: string): Promise<{ bankAccountId: string; date: string }[]>;
}
