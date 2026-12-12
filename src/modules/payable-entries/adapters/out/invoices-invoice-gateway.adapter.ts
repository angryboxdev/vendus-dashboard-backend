import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { MarkInvoicePaidPort } from "../../../invoices/domain/ports/in/invoice.ports.js";
import type { InvoiceReadPort, InvoiceSnapshot } from "../../domain/ports/out/invoice-read.port.js";

/**
 * Pagar uma conta a pagar ligada a uma fatura paga a fatura **pela porta do módulo invoices**
 * (ADR-0047: um só caminho muda o estado de pagamento — versão, auditoria e «a confirmar no banco»),
 * nunca escrevendo a tabela `invoices`. A leitura também é do módulo invoices (`PayableInvoiceReadPort`, F6b-7).
 */
export class InvoicesInvoiceGatewayAdapter implements InvoiceReadPort {
  constructor(
    private readonly read: Pick<InvoiceReadPort, "findById">,
    private readonly markInvoicePaid: MarkInvoicePaidPort,
  ) {}

  findById(organizationId: OrganizationId, id: string): Promise<InvoiceSnapshot | null> {
    return this.read.findById(organizationId, id);
  }

  async markPaid(organizationId: OrganizationId, invoiceId: string, paidAt: Date): Promise<void> {
    const invoice = await this.read.findById(organizationId, invoiceId);
    // Fatura anulada ou já paga: nada a fazer (como antes, não se reabre nem se sobrepõe a data).
    if (!invoice || invoice.status === "cancelled" || invoice.status === "paid") return;
    await this.markInvoicePaid.execute({ organizationId, id: invoiceId, paidAt: paidAt.toISOString().slice(0, 10) });
  }
}
