import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type {
  SupplierInvoiceListRowDto,
  SupplierInvoiceSummaryDto,
  SupplierInvoicesReadPort,
  SupplierPlanningInvoicesDto,
  SupplierPurchasedLineDto,
} from "../../domain/ports/in/supplier-read.port.js";
import type { SupplierInvoicesStorePort } from "../../domain/ports/out/supplier-invoices-store.port.js";

/** Porta de entrada das leituras da ficha do fornecedor (F6b-8: o dono da tabela lê). */
export class SupplierInvoicesReadUseCase implements SupplierInvoicesReadPort {
  constructor(private readonly store: SupplierInvoicesStorePort) {}

  summariesForSuppliers(organizationId: OrganizationId, supplierIds: string[]): Promise<SupplierInvoiceSummaryDto[]> {
    return this.store.summariesForSuppliers(organizationId, supplierIds);
  }

  listBySupplier(organizationId: OrganizationId, supplierId: string, filter?: { startDate?: Date; endDate?: Date }): Promise<SupplierInvoiceListRowDto[]> {
    return this.store.listBySupplier(organizationId, supplierId, filter);
  }

  purchasedLines(organizationId: OrganizationId, supplierId: string): Promise<SupplierPurchasedLineDto[]> {
    return this.store.purchasedLines(organizationId, supplierId);
  }

  planningInvoices(organizationId: OrganizationId, supplierId: string, since: string): Promise<SupplierPlanningInvoicesDto> {
    return this.store.planningInvoices(organizationId, supplierId, since);
  }
}
