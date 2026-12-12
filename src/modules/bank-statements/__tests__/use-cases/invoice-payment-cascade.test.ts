import { describe, it, expect, beforeEach } from "@jest/globals";
import { mintOrganizationId, type OrganizationId } from "../../../../kernel/organization-id.js";
import { BankMovement } from "../../domain/entities/bank-movement.js";
import {
  GroupedSettlementPaymentCascadeWrite,
  InvoicePaymentCascadeWrite,
} from "../../adapters/out/invoice-payment-cascade.decorators.js";
import type { InvoicePaymentPort } from "../../domain/ports/out/invoice-payment.port.js";
import type { InvoiceMatchCandidate } from "../../domain/ports/out/invoice-match-read.port.js";
import type { GroupedSettlementLinkInput, GroupedSettlementWritePort } from "../../domain/ports/out/grouped-settlement-write.port.js";
import { FakeInvoiceMatchRead } from "../fakes/fake-invoice-match-read.js";
import { FakeInvoiceReconciliationWrite } from "../fakes/fake-invoice-reconciliation-write.js";
import { FakeBankMovementRepository } from "../fakes/fake-bank-movement-repository.js";
import { FakeBankMovementEntityLinkRepository } from "../fakes/fake-bank-movement-entity-link-repository.js";

// Dados fictícios.
const organizationId = mintOrganizationId("org-a");

class RecordingInvoicePayment implements InvoicePaymentPort {
  readonly settled: { invoiceId: string; paidAt: string; bankAccountId: string | null; paidByThisReconciliation: boolean }[] = [];
  readonly reopened: string[] = [];
  async settle(_org: OrganizationId, input: { invoiceId: string; paidAt: string; bankAccountId: string | null; paidByThisReconciliation: boolean }) {
    this.settled.push(input);
  }
  async reopen(_org: OrganizationId, invoiceId: string) {
    this.reopened.push(invoiceId);
  }
}

const invoice = (over: Partial<InvoiceMatchCandidate> = {}): InvoiceMatchCandidate => ({
  id: "inv-1",
  supplierId: "sup-1",
  supplierName: "Fornecedor Exemplo",
  invoiceNumber: "FT-001",
  totalWithVat: 12_300,
  invoiceDate: "2026-09-01",
  dueDate: "2026-09-30",
  paidAt: null,
  status: "pending",
  currency: "EUR",
  documentType: "invoice",
  reconciliationStatus: "pending_reconciliation",
  ...over,
});

describe("Conciliação → fatura paga em cadeia", () => {
  let invoiceRead: FakeInvoiceMatchRead;
  let base: FakeInvoiceReconciliationWrite;
  let payment: RecordingInvoicePayment;
  let write: InvoicePaymentCascadeWrite;

  beforeEach(() => {
    invoiceRead = new FakeInvoiceMatchRead();
    base = new FakeInvoiceReconciliationWrite();
    payment = new RecordingInvoicePayment();
    write = new InvoicePaymentCascadeWrite(base, invoiceRead, payment);
  });

  it("conciliada por inteiro → paga pela conciliação, com a data e a conta do movimento", async () => {
    invoiceRead.setcandidates(organizationId, [invoice()]);
    await write.markReconciled(organizationId, "inv-1", new Date("2026-09-10T00:00:00.000Z"), "acc-1");
    expect(base.reconciledCalls).toHaveLength(1);
    expect(payment.settled).toEqual([{ invoiceId: "inv-1", paidAt: "2026-09-10", bankAccountId: "acc-1", paidByThisReconciliation: true }]);
  });

  it("já paga à mão → só sincroniza (não passa a «paga pela conciliação»)", async () => {
    invoiceRead.setcandidates(organizationId, [invoice({ status: "paid", paidAt: "2026-09-05" })]);
    await write.markReconciled(organizationId, "inv-1", new Date("2026-09-10T00:00:00.000Z"), "acc-1");
    expect(payment.settled[0]!.paidByThisReconciliation).toBe(false);
  });

  it("notas de crédito também passam pelo módulo de faturas (que não paga contas ligadas) — ADR-0047", async () => {
    invoiceRead.setcandidates(organizationId, [invoice({ documentType: "credit_note", totalWithVat: -1_000 })]);
    await write.markReconciled(organizationId, "inv-1", new Date("2026-09-10T00:00:00.000Z"), "acc-1");
    expect(payment.settled).toEqual([{ invoiceId: "inv-1", paidAt: "2026-09-10", bankAccountId: "acc-1", paidByThisReconciliation: true }]);
  });

  it("anulada ou parcial → reabre (o módulo de faturas só desfaz o que a conciliação pagou)", async () => {
    await write.markUnreconciled(organizationId, "inv-1");
    await write.markPartiallyReconciled(organizationId, "inv-2");
    expect(base.unreconciledCalls).toEqual(["inv-1"]);
    expect(base.partialCalls).toEqual(["inv-2"]);
    expect(payment.reopened).toEqual(["inv-1", "inv-2"]);
  });
});

