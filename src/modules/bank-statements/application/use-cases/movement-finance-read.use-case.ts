import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type {
  BankMovementFinanceReadPort,
  FinanceCreditDto,
  FinanceDayMovementDto,
  FinanceDebitDto,
} from "../../domain/ports/in/finance-read.port.js";
import type { MovementFinanceStorePort } from "../../domain/ports/out/movement-finance-store.port.js";

/** Porta de entrada das leituras do Fluxo de caixa / DRE (F6b-3: o dono das tabelas lê). */
export class MovementFinanceReadUseCase implements BankMovementFinanceReadPort {
  constructor(private readonly store: MovementFinanceStorePort) {}

  listDebits(organizationId: OrganizationId, from: string, to: string): Promise<FinanceDebitDto[]> {
    return this.store.listDebits(organizationId, from, to);
  }

  listCredits(organizationId: OrganizationId, from: string, to: string): Promise<FinanceCreditDto[]> {
    return this.store.listCredits(organizationId, from, to);
  }

  allocatedToInvoices(organizationId: OrganizationId, invoiceIds: string[]): Promise<Map<string, number>> {
    return this.store.allocatedToInvoices(organizationId, invoiceIds);
  }

  lastDayMovements(organizationId: OrganizationId, accountId: string, date: string, inclusive: boolean): Promise<FinanceDayMovementDto[] | null> {
    return this.store.lastDayMovements(organizationId, accountId, date, inclusive);
  }
}
