/**
 * «Paga · a confirmar no banco» (ADR-0047): a regra única, partilhada pelos módulos que precisam
 * dela (invoices deriva o estado; bank-statements procura o movimento que o confirma). Puro.
 */

/** Data de corte do histórico (decisão de 2026-12-04): pagamentos à mão antes dela não esperam pelo banco. */
export const HISTORICAL_CUTOFF = "2026-12-01";

/** Meios guardados no texto livre `payment_method` que não passam pelo banco (numerário). */
const OFF_BANK_METHODS = new Set(["cash", "numerario", "dinheiro"]);

/** O texto livre do meio de pagamento indica numerário (fora do banco)? Dados antigos sem canal registado. */
export function isOffBankMethodText(paymentMethod: string | null | undefined): boolean {
  const norm = (paymentMethod ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
  return OFF_BANK_METHODS.has(norm);
}

export interface BankConfirmationFacts {
  /** Estado guardado da fatura (`paid` = paga à mão ou pelo banco). */
  status: string;
  documentType: "invoice" | "credit_note";
  /** YYYY-MM-DD ou null (sem data: usa-se a da fatura, nunca «hoje»). */
  paidAt: string | null;
  /** YYYY-MM-DD */
  invoiceDate: string;
  /** Canal registado ao marcar paga (`company_account` | `off_bank`); null nos dados antigos. */
  paymentChannel: string | null;
  /** Texto livre do meio (dados antigos). */
  paymentMethod: string | null;
  /** O que o banco ainda não cobriu (cêntimos, magnitude). */
  openCents: number;
}

/**
 * A fatura está «Paga · a confirmar no banco»: marcada paga à mão pela conta da empresa, a partir da
 * data de corte, e o extrato ainda não cobre o valor todo. Notas de crédito nunca (são compensação).
 */
export function awaitsBankConfirmation(f: BankConfirmationFacts): boolean {
  // Até 1 cêntimo de diferença conta como coberto (a mesma tolerância da conciliação).
  if (f.status !== "paid" || f.documentType !== "invoice" || f.openCents <= 1) return false;
  const offBank = f.paymentChannel ? f.paymentChannel === "off_bank" : isOffBankMethodText(f.paymentMethod);
  if (offBank) return false;
  return (f.paidAt ?? f.invoiceDate) >= HISTORICAL_CUTOFF;
}