describe("Liquidação agrupada → estado e pagamento pelo módulo de faturas (F6b-2)", () => {
  const link = (movementId: string, entityId: string, cents: number) =>
    ({ id: `l-${movementId}-${entityId}`, movementId, entityType: "invoice" as const, entityId, amountCents: cents, allocatedAmountCents: cents, entityLabel: entityId });

  /** Simula a função SQL da F6b-2: só substitui as ligações do movimento; nunca escreve nas faturas. */
  const sqlLinksOnly = (linkRepo: FakeBankMovementEntityLinkRepository): GroupedSettlementWritePort => ({
    async confirm(org, movementId, links: GroupedSettlementLinkInput[]) {
      await linkRepo.deleteByMovementId(org, movementId);
      await linkRepo.saveAll(org, links.map((l) => link(movementId, l.entityId, l.allocatedAmountCents)));
      return { reconciliationStatus: "conciliado_com_fatura" };
    },
  });

  async function setup() {
    const invoiceRead = new FakeInvoiceMatchRead();
    const movementRepo = new FakeBankMovementRepository();
    const linkRepo = new FakeBankMovementEntityLinkRepository();
    const reconciliation = new FakeInvoiceReconciliationWrite();
    const payment = new RecordingInvoicePayment();
    const movement = BankMovement.create({
      bankAccountId: "acc-1",
      statementImportId: "stmt-1",
      bookingDate: new Date("2026-09-12T00:00:00.000Z"),
      valueDate: new Date("2026-09-12T00:00:00.000Z"),
      description: "PAG FORNECEDOR EXEMPLO",
      amount: 20_000,
      balanceAfter: 0,
      movementType: "debit",
      deduplicationHash: "h-1",
    });
    await movementRepo.saveBulk(organizationId, [movement]);
    const write = new GroupedSettlementPaymentCascadeWrite(sqlLinksOnly(linkRepo), invoiceRead, movementRepo, linkRepo, payment, reconciliation);
    return { invoiceRead, linkRepo, reconciliation, payment, movement, write };
  }

  it("as que ficam cobertas pagam (data do movimento ou a do pagamento à mão); as que saem reabrem", async () => {
    const { invoiceRead, linkRepo, reconciliation, payment, movement, write } = await setup();
    // O movimento já liquidava a inv-old (paga pela conciliação); a nova seleção troca-a pela inv-a e pela inv-b.
    await linkRepo.saveAll(organizationId, [link(movement.id, "inv-old", 20_000)]);
    invoiceRead.setcandidates(organizationId, [
      invoice({ id: "inv-old", totalWithVat: 20_000, status: "paid", paidAt: "2026-09-12", reconciliationStatus: "reconciled" }),
      invoice({ id: "inv-a" }),
      invoice({ id: "inv-b", totalWithVat: 7_700, status: "paid", paidAt: "2026-09-01" }),
    ]);

    await write.confirm(organizationId, movement.id, [
      { entityId: "inv-a", documentType: "invoice", allocatedAmountCents: 12_300, expectedOpenBalanceCents: 12_300 },
      { entityId: "inv-b", documentType: "invoice", allocatedAmountCents: 7_700, expectedOpenBalanceCents: 7_700 },
    ]);

    expect(reconciliation.reconciledCalls.map((c) => c.invoiceId).sort()).toEqual(["inv-a", "inv-b"]);
    expect(payment.settled).toEqual(expect.arrayContaining([
      { invoiceId: "inv-a", paidAt: "2026-09-12", bankAccountId: "acc-1", paidByThisReconciliation: true },
      { invoiceId: "inv-b", paidAt: "2026-09-01", bankAccountId: "acc-1", paidByThisReconciliation: false },
    ]));
    expect(payment.settled).toHaveLength(2);
    expect(payment.reopened).toEqual(["inv-old"]);
    expect(reconciliation.unreconciledCalls).toEqual(["inv-old"]);
  });

  it("coberta em parte → conciliada em parte e o pagamento do banco desfeito", async () => {
    const { invoiceRead, reconciliation, payment, movement, write } = await setup();
    invoiceRead.setcandidates(organizationId, [invoice({ id: "inv-a", totalWithVat: 30_000 })]);
    await write.confirm(organizationId, movement.id, [
      { entityId: "inv-a", documentType: "invoice", allocatedAmountCents: 20_000, expectedOpenBalanceCents: 30_000 },
    ]);
    expect(reconciliation.partialCalls).toEqual(["inv-a"]);
    expect(payment.reopened).toEqual(["inv-a"]);
    expect(payment.settled).toEqual([]);
  });

  it("nota de crédito coberta passa pelo módulo de faturas (valor absoluto), como na conciliação simples", async () => {
    const { invoiceRead, reconciliation, payment, movement, write } = await setup();
    invoiceRead.setcandidates(organizationId, [
      invoice({ id: "inv-a", totalWithVat: 25_000 }),
      invoice({ id: "nc-1", documentType: "credit_note", totalWithVat: -5_000 }),
    ]);
    await write.confirm(organizationId, movement.id, [
      { entityId: "inv-a", documentType: "invoice", allocatedAmountCents: 25_000, expectedOpenBalanceCents: 25_000 },
      { entityId: "nc-1", documentType: "credit_note", allocatedAmountCents: -5_000, expectedOpenBalanceCents: -5_000 },
    ]);
    expect(reconciliation.reconciledCalls.map((c) => c.invoiceId).sort()).toEqual(["inv-a", "nc-1"]);
    expect(payment.settled.map((s) => s.invoiceId).sort()).toEqual(["inv-a", "nc-1"]);
  });

  it("com a função SQL antiga (que ainda escrevia nas faturas) o resultado é o mesmo — o código pode ir antes da migração", async () => {
    const { invoiceRead, linkRepo, reconciliation, payment, movement } = await setup();
    invoiceRead.setcandidates(organizationId, [invoice({ id: "inv-a" })]);
    const oldSql: GroupedSettlementWritePort = {
      async confirm(org, movementId, links) {
        const result = await sqlLinksOnly(linkRepo).confirm(org, movementId, links);
        invoiceRead.setcandidates(organizationId, [invoice({ id: "inv-a", status: "paid", paidAt: "2026-09-12", reconciliationStatus: "reconciled" })]);
        return result;
      },
    };
    const write = new GroupedSettlementPaymentCascadeWrite(oldSql, invoiceRead, new FakeBankMovementRepository(), linkRepo, payment, reconciliation);
    await write.confirm(organizationId, movement.id, [
      { entityId: "inv-a", documentType: "invoice", allocatedAmountCents: 12_300, expectedOpenBalanceCents: 12_300 },
    ]);
    expect(reconciliation.reconciledCalls.map((c) => c.invoiceId)).toEqual(["inv-a"]);
    expect(payment.settled).toEqual([
      expect.objectContaining({ invoiceId: "inv-a", paidAt: "2026-09-12", paidByThisReconciliation: true }),
    ]);
  });
});

describe("Anular associação → ordem dos passos", () => {
  it("desfaz primeiro o pagamento do banco e só depois grava o estado de conciliação", async () => {
    const order: string[] = [];
    const base = new FakeInvoiceReconciliationWrite();
    const originalUnreconciled = base.markUnreconciled.bind(base);
    base.markUnreconciled = async (org, id) => { order.push("conciliacao"); await originalUnreconciled(org, id); };
    const payment: InvoicePaymentPort = {
      async settle() {},
      async reopen() { order.push("reabrir"); },
    };
    await new InvoicePaymentCascadeWrite(base, new FakeInvoiceMatchRead(), payment).markUnreconciled(organizationId, "inv-1");
    expect(order).toEqual(["reabrir", "conciliacao"]);
  });
});
