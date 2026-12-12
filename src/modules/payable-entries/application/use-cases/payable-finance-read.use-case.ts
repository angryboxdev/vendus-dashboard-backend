import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { PayableFinanceDto, PayableFinanceReadPort } from "../../domain/ports/in/finance-read.port.js";
import type { PayableFinanceStorePort } from "../../domain/ports/out/payable-finance-store.port.js";

/** Porta de entrada da leitura do Fluxo de caixa / DRE (F6b-3: o dono da tabela lê). */
export class PayableFinanceReadUseCase implements PayableFinanceReadPort {
  constructor(private readonly store: PayableFinanceStorePort) {}

  findByIds(organizationId: OrganizationId, ids: string[]): Promise<PayableFinanceDto[]> {
    return this.store.findByIds(organizationId, ids);
  }
}
