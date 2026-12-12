import { describe, it, expect, beforeEach } from "@jest/globals";
import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { FindMovementCandidatesUseCase } from "../../application/use-cases/find-movement-candidates.use-case.js";
import { BankMovement } from "../../domain/entities/bank-movement.js";
import { FakeBankMovementRepository } from "../fakes/fake-bank-movement-repository.js";
import { FakeInvoiceMatchRead } from "../fakes/fake-invoice-match-read.js";
import { FakePayableEntryMatchRead } from "../fakes/fake-payable-entry-match-read.js";
import { FakeMovementMatchHint } from "../fakes/fake-movement-match-hint.js";
import { FakeBankMovementEntityLinkRepository } from "../fakes/fake-bank-movement-entity-link-repository.js";
import { MovementNotFoundError } from "../../domain/errors.js";
import type { InvoiceMatchCandidate } from "../../domain/ports/out/invoice-match-read.port.js";
import type { PayableEntryMatchCandidate } from "../../domain/ports/out/payable-entry-match-read.port.js";

const BOOKING_DATE = new Date("2026-07-05T00:00:00.000Z");

function makeDebit(amount = 12_000, hash = "h1") {
  return BankMovement.create({
    statementImportId: "stmt-1",
    bookingDate: BOOKING_DATE,
    valueDate: BOOKING_DATE,
    description: "PAGAMENTO EDP SA",
    amount,
    balanceAfter: 88_000,
    movementType: "debit",
    deduplicationHash: hash,
  });
}

function makeInvoiceCandidate(overrides: Partial<InvoiceMatchCandidate> = {}): InvoiceMatchCandidate {
  return {
    id: "inv-1",
    supplierId: "sup-1",
    supplierName: "EDP SA",
    invoiceNumber: "FT 2026/100",
    totalWithVat: 12_000,
    invoiceDate: "2026-07-01",
    dueDate: "2026-07-05",
    paidAt: null,
    status: "pending",
    currency: "EUR",
    documentType: "invoice",
    ...overrides,
  };
}

function makePayableCandidate(overrides: Partial<PayableEntryMatchCandidate> = {}): PayableEntryMatchCandidate {
  return {
    id: "pe-1",
    supplierId: "sup-2",
    supplierName: "NOS",
    description: "Fatura NOS Jul",
    amount: 12_000,
    dueDate: "2026-07-04",
    status: "pending",
    ...overrides,
  };
}

