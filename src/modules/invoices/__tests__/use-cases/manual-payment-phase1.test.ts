import { ListInvoicesUseCase } from "../../application/use-cases/list-invoices.use-case.js";
import { MarkInvoicePaidUseCase } from "../../application/use-cases/mark-invoice-paid.use-case.js";
import { Invoice } from "../../domain/entities/invoice.js";
import { InvalidManualPaymentError } from "../../domain/errors.js";
import type { LedgerPayable, PayablesLedgerReadPort } from "../../domain/ports/out/payables-ledger-read.port.js";
import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { FakeCostCenterCategoryReader } from "../fakes/fake-cost-center-category-reader.js";
import { FakeInvoiceRepository } from "../fakes/fake-invoice-repository.js";
import { FakeOccurrenceSync } from "../fakes/fake-occurrence-sync.js";
import { FakeOrganizationIdentityRead } from "../fakes/fake-organization-identity-read.port.js";
import { FakePayableEntryWrite } from "../fakes/fake-payable-entry-write.js";

const ORG = mintOrganizationId("org-test");

class FakeLedger implements PayablesLedgerReadPort {
  payables: LedgerPayable[] = [];
  invoiceAlloc = new Map<string, number>();
  async listActivePayables() {
    return this.payables;
  }
  async allocatedByEntity() {
    return { invoice: this.invoiceAlloc, payable: new Map<string, number>() };
  }
}

const invoice = (o: Partial<Parameters<typeof Invoice.create>[0]> = {}) =>
  Invoice.create({ supplierName: "EDP", invoiceNumber: "FT 1", invoiceDate: new Date("2026-12-01"), dueDate: new Date("2099-01-01"), subtotalWithoutVat: 10_000, totalVat: 0, totalWithVat: 10_000, ...o });

function setup() {
  const repo = new FakeInvoiceRepository();
  const ledger = new FakeLedger();
  const payableWrite = new FakePayableEntryWrite();
  const markPaid = new MarkInvoicePaidUseCase(repo, payableWrite, new FakeOccurrenceSync(), ledger);
  const list = new ListInvoicesUseCase(repo, new FakeCostCenterCategoryReader(), undefined, undefined, { ledger, organization: new FakeOrganizationIdentityRead() });
  return { repo, ledger, markPaid, list };
}

describe("Fase 1 (ADR-0047): pagamento à mão parcial e com meio", () => {
  it("valor menor do que falta → parcial: continua por pagar e a lista mostra «Paga parcialmente» e o resto", async () => {
    const { repo, markPaid, list } = setup();
    const inv = invoice();
    await repo.save(ORG, inv);

    const dto = await markPaid.execute({ organizationId: ORG, id: inv.id, paidAt: "2026-12-02", amountCents: 3_000, channel: "off_bank" });
    expect(dto).toMatchObject({ status: "pending", manualPaidCents: 3_000, paymentChannel: "off_bank", paidAt: "2026-12-02" });

    const [row] = await list.execute(ORG);
    expect(row!.paymentState).toEqual({ kind: "partially_paid", remainingCents: 7_000, label: "Paga parcialmente" });
  });

  it("parciais somam-se; o que o banco já cobriu conta para «o que falta»; fechar o resto deixa a fatura paga", async () => {
    const { repo, ledger, markPaid, list } = setup();
    const inv = invoice();
    await repo.save(ORG, inv);
    ledger.invoiceAlloc.set(inv.id, 4_000);

    await markPaid.execute({ organizationId: ORG, id: inv.id, paidAt: "2026-12-02", amountCents: 2_000, channel: "company_account" });
    const done = await markPaid.execute({ organizationId: ORG, id: inv.id, paidAt: "2026-12-03", amountCents: 4_000, channel: "company_account" });
    expect(done.status).toBe("paid");

    const [row] = await list.execute(ORG);
    expect(row!.paymentState).toEqual({ kind: "paid_pending_bank", paidOn: "2026-12-03", label: "Paga · a confirmar no banco" });
  });

  it("sem valor: comportamento de sempre (paga tudo), agora com o meio", async () => {
    const { repo, markPaid, list } = setup();
    const inv = invoice();
    await repo.save(ORG, inv);
    const dto = await markPaid.execute({ organizationId: ORG, id: inv.id, paidAt: "2026-12-02", channel: "off_bank" });
    expect(dto).toMatchObject({ status: "paid", paymentChannel: "off_bank", manualPaidCents: null });
    expect((await list.execute(ORG))[0]!.paymentState?.kind).toBe("paid_off_bank");
  });

  it("dados antigos: paga à mão antes da data de corte → «Paga (histórico)»; por pagar e vencida → «Em atraso»", async () => {
    const { repo, list } = setup();
    const old = invoice({ invoiceNumber: "FT OLD" }).markPaid(new Date("2026-10-06"), null, "bank_transfer");
    const late = invoice({ invoiceNumber: "FT LATE", dueDate: new Date("2026-01-31") });
    await repo.save(ORG, old);
    await repo.save(ORG, late);
    const byNumber = new Map((await list.execute(ORG)).map((d) => [d.invoiceNumber, d.paymentState?.kind]));
    expect(byNumber.get("FT OLD")).toBe("paid_historical");
    expect(byNumber.get("FT LATE")).toBe("overdue");
  });

  it("valor ou meio inválidos → erro de validação, nada gravado", async () => {
    const { repo, markPaid } = setup();
    const inv = invoice();
    await repo.save(ORG, inv);
    await expect(markPaid.execute({ organizationId: ORG, id: inv.id, amountCents: 0 })).rejects.toBeInstanceOf(InvalidManualPaymentError);
    await expect(markPaid.execute({ organizationId: ORG, id: inv.id, amountCents: 12.5 })).rejects.toBeInstanceOf(InvalidManualPaymentError);
    await expect(markPaid.execute({ organizationId: ORG, id: inv.id, channel: "cash" as never })).rejects.toBeInstanceOf(InvalidManualPaymentError);
    expect((await repo.findById(ORG, inv.id))!.status).toBe("pending");
  });

  it("sem o razão ligado, a lista não traz o estado (compatível com quem não o usa)", async () => {
    const repo = new FakeInvoiceRepository();
    await repo.save(ORG, invoice());
    const [row] = await new ListInvoicesUseCase(repo, new FakeCostCenterCategoryReader()).execute(ORG);
    expect(row!.paymentState).toBeUndefined();
  });
});
