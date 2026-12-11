import { SetInvoiceStatusUseCase } from "../../application/use-cases/set-invoice-status.use-case.js";
import { FakeInvoiceRepository } from "../fakes/fake-invoice-repository.js";
import { FakePayableEntryWrite } from "../fakes/fake-payable-entry-write.js";
import { Invoice } from "../../domain/entities/invoice.js";
import { InvoiceNotFoundError, InvoicePaidByBankError, PaidStatusRequiresPaymentError } from "../../domain/errors.js";
import { FakeOccurrenceSync } from "../fakes/fake-occurrence-sync.js";
import { mintOrganizationId } from "../../../../kernel/organization-id.js";

const ORG_ID = mintOrganizationId("org-test");

const makeInvoice = () =>
  Invoice.create({
    supplierName: "EDP",
    invoiceNumber: "EDP-001",
    invoiceDate: new Date("2026-06-01"),
    subtotalWithoutVat: 85000,
    totalVat: 5100,
    totalWithVat: 90100,
  });

describe("SetInvoiceStatusUseCase", () => {
  let repo: FakeInvoiceRepository;
  let payableWrite: FakePayableEntryWrite;
  let occurrenceSync: FakeOccurrenceSync;
  let useCase: SetInvoiceStatusUseCase;

  beforeEach(() => {
    repo = new FakeInvoiceRepository();
    payableWrite = new FakePayableEntryWrite();
    occurrenceSync = new FakeOccurrenceSync();
    useCase = new SetInvoiceStatusUseCase(repo, payableWrite, occurrenceSync);
  });

  it("muda estado para overdue", async () => {
    const inv = makeInvoice();
    await repo.save(ORG_ID, inv);

    const dto = await useCase.execute({ organizationId: ORG_ID, id: inv.id, status: "overdue" });
    expect(dto.status).toBe("overdue");
  });

  it("muda estado para review", async () => {
    const inv = makeInvoice();
    await repo.save(ORG_ID, inv);

    const dto = await useCase.execute({ organizationId: ORG_ID, id: inv.id, status: "review" });
    expect(dto.status).toBe("review");
  });

  it("muda estado para cancelled", async () => {
    const inv = makeInvoice();
    await repo.save(ORG_ID, inv);

    const dto = await useCase.execute({ organizationId: ORG_ID, id: inv.id, status: "cancelled" });
    expect(dto.status).toBe("cancelled");
  });

  it("persiste o novo estado no repositório", async () => {
    const inv = makeInvoice();
    await repo.save(ORG_ID, inv);

    await useCase.execute({ organizationId: ORG_ID, id: inv.id, status: "overdue" });

    const saved = await repo.findById(ORG_ID, inv.id);
    expect(saved!.status).toBe("overdue");
  });

  it("lança InvoiceNotFoundError para id inexistente", async () => {
    await expect(
      useCase.execute({ organizationId: ORG_ID, id: "nao-existe", status: "overdue" }),
    ).rejects.toThrow(InvoiceNotFoundError);
  });

  it("cancels the linked payable entry when status is set to cancelled", async () => {
    const inv = makeInvoice();
    await repo.save(ORG_ID, inv);

    await useCase.execute({ organizationId: ORG_ID, id: inv.id, status: "cancelled" });
    expect(payableWrite.cancelled).toContain(inv.id);
  });

  it("«paga» pelo seletor é recusada: só «Registar pagamento», com o meio (ADR-0047)", async () => {
    const inv = makeInvoice();
    await repo.save(ORG_ID, inv);

    await expect(useCase.execute({ organizationId: ORG_ID, id: inv.id, status: "paid" })).rejects.toThrow(PaidStatusRequiresPaymentError);
    expect((await repo.findById(ORG_ID, inv.id))!.status).toBe("pending");
    expect(payableWrite.markedPaid).toHaveLength(0);
  });

  it("desfazer um pagamento à mão limpa o pagamento e reabre a conta a pagar e a ocorrência", async () => {
    const inv = makeInvoice().markPaid(new Date("2026-06-10"), "acc-1", "transfer", "pago", "company_account");
    await repo.save(ORG_ID, inv);

    const dto = await useCase.execute({ organizationId: ORG_ID, id: inv.id, status: "pending" });

    expect(dto.status).toBe("pending");
    const saved = (await repo.findById(ORG_ID, inv.id))!;
    expect(saved.paidAt).toBeNull();
    expect(saved.paymentChannel).toBeNull();
    expect(saved.paymentBankAccountId).toBeNull();
    expect(saved.reconciliationStatus).toBe("none");
    expect(payableWrite.reopened).toEqual([inv.id]);
    expect(occurrenceSync.reopened).toEqual([inv.id]);
  });

  it("pagamento com movimentos do banco: não se desfaz aqui (anula-se na conciliação)", async () => {
    const inv = makeInvoice().markPaidByBank(new Date("2026-06-10"), "acc-1");
    await repo.save(ORG_ID, inv);

    await expect(useCase.execute({ organizationId: ORG_ID, id: inv.id, status: "pending" })).rejects.toThrow(InvoicePaidByBankError);
    expect((await repo.findById(ORG_ID, inv.id))!.status).toBe("paid");
    expect(occurrenceSync.reopened).toEqual([]);
  });

  it("does not touch payable entry for non-synced statuses (overdue, review)", async () => {
    const inv = makeInvoice();
    await repo.save(ORG_ID, inv);

    await useCase.execute({ organizationId: ORG_ID, id: inv.id, status: "overdue" });
    await useCase.execute({ organizationId: ORG_ID, id: inv.id, status: "review" });

    expect(payableWrite.cancelled).toHaveLength(0);
    expect(payableWrite.markedPaid).toHaveLength(0);
  });
});
