import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { OccurrenceFinanceDto, OccurrenceFinanceReadPort } from "../../domain/ports/in/finance-read.port.js";
import type { OccurrenceFinanceStorePort } from "../../domain/ports/out/occurrence-finance-store.port.js";

/** Porta de entrada da leitura do Fluxo de caixa / DRE (F6b-3: o dono das tabelas lê). */
export class OccurrenceFinanceReadUseCase implements OccurrenceFinanceReadPort {
  constructor(private readonly store: OccurrenceFinanceStorePort) {}

  findByIds(organizationId: OrganizationId, ids: string[]): Promise<OccurrenceFinanceDto[]> {
    return this.store.findByIds(organizationId, ids);
  }
}
