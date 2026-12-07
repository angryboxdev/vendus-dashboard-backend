import type { MovementType } from "../entities/bank-movement.js";

/**
 * Extrato de um cartão de crédito (2026-12-07): o banco mostra a DÍVIDA — uma compra vem positiva
 * (aumenta o que se deve) e o pagamento do cartão negativo. Lido como uma conta à ordem, as compras
 * entravam como entradas de dinheiro (medido: 12 compras Makro/Eatz/Auchan do «Cartão Crédito Silver»
 * contavam como receita no fluxo de caixa). Na conta de cartão, cada movimento troca de sentido (compra
 * = saída, pagamento/devolução = entrada) e o saldo passa a negativo (o que se deve).
 */
export const CREDIT_CARD_ACCOUNT_TYPE = "credit_card";

export const isCreditCardAccount = (account: { type?: string } | null | undefined): boolean =>
  account?.type === CREDIT_CARD_ACCOUNT_TYPE;

export function toCreditCardPerspective<T extends { movementType: MovementType; balanceAfter: number }>(m: T): T {
  return { ...m, movementType: m.movementType === "credit" ? "debit" : "credit", balanceAfter: -m.balanceAfter };
}
