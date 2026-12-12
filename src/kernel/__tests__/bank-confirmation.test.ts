import { describe, it, expect } from "@jest/globals";
import { awaitsBankConfirmation, HISTORICAL_CUTOFF, isOffBankMethodText, type BankConfirmationFacts } from "../money/bank-confirmation.js";

const facts = (o: Partial<BankConfirmationFacts> = {}): BankConfirmationFacts => ({
  status: "paid",
  documentType: "invoice",
  paidAt: "2026-12-05",
  invoiceDate: "2026-11-28",
  paymentChannel: "company_account",
  paymentMethod: null,
  openCents: 12_000,
  ...o,
});

describe("awaitsBankConfirmation («Paga · a confirmar no banco»)", () => {
  it("paga à mão pela conta da empresa, depois do corte, sem banco → espera pelo extrato", () => {
    expect(awaitsBankConfirmation(facts())).toBe(true);
  });

  it("fora do banco, histórico, nota de crédito, não paga ou já coberta pelo banco → não", () => {
    expect(awaitsBankConfirmation(facts({ paymentChannel: "off_bank" }))).toBe(false);
    expect(awaitsBankConfirmation(facts({ paidAt: "2026-11-30" }))).toBe(false);
    expect(awaitsBankConfirmation(facts({ documentType: "credit_note" }))).toBe(false);
    expect(awaitsBankConfirmation(facts({ status: "pending" }))).toBe(false);
    expect(awaitsBankConfirmation(facts({ openCents: 1 }))).toBe(false);
  });

  it("dados antigos sem canal: numerário no texto livre é fora do banco; sem data de pagamento conta a da fatura", () => {
    expect(awaitsBankConfirmation(facts({ paymentChannel: null, paymentMethod: "Numerário" }))).toBe(false);
    expect(awaitsBankConfirmation(facts({ paymentChannel: null, paymentMethod: "Transferência" }))).toBe(true);
    expect(awaitsBankConfirmation(facts({ paidAt: null, invoiceDate: "2026-11-15" }))).toBe(false);
    expect(awaitsBankConfirmation(facts({ paidAt: null, invoiceDate: HISTORICAL_CUTOFF }))).toBe(true);
  });

  it("isOffBankMethodText ignora acentos e maiúsculas", () => {
    expect(isOffBankMethodText(" DINHEIRO ")).toBe(true);
    expect(isOffBankMethodText("MB Way")).toBe(false);
    expect(isOffBankMethodText(null)).toBe(false);
  });
});
