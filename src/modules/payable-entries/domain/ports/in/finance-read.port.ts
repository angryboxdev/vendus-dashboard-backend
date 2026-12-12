import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/** Conta a pagar vista pelo Fluxo de caixa / DRE: a fatura e o centro de custo. */
export interface PayableFinanceDto {
  id: string;
  invoiceId: string | null;
  costCenterId: string | null;
}

/** Leitura das contas a pagar para o módulo cash-flow (F6b-3): só este módulo lê `payable_entries`. */
export interface PayableFinanceReadPort {
  findByIds(organizationId: OrganizationId, ids: string[]): Promise<PayableFinanceDto[]>;
}
