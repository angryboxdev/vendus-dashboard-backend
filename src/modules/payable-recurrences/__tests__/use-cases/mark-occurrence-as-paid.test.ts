import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { CreateRecurrenceUseCase } from "../../application/use-cases/create-recurrence.use-case.js";
import { GenerateOccurrenceUseCase } from "../../application/use-cases/generate-occurrence.use-case.js";
import { LinkInvoiceToOccurrenceUseCase } from "../../application/use-cases/link-invoice-to-occurrence.use-case.js";
import { MarkOccurrenceAsPaidUseCase } from "../../application/use-cases/mark-occurrence-as-paid.use-case.js";
import { FakeRecurrenceRepository } from "../fakes/fake-recurrence-repository.js";
import { FakeEmployeeDirectoryRead } from "../fakes/fake-employee-directory-read.js";
import { FakeOccurrenceRepository } from "../fakes/fake-occurrence-repository.js";
import { FakeInvoiceRead } from "../fakes/fake-invoice-read.js";
import {
  OccurrenceNotFoundError,
  OccurrenceInvalidTransitionError,
} from "../../domain/errors.js";

const organizationId = mintOrganizationId("org-a");

function make() {
  const recurrenceRepo = new FakeRecurrenceRepository();
  const occurrenceRepo = new FakeOccurrenceRepository();
  const invoiceRead = new FakeInvoiceRead();
  return {
    recurrenceRepo,
    occurrenceRepo,
    invoiceRead,
    create: new CreateRecurrenceUseCase(recurrenceRepo, new FakeEmployeeDirectoryRead()),
    generate: new GenerateOccurrenceUseCase(recurrenceRepo, occurrenceRepo),
    link: new LinkInvoiceToOccurrenceUseCase(occurrenceRepo, invoiceRead),
    markPaid: new MarkOccurrenceAsPaidUseCase(occurrenceRepo),
  };
}

const FIXED_CMD = {
  organizationId,
  name: "Internet NOS",
  supplierName: "NOS",
  type: "fixed_contract" as const,
  estimatedAmountCents: 4500,
  dayOfMonth: 15,
  startDate: "2026-01-01",
  paymentMethod: "direct_debit" as const,
};

const VARIABLE_CMD = {
  organizationId,
  name: "Energia - Gold Energy",
  supplierName: "Gold Energy",
  type: "variable_invoice" as const,
  estimatedAmountCents: 26175,
  dayOfMonth: 20,
  startDate: "2026-01-01",
  paymentMethod: "transfer" as const,
  requireInvoice: true,
};

