import { describe, it, expect } from "@jest/globals";
import { BankMovement } from "../../domain/entities/bank-movement.js";
import { BankReconciliationRule } from "../../domain/entities/bank-reconciliation-rule.js";
import { looksLikeRefund } from "../../domain/utils/refund-detection.js";
import { findRefundOrigin } from "../../domain/services/refund-origin.service.js";

let n = 0;
const mov = (description: string, amount: number, date: string, movementType: "debit" | "credit") =>
  BankMovement.create({
    statementImportId: "s1", bookingDate: new Date(`${date}T00:00:00.000Z`), valueDate: new Date(`${date}T00:00:00.000Z`),
    description, amount, balanceAfter: 0, movementType, deduplicationHash: `h${++n}`,
  });

describe("Devoluções — deteção", () => {
  it("palavras explícitas de devolução/estorno", () => {
    for (const d of ["OPDE DEVOL COM. PACOT PACOTE M", "EST.MAN. CTA PACOTE M EMPRESA", "EST. IMPOSTO SELO ART 17.3.4", "REVER PT18100002 Generali Tra", "DEV.TRF.IMED PT500018000357789"]) {
      expect(looksLikeRefund(d)).toBe(true);
    }
  });

  it("compras a crédito (extrato do cartão de crédito), vendas e transferências não são devoluções", () => {
    for (const d of ["COMPRA 0403 MAKRO GAIA VILA NOVA DE", "CREDITO TPA BCP 1234567", "STRIPE", "TRF. P/O CLIENTE EXEMPLO", "BOLT OPERATIONS", "DEVELOPER TOOLS LDA"]) {
      expect(looksLikeRefund(d)).toBe(false);
    }
  });

  it("a entrada que parece devolução fica por classificar (não aceite sozinha) e recebe regras", () => {
    const refund = mov("OPDE DEVOL COM. PACOT PACOTE M", 780, "2026-10-08", "credit");
    expect(refund.reconciliationStatus).toBe("devolucao_por_classificar");
    expect(refund.isResolved).toBe(false);
    expect(refund.isUntouched).toBe(true);
    expect(mov("STRIPE", 40_000, "2026-10-08", "credit").reconciliationStatus).toBe("conciliado_sem_fatura");
  });

  it("classificada como devolução fica justificada; anular volta a «por classificar»", () => {
    const refund = mov("REVER PT18100002 Generali Tra", 24_262, "2026-09-08", "credit");
    const done = refund.classify({ justificationType: "devolucao", costCenterCategoryId: "cat-seguros" });
    expect(done.reconciliationStatus).toBe("justificado");
    expect(done.isResolved).toBe(true);
    expect(done.unreconcile().reconciliationStatus).toBe("devolucao_por_classificar");
  });

  it("regra de devolução: só entradas e com categoria", () => {
    const base = { name: "Comissão devolvida", descriptionContains: "OPDE DEVOL COM", justificationType: "devolucao" as const };
    expect(() => BankReconciliationRule.create({ ...base, movementType: "debit", costCenterCategoryId: "cat-banco" })).toThrow(/entrada/);
    expect(() => BankReconciliationRule.create({ ...base, movementType: "credit" })).toThrow(/categoria/);
    expect(BankReconciliationRule.create({ ...base, movementType: "credit", costCenterCategoryId: "cat-banco" }).justificationType).toBe("devolucao");
  });
});

describe("Devoluções — gasto original", () => {
  it("débito direto revertido: a saída do mesmo valor, com a mesma palavra, antes", () => {
    const dd1 = mov("DD Generali Tranq 70636451021 PT18100002", 24_262, "2026-09-07", "debit");
    const dd2 = mov("DD Generali Tranq 87036451026 PT18100002", 25_625, "2026-09-07", "debit");
    const rever = mov("REVER PT18100002 Generali Tra", 24_262, "2026-09-08", "credit");
    expect(findRefundOrigin(rever, [dd2, dd1])?.id).toBe(dd1.id);
  });

  it("comissão devolvida em parte: a comissão mais recente de valor igual ou maior", () => {
    const old = mov("COM.MAN.CONTA PACOTE M EMPRESA 072026", 1_500, "2026-07-03", "debit");
    const recent = mov("COM.MAN.CONTA PACOTE M EMPRESA 082026", 1_500, "2026-08-05", "debit");
    const refund = mov("OPDE DEVOL COM. PACOT PACOTE M", 780, "2026-08-14", "credit");
    expect(findRefundOrigin(refund, [old, recent])?.id).toBe(recent.id);
  });

  it("nada em comum, valor menor ou depois da devolução → nenhum", () => {
    const refund = mov("REVER PT18100002 Generali Tra", 24_262, "2026-09-08", "credit");
    expect(findRefundOrigin(refund, [
      mov("DD NOS COMUNICACOES", 24_262, "2026-09-07", "debit"),
      mov("DD Generali Tranq", 1_000, "2026-09-07", "debit"),
      mov("DD Generali Tranq", 24_262, "2026-09-10", "debit"),
      mov("DD Generali Tranq", 24_262, "2026-03-01", "debit"),
    ])).toBeNull();
  });
});
