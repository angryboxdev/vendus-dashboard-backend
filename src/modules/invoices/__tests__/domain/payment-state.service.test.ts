import { derivePaymentState, legacyManualPayment, manualPaymentOf, outstandingCents } from "../../domain/services/payment-state.service.js";

const TODAY = "2026-12-04";
const base = { totalCents: 10_000, bankMatchedCents: 0, manualPayment: null, dueDate: null };

describe("derivePaymentState (ADR-0047)", () => {
  test("por pagar e em atraso (vence hoje não está atrasado)", () => {
    expect(derivePaymentState({ ...base, dueDate: TODAY }, TODAY)).toEqual({ kind: "to_pay", remainingCents: 10_000 });
    expect(derivePaymentState({ ...base, dueDate: "2026-12-03" }, TODAY)).toEqual({ kind: "overdue", remainingCents: 10_000 });
  });

  test("o banco é a prova: cobre tudo → paga; cobre parte → falta o resto", () => {
    expect(derivePaymentState({ ...base, bankMatchedCents: 10_000 }, TODAY).kind).toBe("paid_confirmed");
    expect(derivePaymentState({ ...base, bankMatchedCents: -4_000 }, TODAY)).toEqual({ kind: "partially_paid", remainingCents: 6_000 });
  });

  test("pagamento à mão: conta da empresa fica a confirmar; numerário é final", () => {
    expect(derivePaymentState({ ...base, manualPayment: { method: "company_account", date: "2026-12-01" } }, TODAY)).toEqual({ kind: "paid_pending_bank", paidOn: "2026-12-01" });
    expect(derivePaymentState({ ...base, manualPayment: { method: "off_bank", date: "2026-12-01" } }, TODAY)).toEqual({ kind: "paid_off_bank", paidOn: "2026-12-01" });
  });

  test("data de corte: pago à mão pela conta da empresa antes do corte é histórico; depois, espera pelo banco", () => {
    const facts = { ...base, historicalBefore: "2026-12-01" };
    expect(derivePaymentState({ ...facts, manualPayment: { method: "company_account", date: "2026-11-30" } }, TODAY)).toEqual({ kind: "paid_historical", paidOn: "2026-11-30" });
    expect(derivePaymentState({ ...facts, manualPayment: { method: "company_account", date: "2026-12-01" } }, TODAY).kind).toBe("paid_pending_bank");
    expect(derivePaymentState({ ...facts, manualPayment: { method: "off_bank", date: "2026-11-30" } }, TODAY).kind).toBe("paid_off_bank");
    expect(derivePaymentState({ ...facts, bankMatchedCents: 10_000, manualPayment: { method: "company_account", date: "2026-11-30" } }, TODAY).kind).toBe("paid_confirmed");
  });

  test("pagamento parcial à mão e compensação por nota de crédito", () => {
    expect(derivePaymentState({ ...base, manualPayment: { method: "company_account", date: TODAY, amountCents: 3_000 } }, TODAY)).toEqual({ kind: "partially_paid", remainingCents: 7_000 });
    expect(derivePaymentState({ ...base, compensatedCents: 10_000 }, TODAY).kind).toBe("paid_compensated");
    expect(derivePaymentState({ ...base, compensatedCents: 4_000, bankMatchedCents: 6_000 }, TODAY).kind).toBe("paid_confirmed");
  });

  test("em dívida só nos estados por pagar", () => {
    expect(outstandingCents({ kind: "partially_paid", remainingCents: 1 })).toBe(1);
    expect(outstandingCents({ kind: "paid_pending_bank", paidOn: TODAY })).toBe(0);
  });
});

describe("legacyManualPayment (dados antigos)", () => {
  test("só faturas marcadas pagas; numerário (com ou sem acento) é fora do banco", () => {
    expect(legacyManualPayment(false, null, "cash", TODAY)).toBeNull();
    expect(legacyManualPayment(true, "2026-11-02", " Numerário ", TODAY)).toEqual({ method: "off_bank", date: "2026-11-02" });
    expect(legacyManualPayment(true, null, "bank_transfer", TODAY)).toEqual({ method: "company_account", date: TODAY });
    expect(legacyManualPayment(true, "2026-11-02", null, TODAY)?.method).toBe("company_account");
  });
});

describe("manualPaymentOf (pagamento à mão guardado na fatura)", () => {
  const src = { invoiceDate: new Date("2026-11-01"), paidAt: new Date("2026-11-20"), paymentMethod: "bank_transfer" };
  test("liquidada: o meio registado prevalece sobre o inferido do texto", () => {
    expect(manualPaymentOf({ ...src, paymentChannel: "off_bank" }, true)).toEqual({ method: "off_bank", date: "2026-11-20" });
    expect(manualPaymentOf(src, true)).toEqual({ method: "company_account", date: "2026-11-20" });
  });
  test("não liquidada: parciais registados viram pagamento parcial; sem eles, nada", () => {
    expect(manualPaymentOf({ ...src, manualPaidCents: 2_500 }, false)).toEqual({ method: "company_account", date: "2026-11-20", amountCents: 2_500 });
    expect(manualPaymentOf(src, false)).toBeNull();
  });
});
