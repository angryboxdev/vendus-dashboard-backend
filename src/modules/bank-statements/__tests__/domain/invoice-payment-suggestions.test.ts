import { describe, it, expect } from "@jest/globals";
import {
  isEligibleForPaymentSuggestions,
  suggestInvoicePayments,
  type SuggestionInvoice,
  type SuggestionMovement,
} from "../../domain/services/invoice-payment-suggestions.service.js";

const TODAY = "2026-12-04";

const inv = (id: string, o: Partial<SuggestionInvoice> = {}): SuggestionInvoice => ({
  id,
  supplierId: "sup-edp",
  supplierName: "EDP Comercial",
  invoiceDate: "2026-09-01",
  dueDate: "2026-09-20",
  totalCents: 34_440,
  openCents: 34_440,
  currency: "EUR",
  ...o,
});
const mov = (id: string, date: string, amount: number, description = "TRF JTF LDA"): SuggestionMovement => ({ id, bookingDate: new Date(`${date}T00:00:00Z`), description, amount, currency: "EUR" });

describe("isEligibleForPaymentSuggestions (só faturas com mais de 30 dias de atraso)", () => {
  it("vencida há 31 dias sim; há 30 dias ainda não; sem vencimento, paga ou nota de crédito não", () => {
    expect(isEligibleForPaymentSuggestions({ dueDate: "2026-11-03", openCents: 100 }, TODAY)).toBe(true);
    expect(isEligibleForPaymentSuggestions({ dueDate: "2026-11-04", openCents: 100 }, TODAY)).toBe(false);
    expect(isEligibleForPaymentSuggestions({ dueDate: null, openCents: 100 }, TODAY)).toBe(false);
    expect(isEligibleForPaymentSuggestions({ dueDate: "2026-01-01", openCents: 0 }, TODAY)).toBe(false);
    expect(isEligibleForPaymentSuggestions({ dueDate: "2026-01-01", openCents: 100, documentType: "credit_note" }, TODAY)).toBe(false);
  });
});

describe("suggestInvoicePayments", () => {
  it("níveis: nome + valor (1), valor e data próxima (2), só o valor (3)", () => {
    const r = suggestInvoicePayments(
      [inv("a")],
      [mov("m-name", "2026-09-21", 34_440, "DD EDP COMERCIAL"), mov("m-near", "2026-09-25", 34_440), mov("m-far", "2026-11-28", 34_440)],
    );
    expect(r["a"]!.map((s) => [s.movementId, s.tier])).toEqual([["m-name", 1], ["m-near", 2], ["m-far", 3]]);
  });

  it("valor pelo que falta (tolerância 1 €); ignora outra moeda e movimentos muito antes da fatura", () => {
    const r = suggestInvoicePayments(
      [inv("a", { openCents: 14_440 })],
      [mov("m-open", "2026-09-22", 14_400), mov("m-total", "2026-09-22", 34_440), mov("m-before", "2026-08-20", 14_440), { ...mov("m-usd", "2026-09-22", 14_440), currency: "USD" }],
    );
    expect(r["a"]!.map((s) => s.movementId)).toEqual(["m-open"]);
  });

  it("um movimento só vai para uma fatura: a do melhor par (pista do fornecedor aprendida conta)", () => {
    const r = suggestInvoicePayments(
      [inv("edp"), inv("jtf", { supplierId: "sup-jtf", supplierName: "Outro Fornecedor" })],
      [mov("m1", "2026-09-22", 34_440, "TRF 123")],
      (id) => (id === "m1" ? "sup-jtf" : null),
    );
    expect(r["jtf"]!.map((s) => s.movementId)).toEqual(["m1"]);
    expect(r["edp"]).toBeUndefined();
  });

  it("no máximo 3 sugestões por fatura", () => {
    const r = suggestInvoicePayments([inv("a")], ["1", "2", "3", "4"].map((n) => mov(`m${n}`, `2026-10-0${n}`, 34_440)));
    expect(r["a"]).toHaveLength(3);
  });
});
