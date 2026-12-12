import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { CostCenterCatalogDto, GetCostCenterCatalogPort } from "../../domain/ports/in/cost-center-catalog.port.js";
import type { CostCenterCatalogStorePort } from "../../domain/ports/out/cost-center-catalog-store.port.js";

/** Porta de entrada do catálogo para o Fluxo de caixa / DRE (F6b-3: o dono das tabelas lê). */
export class GetCostCenterCatalogUseCase implements GetCostCenterCatalogPort {
  constructor(private readonly store: CostCenterCatalogStorePort) {}

  execute(organizationId: OrganizationId): Promise<CostCenterCatalogDto> {
    return this.store.execute(organizationId);
  }
}
