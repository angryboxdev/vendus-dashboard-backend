/** Modelos de extrato em PDF reconhecidos (um banco novo = um valor novo + uma entrada no registo). */
export type StatementTemplateId = "millennium_pdf" | "millennium_card_pdf" | "cgd_pdf";

/** Dados do cartão lidos do extrato do cartão de crédito (para encontrar ou criar a conta-cartão). */
export interface StatementCreditCard {
  /** Últimos 4 dígitos do cartão (vêm em cada compra: «COMPRA 0403 …»). */
  lastFourDigits: string | null;
  holderName: string | null;
  creditLimitCents: number | null;
  /** Dia do débito do pagamento na conta à ordem. */
  billingCycleDay: number | null;
}
