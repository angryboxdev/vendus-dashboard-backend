import { isStrongSuggestion, scoreCandidate } from "./candidate-scoring.service.js";

/**
 * «Possíveis pagamentos no banco» a partir da FATURA (pedido do utilizador, 2026-12-04). Função pura.
 *
 * Usa a mesma pontuação da conciliação bancária (`scoreCandidate`), por isso o par fatura ↔ movimento
 * que aparece aqui é o mesmo que aparece no painel do movimento. Três níveis:
 *   1 — nome + valor + confiança ≥ 70% (a «sugestão» da aba Sugestões da conciliação);
 *   2 — valor e data próxima (≤ 30 dias de uma data da fatura);
 *   3 — só o valor (fraco: confirmar com cuidado).
 * Um movimento só é proposto a UMA fatura (a do melhor par). Só faturas com mais de 30 dias de atraso
 * (decisão do utilizador: na fatura, para não haver informação a mais) e, desde a F4 do Financeiro
 * interligado (D3), as «Paga · a confirmar no banco» — com a data do pagamento como a mais provável. Nunca concilia sozinho:
 * confirmar = conciliar pelo caminho normal, e a fatura fica paga (ADR-0047).
 */

export const OVERDUE_DAYS_FOR_SUGGESTIONS = 30;
/** Um pagamento não aparece muito antes da fatura (adiantamentos ficam de fora). */
const MAX_DAYS_BEFORE_INVOICE = 3;
const NEAR_DAYS = 30;
const MAX_PER_INVOICE = 3;
const DAY = 86_400_000;

export interface SuggestionInvoice {
  id: string;
  supplierId: string | null;
  supplierName: string;
  /** YYYY-MM-DD */
  invoiceDate: string;
  dueDate: string | null;
  /** YYYY-MM-DD: data do pagamento à mão (só nas «a confirmar no banco»). */
  paidAt?: string | null;
  totalCents: number;
  openCents: number;
  currency: string;
}

export interface SuggestionMovement {
  id: string;
  bookingDate: Date;
  description: string;
  /** Cêntimos, magnitude. */
  amount: number;
  currency: string;
}

export type SuggestionTier = 1 | 2 | 3;

export interface InvoicePaymentSuggestion {
  movementId: string;
  /** YYYY-MM-DD */
  date: string;
  description: string;
  amountCents: number;
  tier: SuggestionTier;
  confidence: number;
}

const day = (ymd: string) => Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10));

/** Fatura em dívida com mais de 30 dias de atraso (vencimento antes de hoje − 30 dias). */
export function isEligibleForPaymentSuggestions(inv: { dueDate: string | null; openCents: number; documentType?: string }, today: string): boolean {
  if (inv.documentType === "credit_note" || inv.openCents <= 0 || !inv.dueDate) return false;
  return (day(today) - day(inv.dueDate)) / DAY > OVERDUE_DAYS_FOR_SUGGESTIONS;
}

export function suggestInvoicePayments(
  invoices: readonly SuggestionInvoice[],
  movements: readonly SuggestionMovement[],
  hintFor: (movementId: string) => string | null = () => null,
): Record<string, InvoicePaymentSuggestion[]> {
  type Pair = { inv: SuggestionInvoice; mov: SuggestionMovement; tier: SuggestionTier; confidence: number; daysApart: number };
  const pairs: Pair[] = [];
  for (const inv of invoices) {
    const dates = [inv.paidAt ?? null, inv.dueDate, inv.invoiceDate].filter((d): d is string => !!d);
    for (const mov of movements) {
      if (mov.currency !== inv.currency) continue;
      if (mov.bookingDate.getTime() < day(inv.invoiceDate) - MAX_DAYS_BEFORE_INVOICE * DAY) continue;
      // Só pelo valor que falta (até 1 €, a tolerância da conciliação): é o movimento que paga o resto.
      if (Math.abs(inv.openCents - mov.amount) > 100) continue;
      const score = scoreCandidate({
        candidateAmount: inv.totalCents,
        candidateOpenBalance: inv.openCents,
        candidateDates: dates,
        candidateName: inv.supplierName,
        candidateSupplierId: inv.supplierId,
        movementAmount: mov.amount,
        movementDate: mov.bookingDate,
        movementDesc: mov.description,
        hintSupplierId: hintFor(mov.id),
      });
      const daysApart = Math.min(...dates.map((d) => Math.abs(mov.bookingDate.getTime() - day(d)) / DAY));
      const tier: SuggestionTier = isStrongSuggestion(score) ? 1 : daysApart <= NEAR_DAYS ? 2 : 3;
      pairs.push({ inv, mov, tier, confidence: score.confidence, daysApart });
    }
  }

  // Um movimento só vai para a fatura do melhor par: nível, depois confiança, depois proximidade.
  pairs.sort((a, b) => a.tier - b.tier || b.confidence - a.confidence || a.daysApart - b.daysApart || a.mov.id.localeCompare(b.mov.id));
  const usedMovements = new Set<string>();
  const out: Record<string, InvoicePaymentSuggestion[]> = {};
  for (const p of pairs) {
    if (usedMovements.has(p.mov.id)) continue;
    const list = (out[p.inv.id] ??= []);
    if (list.length >= MAX_PER_INVOICE) continue;
    usedMovements.add(p.mov.id);
    list.push({ movementId: p.mov.id, date: p.mov.bookingDate.toISOString().slice(0, 10), description: p.mov.description, amountCents: p.mov.amount, tier: p.tier, confidence: Math.round(p.confidence * 100) / 100 });
  }
  return out;
}