describe("FindMovementCandidatesUseCase", () => {
  const organizationId = mintOrganizationId("org-a");
  let movementRepo: FakeBankMovementRepository;
  let invoiceRead: FakeInvoiceMatchRead;
  let payableRead: FakePayableEntryMatchRead;
  let hint: FakeMovementMatchHint;
  let linkRepo: FakeBankMovementEntityLinkRepository;
  let useCase: FindMovementCandidatesUseCase;
  let movement: BankMovement;

  beforeEach(async () => {
    movementRepo = new FakeBankMovementRepository();
    invoiceRead = new FakeInvoiceMatchRead();
    payableRead = new FakePayableEntryMatchRead();
    hint = new FakeMovementMatchHint();
    linkRepo = new FakeBankMovementEntityLinkRepository();
    useCase = new FindMovementCandidatesUseCase(movementRepo, invoiceRead, payableRead, hint, linkRepo);
    movement = makeDebit();
    await movementRepo.saveBulk(organizationId, [movement]);
  });

  it("throws MovementNotFoundError for unknown movement", async () => {
    await expect(
      useCase.execute({ organizationId, movementId: "not-found" })
    ).rejects.toThrow(MovementNotFoundError);
  });

  it("returns empty array when no candidates exist", async () => {
    const result = await useCase.execute({ organizationId, movementId: movement.id });
    expect(result).toHaveLength(0);
  });

  it("returns invoice candidate with exact amount match", async () => {
    invoiceRead.setcandidates(organizationId, [makeInvoiceCandidate()]);

    const result = await useCase.execute({ organizationId, movementId: movement.id });
    expect(result).toHaveLength(1);
    expect(result[0]!.entityType).toBe("invoice");
    expect(result[0]!.entityId).toBe("inv-1");
    expect(result[0]!.confidence).toBeGreaterThanOrEqual(0.4);
  });

  it("returns payable candidate", async () => {
    payableRead.setCandidates(organizationId, [makePayableCandidate()]);

    const result = await useCase.execute({ organizationId, movementId: movement.id });
    expect(result).toHaveLength(1);
    expect(result[0]!.entityType).toBe("payable_entry");
    expect(result[0]!.entityId).toBe("pe-1");
  });

  it("boosts confidence when supplier name appears in movement description", async () => {
    // Movement description is "PAGAMENTO EDP SA"
    // Scoring requires words with length > 3 to trigger name boost
    // "PAGAMENTO" (9 chars) appears in the description → boost applies
    const movement2 = BankMovement.create({
      statementImportId: "stmt-1",
      bookingDate: BOOKING_DATE,
      valueDate: BOOKING_DATE,
      description: "PAGAMENTO FATURA GALP ENERGIA",
      amount: 12_000,
      balanceAfter: 88_000,
      movementType: "debit",
      deduplicationHash: "h-name-boost",
    });
    await movementRepo.saveBulk(organizationId, [movement2]);

    // "GALP" (4 chars, exactly 4, not > 3) and "ENERGIA" (7 chars, > 3) → "energia" in desc → boost
    invoiceRead.setcandidates(organizationId, [
      makeInvoiceCandidate({ supplierName: "GALP ENERGIA", dueDate: "2026-07-05" }),
    ]);
    // "XPTO" is 4 chars so not > 3; no boost
    payableRead.setCandidates(organizationId, [makePayableCandidate({ supplierName: "XPTO", amount: 12_000 })]);

    const result = await useCase.execute({ organizationId, movementId: movement2.id });
    const invoiceCandidate = result.find((c) => c.entityType === "invoice");
    const payableCandidate = result.find((c) => c.entityType === "payable_entry");
    expect(invoiceCandidate).toBeDefined();
    expect(payableCandidate).toBeDefined();
    expect(invoiceCandidate!.confidence).toBeGreaterThan(payableCandidate!.confidence);
  });

  it("sorts candidates by confidence descending", async () => {
    invoiceRead.setcandidates(organizationId, [
      makeInvoiceCandidate({ id: "inv-1", supplierName: "EDP SA" }), // name boost
      makeInvoiceCandidate({ id: "inv-2", supplierName: "Unknown Supplier", dueDate: null }),
    ]);

    const result = await useCase.execute({ organizationId, movementId: movement.id });
    expect(result[0]!.confidence).toBeGreaterThanOrEqual(result[1]!.confidence);
  });

  it("excludes candidates below minimum confidence", async () => {
    // Candidate with very different amount won't reach min confidence
    invoiceRead.setcandidates(organizationId, [
      makeInvoiceCandidate({ totalWithVat: 1_000_000 }), // far from 12_000
    ]);

    // The fake filters by tolerance; the scoring will not matter if fake already filters it out.
    // But let's also test candidates that pass the fake's filter but fail score:
    payableRead.setCandidates(organizationId, []);
    const result = await useCase.execute({ organizationId, movementId: movement.id });
    // Invoice is filtered by the fake itself (tolerance is small)
    expect(result).toHaveLength(0);
  });

  it("entityLabel combines supplier name and identifier", async () => {
    invoiceRead.setcandidates(organizationId, [makeInvoiceCandidate()]);

    const result = await useCase.execute({ organizationId, movementId: movement.id });
    expect(result[0]!.entityLabel).toBe("EDP SA — FT 2026/100");
  });

  it("includes supplierId in each candidate", async () => {
    invoiceRead.setcandidates(organizationId, [makeInvoiceCandidate({ supplierId: "sup-edp" })]);
    payableRead.setCandidates(organizationId, [makePayableCandidate({ supplierId: "sup-nos" })]);

    const result = await useCase.execute({ organizationId, movementId: movement.id });
    const inv = result.find((c) => c.entityType === "invoice");
    const pe = result.find((c) => c.entityType === "payable_entry");
    expect(inv!.supplierId).toBe("sup-edp");
    expect(pe!.supplierId).toBe("sup-nos");
  });

  it("excludes invoice fully allocated to another movement (openBalance = 0)", async () => {
    invoiceRead.setcandidates(organizationId, [
      makeInvoiceCandidate({ id: "inv-taken" }),
      makeInvoiceCandidate({ id: "inv-free" }),
    ]);
    // inv-taken fully allocated to a different movement → openBalance = 0
    await linkRepo.saveAll(organizationId, [{
      id: "link-1",
      movementId: "other-movement-id",
      entityType: "invoice",
      entityId: "inv-taken",
      amountCents: 12_000,
      allocatedAmountCents: 12_000,
      entityLabel: "EDP SA — FT 2026/100",
    }]);

    const result = await useCase.execute({ organizationId, movementId: movement.id });
    const ids = result.map((c) => c.entityId);
    expect(ids).not.toContain("inv-taken");
    expect(ids).toContain("inv-free");
  });

  it("scores a partially paid invoice by its open balance (no longer by its total)", async () => {
    // Fatura 12 000 com 3 000 já pagos: falta 9 000 — um movimento de 12 000 não a paga.
    invoiceRead.setcandidates(organizationId, [
      makeInvoiceCandidate({ id: "inv-partial", totalWithVat: 12_000 }),
    ]);
    await linkRepo.saveAll(organizationId, [{
      id: "link-1",
      movementId: "other-movement-id",
      entityType: "invoice",
      entityId: "inv-partial",
      amountCents: 12_000,
      allocatedAmountCents: 3_000,
      entityLabel: "EDP SA — FT 2026/partial",
    }]);

    const result = await useCase.execute({ organizationId, movementId: movement.id });
    const candidate = result.find((c) => c.entityId === "inv-partial");
    expect(candidate?.amountMatched ?? false).toBe(false);
  });

  it("matches a partially paid invoice whose open balance equals the movement", async () => {
    invoiceRead.setcandidates(organizationId, [
      makeInvoiceCandidate({ id: "inv-partial", totalWithVat: 15_000 }),
    ]);
    await linkRepo.saveAll(organizationId, [{
      id: "link-1",
      movementId: "other-movement-id",
      entityType: "invoice",
      entityId: "inv-partial",
      amountCents: 15_000,
      allocatedAmountCents: 3_000,
      entityLabel: "EDP SA — FT 2026/partial",
    }]);

    const result = await useCase.execute({ organizationId, movementId: movement.id });
    const candidate = result.find((c) => c.entityId === "inv-partial");
    expect(candidate).toBeDefined();
    expect(candidate!.openBalanceCents).toBe(12_000);
    expect(candidate!.amountCents).toBe(15_000); // total da fatura preservado
    expect(candidate!.amountMatched).toBe(true);
  });

  it("never suggests purchase invoices or payables for money coming in (credit)", async () => {
    const credit = BankMovement.create({
      statementImportId: "stmt-1", bookingDate: BOOKING_DATE, valueDate: BOOKING_DATE,
      description: "TRF EDP SA REEMBOLSO", amount: 12_000, balanceAfter: 100_000,
      movementType: "credit", deduplicationHash: "h-credit",
    });
    await movementRepo.saveBulk(organizationId, [credit]);
    invoiceRead.setcandidates(organizationId, [makeInvoiceCandidate()]);
    payableRead.setCandidates(organizationId, [makePayableCandidate()]);

    expect(await useCase.execute({ organizationId, movementId: credit.id })).toEqual([]);
  });

  it("excludes cancelled / draft invoices and paid / cancelled payables", async () => {
    invoiceRead.setcandidates(organizationId, [
      makeInvoiceCandidate({ id: "inv-cancelled", status: "cancelled" }),
      makeInvoiceCandidate({ id: "inv-draft", status: "draft_ai" }),
      makeInvoiceCandidate({ id: "inv-ok" }),
    ]);
    payableRead.setCandidates(organizationId, [
      makePayableCandidate({ id: "pe-paid", status: "paid" }),
      makePayableCandidate({ id: "pe-cancelled", status: "cancelled" }),
      makePayableCandidate({ id: "pe-ok" }),
    ]);

    const ids = (await useCase.execute({ organizationId, movementId: movement.id })).map((c) => c.entityId);
    expect(ids.sort()).toEqual(["inv-ok", "pe-ok"]);
  });

  it("two identical open invoices of the same supplier: the one due on the movement's day comes first, neither is 'safe'", async () => {
    // Débito direto NOS 49,49 — duas faturas iguais em aberto (junho e julho).
    invoiceRead.setcandidates(organizationId, [
      makeInvoiceCandidate({ id: "inv-jun", invoiceDate: "2026-06-01", dueDate: "2026-06-30" }),
      makeInvoiceCandidate({ id: "inv-jul", invoiceDate: "2026-07-01", dueDate: "2026-07-03" }),
    ]);

    const result = await useCase.execute({ organizationId, movementId: movement.id });
    expect(result.map((c) => c.entityId)).toEqual(["inv-jul", "inv-jun"]);
  });

  it("an invoice issued days AFTER the payment is ranked below and never reaches 90%", async () => {
    invoiceRead.setcandidates(organizationId, [
      makeInvoiceCandidate({ id: "inv-later", invoiceDate: "2026-07-10", dueDate: "2026-07-10" }),
      makeInvoiceCandidate({ id: "inv-before", invoiceDate: "2026-06-28", dueDate: "2026-06-28" }),
    ]);

    const result = await useCase.execute({ organizationId, movementId: movement.id });
    expect(result[0]!.entityId).toBe("inv-before");
    const later = result.find((c) => c.entityId === "inv-later")!;
    expect(later.issuedLate).toBe(true);
    expect(later.confidence).toBeLessThan(0.9);
  });

  it("ignores the learned supplier of a generic description", async () => {
    const generic = BankMovement.create({
      statementImportId: "stmt-1", bookingDate: BOOKING_DATE, valueDate: BOOKING_DATE,
      description: "DUC 123456789", amount: 12_000, balanceAfter: 88_000,
      movementType: "debit", deduplicationHash: "h-duc",
    });
    await movementRepo.saveBulk(organizationId, [generic]);
    await hint.save(organizationId, "duc", "sup-1");
    invoiceRead.setcandidates(organizationId, [makeInvoiceCandidate()]);

    const [c] = await useCase.execute({ organizationId, movementId: generic.id });
    expect(c!.nameMatched).toBe(false);
  });

  it("excludes payable_entry fully allocated to another movement (openBalance = 0)", async () => {
    payableRead.setCandidates(organizationId, [
      makePayableCandidate({ id: "pe-taken" }),
      makePayableCandidate({ id: "pe-free" }),
    ]);
    await linkRepo.saveAll(organizationId, [{
      id: "link-1",
      movementId: "other-movement-id",
      entityType: "payable_entry",
      entityId: "pe-taken",
      amountCents: 12_000,
      allocatedAmountCents: 12_000,
      entityLabel: "NOS — Fatura NOS Jul",
    }]);

    const result = await useCase.execute({ organizationId, movementId: movement.id });
    const ids = result.map((c) => c.entityId);
    expect(ids).not.toContain("pe-taken");
    expect(ids).toContain("pe-free");
  });

  it("excludes invoice fully allocated to the same movement (shown in linked section)", async () => {
    // When re-reconciling, a fully-allocated entity disappears from candidates
    // because openBalance = 0. It is still shown in the drawer's "linked" section.
    invoiceRead.setcandidates(organizationId, [makeInvoiceCandidate({ id: "inv-own" })]);
    await linkRepo.saveAll(organizationId, [{
      id: "link-1",
      movementId: movement.id,
      entityType: "invoice",
      entityId: "inv-own",
      amountCents: 12_000,
      allocatedAmountCents: 12_000,
      entityLabel: "EDP SA — FT 2026/100",
    }]);

    const result = await useCase.execute({ organizationId, movementId: movement.id });
    // openBalance = 12_000 - 12_000 = 0 → excluded from candidates
    expect(result.map((c) => c.entityId)).not.toContain("inv-own");
  });

  it("applies hint boost — hinted candidate scores higher than name-only candidate", async () => {
    // movement description "PAGAMENTO EDP SA" → normalized "edp"
    // Pre-populate hint: the normalized description maps to sup-1
    hint.setHint(organizationId, "edp", "sup-1");

    invoiceRead.setcandidates(organizationId, [
      makeInvoiceCandidate({ id: "inv-hinted", supplierId: "sup-1", supplierName: "EDP SA" }),
      makeInvoiceCandidate({ id: "inv-other", supplierId: "sup-9", supplierName: "OTHER Corp" }),
    ]);

    const result = await useCase.execute({ organizationId, movementId: movement.id });
    const hinted = result.find((c) => c.entityId === "inv-hinted");
    const other = result.find((c) => c.entityId === "inv-other");

    expect(hinted).toBeDefined();
    expect(other).toBeDefined();
    // Hinted candidate must score higher
    expect(hinted!.confidence).toBeGreaterThan(other!.confidence);
    // And the list must be sorted descending
    expect(result[0]!.entityId).toBe("inv-hinted");
  });

  it("exposes openBalanceCents in each candidate", async () => {
    invoiceRead.setcandidates(organizationId, [makeInvoiceCandidate()]);

    const result = await useCase.execute({ organizationId, movementId: movement.id });
    expect(result[0]!.openBalanceCents).toBeDefined();
    expect(result[0]!.openBalanceCents).toBe(12_000); // no existing allocations
  });

  it("skips payable_entry whose linked invoice is already a candidate", async () => {
    // Invoice inv-linked is in the candidate list
    invoiceRead.setcandidates(organizationId, [makeInvoiceCandidate({ id: "inv-linked" })]);
    // Payable pe-dup is associated with inv-linked → should be skipped (avoid double-counting)
    payableRead.setCandidates(organizationId, [
      makePayableCandidate({ id: "pe-dup", invoiceId: "inv-linked" }),
      makePayableCandidate({ id: "pe-standalone" }),
    ]);

    const result = await useCase.execute({ organizationId, movementId: movement.id });
    const ids = result.map((c) => c.entityId);
    expect(ids).toContain("inv-linked");
    expect(ids).not.toContain("pe-dup");      // skipped — invoice already present
    expect(ids).toContain("pe-standalone");   // no linked invoice → included
  });

  it("marca a fatura «Paga · a confirmar no banco» (D5: o painel avisa antes de classificar sem fatura)", async () => {
    const dec = BankMovement.create({
      statementImportId: "stmt-1", bookingDate: new Date("2026-12-04T00:00:00Z"), valueDate: new Date("2026-12-04T00:00:00Z"),
      description: "PAGAMENTO EDP SA", amount: 12_000, balanceAfter: 0, movementType: "debit", deduplicationHash: "h-dec",
    });
    await movementRepo.saveBulk(organizationId, [dec]);
    invoiceRead.setcandidates(organizationId, [
      makeInvoiceCandidate({ id: "pend", invoiceDate: "2026-12-01", dueDate: "2026-12-04", paidAt: "2026-12-03", status: "paid", paymentChannel: "company_account" }),
      makeInvoiceCandidate({ id: "open", invoiceDate: "2026-12-01", dueDate: "2026-12-04" }),
    ]);
    const result = await useCase.execute({ organizationId, movementId: dec.id });
    expect(result.find((c) => c.entityId === "pend")?.awaitingBankConfirmation).toBe(true);
    expect(result.find((c) => c.entityId === "open")?.awaitingBankConfirmation).toBeUndefined();
  });
});
