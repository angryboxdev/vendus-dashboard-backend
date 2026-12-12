import { describe, it, expect } from "@jest/globals";
import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { SuggestInvoicePaymentsUseCase } from "../../application/use-cases/suggest-invoice-payments.use-case.js";
import { BankMovement } from "../../domain/entities/bank-movement.js";
import { normalizeBankDescription } from "../../domain/utils/bank-description.js";
import type { InvoiceMatchCandidate } from "../../domain/ports/out/invoice-match-read.port.js";
import { FakeBankMovementEntityLinkRepository } from "../fakes/fake-bank-movement-entity-link-repository.js";
import { FakeBankMovementRepository } from "../fakes/fake-bank-movement-repository.js";
import { FakeInvoiceMatchRead } from "../fakes/fake-invoice-match-read.js";
import { FakeMovementMatchHint } from "../fakes/fake-movement-match-hint.js";

const ORG = mintOrganizationId("org-a");
const TODAY = "2026-12-04";

const invoice = (id: string, o: Partial<InvoiceMatchCandidate> = {}): InvoiceMatchCandidate => ({
  id,
  supplierId: "sup-1",
  supplierName: "Fornecedor Exemplo",
  invoiceNumber: `FT ${id}`,
  totalWithVat: 12_000,
  invoiceDate: "2026-09-01",
  dueDate: "2026-09-30",
  paidAt: null,
  status: "pending",
  currency: "EUR",
  documentType: "invoice",
  ...o,
});
const movement = (hash: string, date: string, amount: number, description: string) =>
  BankMovement.create({ statementImportId: "st-1", bookingDate: new Date(`${date}T00:00:00Z`), valueDate: new Date(`${date}T00:00:00Z`), description, amount, balanceAfter: 0, movementType: "debit", deduplicationHash: hash });

function setup() {
  const invoiceRead = new FakeInvoiceMatchRead();
  const links = new FakeBankMovementEntityLinkRepository();
  const movements = new FakeBankMovementRepository();
  const hint = new FakeMovementMatchHint();
  return { invoiceRead, links, movements, hint, uc: new SuggestInvoicePaymentsUseCase(invoiceRead, links, movements, hint) };
}

describe("SuggestInvoicePaymentsUseCase", () => {
  it("só as faturas com mais de 30 dias de atraso; usa a pista aprendida do fornecedor", async () => {
    const { invoiceRead, movements, hint, uc } = setup();
    invoiceRead.setcandidates(ORG, [
      invoice("late"),
      invoice("recent", { dueDate: "2026-11-20" }),
      invoice("paid", { status: "paid" }),
      invoice("nc", { documentType: "credit_note", totalWithVat: -12_000 }),
    ]);
    const m = movement("h1", "2026-10-02", 12_000, "TRF 998877");
    await movements.saveBulk(ORG, [m, movement("h2", "2026-10-02", 5_000, "OUTRO")]);
    hint.setHint(ORG, normalizeBankDescription("TRF 998877"), "sup-1");

    const r = await uc.execute({ organizationId: ORG, invoiceIds: ["late", "recent", "paid", "nc"], today: TODAY });
    expect(Object.keys(r)).toEqual(["late"]);
    expect(r["late"]).toEqual([expect.objectContaining({ movementId: m.id, date: "2026-10-02", amountCents: 12_000, tier: 1 })]);
  });

  it("sem faturas elegíveis não lê o banco", async () => {
    const { invoiceRead, movements, uc } = setup();
    invoiceRead.setcandidates(ORG, [invoice("recent", { dueDate: "2026-11-20" })]);
    const spy = jest.spyOn(movements, "findDebitsWithoutDocument");
    expect(await uc.execute({ organizationId: ORG, invoiceIds: ["recent"], today: TODAY })).toEqual({});
    expect(await uc.execute({ organizationId: ORG, invoiceIds: [], today: TODAY })).toEqual({});
    expect(spy).not.toHaveBeenCalled();
  });

  it("inclui as «Paga · a confirmar no banco» (D3) e procura junto da data do pagamento; nunca as fora do banco nem o histórico", async () => {
    const { invoiceRead, movements, uc } = setup();
    invoiceRead.setcandidates(ORG, [
      invoice("pend", { status: "paid", invoiceDate: "2026-12-01", dueDate: "2027-01-31", paidAt: "2026-12-02", paymentChannel: "company_account" }),
      invoice("cash", { status: "paid", invoiceDate: "2026-12-01", dueDate: "2027-01-31", paidAt: "2026-12-02", paymentChannel: "off_bank" }),
      invoice("hist", { status: "paid", invoiceDate: "2026-11-01", dueDate: "2026-11-30", paidAt: "2026-11-20", paymentChannel: "company_account" }),
    ]);
    const m = movement("h1", "2026-12-03", 12_000, "TRF 445566");
    await movements.saveBulk(ORG, [m]);

    const r = await uc.execute({ organizationId: ORG, invoiceIds: ["pend", "cash", "hist"], today: TODAY });
    expect(Object.keys(r)).toEqual(["pend"]);
    expect(r["pend"]).toEqual([expect.objectContaining({ movementId: m.id, tier: 2 })]);
  });
});
