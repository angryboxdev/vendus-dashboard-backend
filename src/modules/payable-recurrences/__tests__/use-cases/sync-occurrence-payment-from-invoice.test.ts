import { describe, it, expect } from "@jest/globals";
import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { SyncOccurrencePaymentFromInvoiceUseCase } from "../../application/use-cases/sync-occurrence-payment-from-invoice.use-case.js";
import { RecurrenceOccurrence } from "../../domain/entities/recurrence-occurrence.js";
import { FakeOccurrenceRepository } from "../fakes/fake-occurrence-repository.js";

const ORG = mintOrganizationId("org-a");
const PAID_AT = new Date("2026-12-05T00:00:00.000Z");

const occ = (period: string) =>
  RecurrenceOccurrence.create({ recurrenceId: "rec-1", period, estimatedAmountCents: 10_000, dueDate: new Date("2026-12-10T00:00:00.000Z"), requireInvoice: true });

async function setup() {
  const repo = new FakeOccurrenceRepository();
  const linked = occ("2026-12").linkInvoice("inv-1", 10_000);
  const other = occ("2026-11").linkInvoice("inv-2", 10_000);
  await repo.save(ORG, linked);
  await repo.save(ORG, other);
  return { repo, linked, other, uc: new SyncOccurrencePaymentFromInvoiceUseCase(repo) };
}

describe("SyncOccurrencePaymentFromInvoiceUseCase (F6 — a fatura manda, pela entidade)", () => {
  it("fatura paga → só a ocorrência dessa fatura fica paga, com a data", async () => {
    const { repo, linked, other, uc } = await setup();
    await uc.markPaidByInvoice(ORG, "inv-1", PAID_AT);
    const after = await repo.findById(ORG, linked.id);
    expect(after?.status).toBe("paid");
    expect(after?.paidAt?.toISOString()).toBe(PAID_AT.toISOString());
    expect((await repo.findById(ORG, other.id))?.status).toBe("invoice_linked");
  });

  it("idempotente e reabre: a paga volta a «fatura ligada» sem os dados do pagamento", async () => {
    const { repo, linked, uc } = await setup();
    await uc.markPaidByInvoice(ORG, "inv-1", PAID_AT);
    await uc.markPaidByInvoice(ORG, "inv-1", new Date("2026-12-20T00:00:00.000Z"));
    expect((await repo.findById(ORG, linked.id))?.paidAt?.toISOString()).toBe(PAID_AT.toISOString());
    await uc.reopenByInvoice(ORG, "inv-1");
    const reopened = await repo.findById(ORG, linked.id);
    expect(reopened?.status).toBe("invoice_linked");
    expect(reopened?.paidAt).toBeNull();
    expect(reopened?.invoiceId).toBe("inv-1");
  });

  it("anulada não muda; sem ocorrência ligada não faz nada", async () => {
    const { repo, uc } = await setup();
    const cancelled = occ("2026-10").linkInvoice("inv-3", 10_000).cancel();
    await repo.save(ORG, cancelled);
    await uc.markPaidByInvoice(ORG, "inv-3", PAID_AT);
    await uc.markPaidByInvoice(ORG, "inv-x", PAID_AT);
    expect((await repo.findById(ORG, cancelled.id))?.status).toBe("cancelled");
  });
});
