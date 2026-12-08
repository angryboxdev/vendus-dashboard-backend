import type { Invoice } from "../entities/invoice.js";
import type { InvoiceAuditRecord } from "../ports/out/invoice-audit.port.js";
import type { InvoiceBankLink } from "../ports/out/invoice-bank-links-read.port.js";
import { originChannel } from "./invoice-origin.service.js";

/**
 * Histórico da fatura (fase 2, B5): o que aconteceu, por ordem.
 *
 * As fontes são três:
 * - a auditoria (`invoice_audit_logs`: criada, confirmada, alterada e, a partir da fase 2, pagamentos à mão);
 * - os movimentos do banco associados;
 * - para as faturas antigas, o que se sabe pela própria fatura (registada em / paga em).
 *
 * O que vem desta última fonte fica marcado `reconstructed` («origem não registada»): nada é inventado.
 */

export type HistoryEventKind = "received" | "created" | "confirmed" | "updated" | "payment" | "bank";

export interface HistoryEvent {
  /** ISO 8601 */
  at: string;
  kind: HistoryEventKind;
  label: string;
  /** Quem fez (email do utilizador, «sistema»), ou null quando não se sabe. */
  by: string | null;
  /** Reconstruído a partir da fatura (anterior ao registo de histórico). */
  reconstructed: boolean;
}

const eur = (cents: number) => `${(Math.abs(cents) / 100).toFixed(2).replace(".", ",")} €`;
const dmy = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;
const CHANNEL_LABEL = { company_account: "conta da empresa", off_bank: "fora do banco" } as const;

const RECEIVED_LABEL = { email: "Recebida por email", photo: "Fotografia carregada", upload: "Documento carregado", manual: "Lançada à mão" } as const;

function auditEvent(a: InvoiceAuditRecord): HistoryEvent | null {
  const base = { at: a.at, by: a.actor, reconstructed: false };
  switch (a.action) {
    case "create":
      return { ...base, kind: "created", label: a.origin === "import" ? "Importada" : "Lançada à mão" };
    case "confirm":
      return { ...base, kind: "confirmed", label: "Confirmada" };
    case "update":
      return { ...base, kind: "updated", label: a.reason ? `Alterada: ${a.reason}` : "Alterada" };
    case "payment": {
      const p = (a.after ?? {}) as { amountCents?: number; partial?: boolean; channel?: keyof typeof CHANNEL_LABEL; paidAt?: string };
      const how = p.channel ? ` (${CHANNEL_LABEL[p.channel]})` : "";
      const when = p.paidAt ? ` a ${dmy(p.paidAt)}` : "";
      return { ...base, kind: "payment", label: p.partial && p.amountCents ? `Pagamento parcial de ${eur(p.amountCents)} registado${how}${when}` : `Pagamento registado${how}${when}` };
    }
    default:
      return null;
  }
}

export function buildInvoiceHistory(inv: Invoice, audits: readonly InvoiceAuditRecord[], bank: readonly InvoiceBankLink[]): HistoryEvent[] {
  const events: HistoryEvent[] = [];
  const created = audits.some((a) => a.action === "create");

  // Como entrou: pela auditoria, ou reconstruído pela própria fatura (data de registo e canal).
  if (!created) {
    events.push({ at: inv.createdAt.toISOString(), kind: "received", label: RECEIVED_LABEL[originChannel(inv)], by: null, reconstructed: true });
  }
  for (const a of audits) {
    const e = auditEvent(a);
    if (e) events.push(e);
  }
  for (const b of bank) {
    events.push({ at: b.linkedAt, kind: "bank", label: `Movimento do banco associado: ${b.description} (${dmy(b.bookingDate)}, ${eur(b.amountCents)})`, by: null, reconstructed: false });
  }
  // Paga à mão antes de haver registo de pagamentos: sabe-se só a data.
  if (inv.status === "paid" && !inv.isPaidByBank && !audits.some((a) => a.action === "payment") && inv.paidAt) {
    events.push({ at: `${inv.paidAt.toISOString().slice(0, 10)}T12:00:00.000Z`, kind: "payment", label: "Marcada como paga", by: null, reconstructed: true });
  }
  return events.sort((x, y) => x.at.localeCompare(y.at));
}