describe("MarkOccurrenceAsPaidUseCase", () => {
  it("marca ocorrência forecast como paid diretamente (sem fatura obrigatória)", async () => {
    const { create, generate, markPaid } = make();

    const rec = await create.execute(FIXED_CMD);
    const occ = await generate.execute({ organizationId, recurrenceId: rec.id, year: 2026, month: 9 });
    expect(occ.status).toBe("forecast");

    const result = await markPaid.execute({
      organizationId,
      occurrenceId: occ.id,
      paidAt: "2026-09-15",
      paymentMethod: "transfer",
    });

    expect(result.status).toBe("paid");
    expect(result.paidAt).not.toBeNull();
    expect(result.paymentMethod).toBe("transfer");
  });

  it("marca ocorrência invoice_linked como paid quando requireInvoice=true", async () => {
    const { create, generate, link, markPaid, invoiceRead } = make();

    const rec = await create.execute(VARIABLE_CMD);
    const occ = await generate.execute({ organizationId, recurrenceId: rec.id, year: 2026, month: 9 });
    expect(occ.status).toBe("awaiting_invoice");

    invoiceRead.seed(organizationId, {
      id: "inv-1",
      supplierId: null,
      supplierName: "Gold Energy",
      totalWithVatCents: 31050,
      dueDate: "2026-09-25",
      status: "pending",
      paidAt: null,
    });
    await link.execute({ organizationId, occurrenceId: occ.id, invoiceId: "inv-1" });

    const result = await markPaid.execute({ organizationId, occurrenceId: occ.id });

    expect(result.status).toBe("paid");
    expect(result.invoiceId).toBe("inv-1");
  });

  it("com fatura por pagar: paga a fatura pela porta das faturas e a ocorrência acompanha (a fatura manda)", async () => {
    const { create, generate, link, occurrenceRepo, invoiceRead } = make();
    const rec = await create.execute(VARIABLE_CMD);
    const occ = await generate.execute({ organizationId, recurrenceId: rec.id, year: 2026, month: 9 });
    invoiceRead.seed(organizationId, { id: "inv-1", supplierId: null, supplierName: "Gold Energy", totalWithVatCents: 31050, dueDate: "2026-09-25", status: "pending", paidAt: null });
    await link.execute({ organizationId, occurrenceId: occ.id, invoiceId: "inv-1" });

    const calls: { invoiceId: string; paidAt: string; channel: string }[] = [];
    const invoicePayment = {
      async payInvoice(org: typeof organizationId, input: { invoiceId: string; paidAt: string; channel: "company_account" | "off_bank" }) {
        calls.push({ invoiceId: input.invoiceId, paidAt: input.paidAt, channel: input.channel });
        // Simula o módulo das faturas: a sincronização põe a ocorrência ligada como paga.
        const linked = (await occurrenceRepo.findById(org, occ.id))!;
        await occurrenceRepo.update(org, linked.markPaid(new Date(`${input.paidAt}T00:00:00Z`), null, null, null));
      },
    };
    const markPaid = new MarkOccurrenceAsPaidUseCase(occurrenceRepo, invoiceRead, invoicePayment);

    const result = await markPaid.execute({ organizationId, occurrenceId: occ.id, paidAt: "2026-09-20", paymentMethod: "cash" });

    expect(calls).toEqual([{ invoiceId: "inv-1", paidAt: "2026-09-20", channel: "off_bank" }]);
    expect(result.status).toBe("paid");
  });

  it("com fatura já paga: só a ocorrência fica paga (não volta a pagar a fatura)", async () => {
    const { create, generate, link, occurrenceRepo, invoiceRead } = make();
    const rec = await create.execute(VARIABLE_CMD);
    const occ = await generate.execute({ organizationId, recurrenceId: rec.id, year: 2026, month: 9 });
    invoiceRead.seed(organizationId, { id: "inv-1", supplierId: null, supplierName: "Gold Energy", totalWithVatCents: 31050, dueDate: "2026-09-25", status: "pending", paidAt: null });
    await link.execute({ organizationId, occurrenceId: occ.id, invoiceId: "inv-1" });
    invoiceRead.seed(organizationId, { id: "inv-1", supplierId: null, supplierName: "Gold Energy", totalWithVatCents: 31050, dueDate: "2026-09-25", status: "paid", paidAt: "2026-09-18" });

    let called = 0;
    const markPaid = new MarkOccurrenceAsPaidUseCase(occurrenceRepo, invoiceRead, { async payInvoice() { called++; } });
    const result = await markPaid.execute({ organizationId, occurrenceId: occ.id });

    expect(called).toBe(0);
    expect(result.status).toBe("paid");
  });

  it("a fatura chega depois do pagamento: a ocorrência continua paga e a fatura fica paga na mesma data", async () => {
    const { create, generate, markPaid, occurrenceRepo, invoiceRead } = make();
    const rec = await create.execute(VARIABLE_CMD);
    const occ = await generate.execute({ organizationId, recurrenceId: rec.id, year: 2026, month: 9 });
    await markPaid.execute({ organizationId, occurrenceId: occ.id, paidAt: "2026-09-20", paymentMethod: "direct_debit" });

    invoiceRead.seed(organizationId, { id: "inv-9", supplierId: null, supplierName: "Gold Energy", totalWithVatCents: 31050, dueDate: "2026-09-25", status: "pending", paidAt: null });
    const paidInvoices: { invoiceId: string; paidAt: string; channel: string }[] = [];
    const link = new LinkInvoiceToOccurrenceUseCase(occurrenceRepo, invoiceRead, {
      async payInvoice(_org, input) { paidInvoices.push({ invoiceId: input.invoiceId, paidAt: input.paidAt, channel: input.channel }); },
    });
    const result = await link.execute({ organizationId, occurrenceId: occ.id, invoiceId: "inv-9" });

    expect(result.status).toBe("paid");
    expect(result.missingInvoice).toBe(false);
    expect(paidInvoices).toEqual([{ invoiceId: "inv-9", paidAt: "2026-09-20", channel: "company_account" }]);
  });

  it("exige fatura e ainda não a tem: fica paga com «falta a fatura»", async () => {
    const { create, generate, markPaid } = make();

    const rec = await create.execute(VARIABLE_CMD);
    const occ = await generate.execute({ organizationId, recurrenceId: rec.id, year: 2026, month: 9 });
    expect(occ.status).toBe("awaiting_invoice");

    const result = await markPaid.execute({ organizationId, occurrenceId: occ.id });
    expect(result.status).toBe("paid");
    expect(result.missingInvoice).toBe(true);
  });

  it("lança OccurrenceInvalidTransitionError se já está paid", async () => {
    const { create, generate, markPaid } = make();

    const rec = await create.execute(FIXED_CMD);
    const occ = await generate.execute({ organizationId, recurrenceId: rec.id, year: 2026, month: 9 });
    await markPaid.execute({ organizationId, occurrenceId: occ.id });

    await expect(markPaid.execute({ organizationId, occurrenceId: occ.id })).rejects.toThrow(
      OccurrenceInvalidTransitionError,
    );
  });

  it("lança OccurrenceNotFoundError para id inexistente", async () => {
    const { markPaid } = make();
    await expect(markPaid.execute({ organizationId, occurrenceId: "nao-existe" })).rejects.toThrow(
      OccurrenceNotFoundError,
    );
  });

  it("lança OccurrenceNotFoundError se a ocorrência pertence a outra organização", async () => {
    const { create, generate, markPaid } = make();
    const rec = await create.execute(FIXED_CMD);
    const occ = await generate.execute({ organizationId, recurrenceId: rec.id, year: 2026, month: 9 });
    const otherOrganizationId = mintOrganizationId("org-b");

    await expect(
      markPaid.execute({ organizationId: otherOrganizationId, occurrenceId: occ.id }),
    ).rejects.toThrow(OccurrenceNotFoundError);
  });

  it("usa data atual se paidAt não for fornecido", async () => {
    const { create, generate, markPaid } = make();

    const rec = await create.execute(FIXED_CMD);
    const occ = await generate.execute({ organizationId, recurrenceId: rec.id, year: 2026, month: 9 });
    const before = new Date();
    const result = await markPaid.execute({ organizationId, occurrenceId: occ.id });
    const after = new Date();

    const paidDate = new Date(result.paidAt!);
    expect(paidDate.getTime()).toBeGreaterThanOrEqual(before.getTime());
    expect(paidDate.getTime()).toBeLessThanOrEqual(after.getTime());
  });
});
