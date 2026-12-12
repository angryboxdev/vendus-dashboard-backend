import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { PayableInvoiceDto, PayableInvoiceReadPort } from "../../domain/ports/in/payable-read.port.js";
import type { PayableInvoiceStorePort } from "../../domain/ports/out/payable-invoice-store.port.js";

/** Porta de entrada da leitura das contas a pagar (F6b-7: o dono da tabela lê). */
export class PayableInvoiceReadUseCase implements PayableInvoiceReadPort {
  constructor(private readonly store: PayableInvoiceStorePort) {}

  findById(organizationId: OrganizationId, id: string): Promise<PayableInvoiceDto | null> {
    return this.store.findById(organizationId, id);
  }
}
