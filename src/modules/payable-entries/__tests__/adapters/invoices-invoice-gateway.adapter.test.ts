import { InvoicesInvoiceGatewayAdapter } from "../../adapters/out/invoices-invoice-gateway.adapter.js";
import type { InvoiceSnapshot } from "../../domain/ports/out/invoice-read.port.js";
import type { MarkInvoicePaidCommand } from "../../../invoices/domain/ports/in/invoice.ports.js";
import type { PayableInvoiceReadPort } from "../../../invoices/domain/ports/in/payable-read.port.js";
import { mintOrganizationId } from "../../../../kernel/organization-id.js";

// Dados fictícios.
const ORG_ID = mintOrganizationId("org-test");

const snapshot = (status: string): InvoiceSnapshot => ({
  id: "inv-1", supplierId: null, supplierName: "Fornecedor Exemplo", invoiceNumber: "FT-1", dueDate: null, totalWithVat: 1000, status,
});

function build(status: string | null) {
  const calls: MarkInvoicePaidCommand[] = [];
  const adapter = new InvoicesInvoiceGatewayAdapter(
    { findById: async () => (status ? snapshot(status) : null) },
    { execute: async (c) => { calls.push(c); return {} as never; } },
  );
  return { adapter, calls };
}

describe("InvoicesInvoiceGatewayAdapter (ADR-0047: pagar a fatura só pelo módulo invoices)", () => {
  it("fatura por pagar → paga pela porta do módulo invoices, com a data do pagamento", async () => {
    const { adapter, calls } = build("pending");
    await adapter.markPaid(ORG_ID, "inv-1", new Date("2026-11-20T00:00:00.000Z"));
    expect(calls).toEqual([{ organizationId: ORG_ID, id: "inv-1", paidAt: "2026-11-20" }]);
  });

  it.each(["cancelled", "paid"])("fatura %s → nada a fazer", async (status) => {
    const { adapter, calls } = build(status);
    await adapter.markPaid(ORG_ID, "inv-1", new Date());
    expect(calls).toEqual([]);
  });

  it("fatura inexistente → nada a fazer", async () => {
    const { adapter, calls } = build(null);
    await adapter.markPaid(ORG_ID, "inv-1", new Date());
    expect(calls).toEqual([]);
  });

  it("a fatura é lida pela porta do módulo invoices (F6b-7) e chega tal como o dono a devolve", async () => {
    const asked: string[] = [];
    const invoices: PayableInvoiceReadPort = {
      async findById(o, id) { asked.push(`${o}:${id}`); return snapshot("pending"); },
    };
    const adapter = new InvoicesInvoiceGatewayAdapter(invoices, { execute: async () => ({}) as never });
    expect(await adapter.findById(ORG_ID, "inv-1")).toEqual(snapshot("pending"));
    expect(asked).toEqual([`${ORG_ID}:inv-1`]);
  });
});
