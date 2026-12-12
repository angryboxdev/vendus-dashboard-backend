import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { OccurrenceBankMatchDto, OccurrenceBankMatchReadPort } from "../../domain/ports/in/bank-match-read.port.js";
import type { OccurrenceBankMatchStorePort } from "../../domain/ports/out/occurrence-bank-match-store.port.js";

/** Porta de entrada das leituras da conciliação bancária (F6b-4: o dono das tabelas lê). */
export class OccurrenceBankMatchReadUseCase implements OccurrenceBankMatchReadPort {
  constructor(private readonly store: OccurrenceBankMatchStorePort) {}

  search(
    organizationId: OrganizationId,
    opts: { q?: string; dateFrom?: string; dateTo?: string; referenceDate?: string; limit?: number },
  ): Promise<OccurrenceBankMatchDto[]> {
    return this.store.search(organizationId, opts);
  }

  findByIds(organizationId: OrganizationId, ids: string[]): Promise<OccurrenceBankMatchDto[]> {
    return this.store.findByIds(organizationId, ids);
  }
}
