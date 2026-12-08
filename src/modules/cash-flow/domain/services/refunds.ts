import type { BankCredit, BankDebit } from "../entities/cash-flow.js";

/**
 * Devoluções e estornos (2026-12-07, decisão do utilizador): uma ENTRADA classificada como
 * «devolucao» (compra devolvida, comissão do banco devolvida, débito direto revertido) abate à
 * categoria em que foi posta — na DRE sem IVA, no fluxo de caixa reduz o gasto dessa categoria em vez
 * de aparecer como receita. Só com essa justificação explícita: uma entrada com categoria mas outra
 * justificação (ex.: liquidações da Stripe) não abate nada.
 */
export const REFUND_JUSTIFICATION = "devolucao";

export const isRefund = (c: BankCredit): boolean => c.justificationType === REFUND_JUSTIFICATION;

/** A devolução como uma «saída» positiva com a categoria da entrada — o chamador inverte o sinal. */
export function refundAsDebit(c: BankCredit): BankDebit {
  return {
    id: c.id,
    date: c.date,
    amountCents: c.amountCents,
    kind: c.kind,
    reconciliationStatus: c.reconciliationStatus,
    justificationType: c.justificationType,
    matchedEntityType: null,
    matchedEntityId: null,
    groupId: c.groupId ?? null,
    categoryId: c.categoryId ?? null,
    vatRate: c.vatRate ?? null,
    vatIncluded: c.vatIncluded ?? null,
    links: [],
  };
}
