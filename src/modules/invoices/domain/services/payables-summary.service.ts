import type { Invoice } from "../entities/invoice.js";
import type { LedgerPayable } from "../ports/out/payables-ledger-read.port.js";

/**
 * Resumo «Total a pagar | Em atraso» da barra de filtros de Faturas (F2 v1.2
 * §2.3). Função pura. Saldo aberto do razão (não o valor original): total da
 * obrigação − pagamentos reconhecidos (alocações bancárias da fatura e da sua
 * conta a pagar), nunca abaixo de zero; marcada como paga = 0. Notas de
 * crédito aplicadas já estão refletidas nas alocações (liquidação agrupada) —
 * não se subtraem outra vez; as ainda não aplicadas aparecem à parte.
 *
 * Em atraso = saldo aberto com vencimento ANTES da data civil de hoje da
 * entidade (vence hoje não está atrasado). Sem vencimento: conta na dívida e
 * é sinalizado. Garante 0 ≤ Em atraso ≤ Total a pagar.
 */

export interface LedgerDocument {
  id: string;
  kind: "invoice" | "obligation";
  documentType: "invoice" | "credit_note";
  /** Já liquidado por marcação (fatura «paga» ou conta a pagar «paga»). */
  settled: boolean;
  /** Magnitude do total, em cêntimos. */
  totalCents: number;
  /** Pagamentos reconhecidos (soma das alocações), magnitude em cêntimos. */
  allocatedCents: number;
  /** YYYY-MM-DD ou null. */
  dueDate: string | null;
  /** Data da listagem (a mesma do filtro de período): data da fatura; obrigações sem fatura usam o vencimento. */
  listingDate: string | null;
  currency: string;
  supplierId: string | null;
  /** Texto pesquisável (fornecedor, número, descrição). */
  searchText: string;
  /** Lojas das linhas/repartições do documento. */
  locationIds: Set<string>;
  /** Mais de uma obrigação ativa para a mesma fatura (suspeita, por validar). */
  duplicateWarning: boolean;
}

export interface PayablesSummaryFilter {
  search?: string;
  from?: string;
  to?: string;
  supplierId?: string;
  locationId?: string;
  currency?: string;
}

export interface PayablesSummary {
  currency: string;
  today: string;
  totalOpenCents: number;
  overdueCents: number;
  documents: number;
  missingDueDate: { count: number; cents: number };
  /** Com filtro de loja: documentos multiloja (o saldo mostrado é do documento, não da loja). */
  multiLocationDocuments: number;
  /** Suspeitas de duplicação por validar (o saldo registado mantém-se — sem corte automático). */
  suspectedDuplicates: number;
  /** Notas de crédito ainda não aplicadas (informativo; não abatido ao total). */
  unappliedCreditCents: number;
  /** Outras moedas presentes e não somadas (sem conversão autorizada). */
  otherCurrencies: string[];
}

const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
/** Estados que ainda não são dívida (por rever) ou já não são (canceladas). */
export const NOT_IN_LEDGER = new Set(["draft_ai", "pending_review", "cancelled"]);

export interface LedgerInputs {
  invoices: readonly Invoice[];
  payables: readonly LedgerPayable[];
  allocated: { invoice: Map<string, number>; payable: Map<string, number> };
  /** Só para o filtro de loja (podem vir vazias). */
  lines?: ReadonlyArray<{ invoiceId: string; locationId: string | null }>;
  allocations?: ReadonlyArray<{ invoiceId: string; locationId: string | null }>;
}

/**
 * Razão de «A pagar» da página de Faturas: faturas lançadas (uma obrigação por documento — várias
 * contas a pagar da mesma fatura nunca somam duas vezes) e obrigações sem fatura. Função pura,
 * partilhada pelo resumo da página e pela conferência do novo Financeiro (mesma conta nos dois).
 */
export function buildLedgerDocuments({ invoices, payables, allocated, lines = [], allocations = [] }: LedgerInputs): LedgerDocument[] {
  const locations = new Map<string, Set<string>>();
  const addLoc = (invoiceId: string, loc: string | null) => {
    if (!loc) return;
    const set = locations.get(invoiceId) ?? new Set<string>();
    set.add(loc);
    locations.set(invoiceId, set);
  };
  for (const l of lines) addLoc(l.invoiceId, l.locationId);
  for (const a of allocations) addLoc(a.invoiceId, a.locationId);

  const payablesByInvoice = new Map<string, LedgerPayable[]>();
  for (const p of payables) if (p.invoiceId) payablesByInvoice.set(p.invoiceId, [...(payablesByInvoice.get(p.invoiceId) ?? []), p]);

  const docs: LedgerDocument[] = [];
  for (const inv of invoices) {
    if (NOT_IN_LEDGER.has(inv.status)) continue;
    const own = payablesByInvoice.get(inv.id) ?? [];
    const allocatedCents = Math.abs(allocated.invoice.get(inv.id) ?? 0) + own.reduce((s, p) => s + Math.abs(allocated.payable.get(p.id) ?? 0), 0);
    docs.push({
      id: inv.id,
      kind: "invoice",
      documentType: inv.documentType,
      settled: inv.status === "paid" || (own.length > 0 && own.every((p) => p.status === "paid")),
      totalCents: Math.abs(inv.totalWithVat),
      allocatedCents,
      dueDate: ymd(inv.dueDate) ?? own.find((p) => p.dueDate)?.dueDate ?? ymd(inv.directDebitDate),
      listingDate: ymd(inv.invoiceDate),
      currency: inv.currency || "EUR",
      supplierId: inv.supplierId,
      searchText: `${inv.supplierName} ${inv.invoiceNumber}`,
      locationIds: locations.get(inv.id) ?? new Set(),
      duplicateWarning: own.length > 1,
    });
  }
  // Obrigações sem fatura (mesmo razão): contam uma vez, pelo seu saldo.
  for (const p of payables) {
    if (p.invoiceId) continue;
    docs.push({
      id: p.id,
      kind: "obligation",
      documentType: "invoice",
      settled: p.status === "paid",
      totalCents: Math.abs(p.amountCents),
      allocatedCents: Math.abs(allocated.payable.get(p.id) ?? 0),
      dueDate: p.dueDate,
      listingDate: p.dueDate,
      currency: "EUR",
      supplierId: p.supplierId,
      searchText: `${p.supplierName} ${p.description}`,
      locationIds: new Set(),
      duplicateWarning: false,
    });
  }
  return docs;
}

/** Data civil (YYYY-MM-DD) num fuso horário IANA. */
export function civilDate(now: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function summarizePayables(docs: LedgerDocument[], filter: PayablesSummaryFilter, today: string): PayablesSummary {
  const currency = (filter.currency ?? "EUR").toUpperCase();
  const q = filter.search?.trim().toLowerCase() ?? "";
  const matches = (d: LedgerDocument) =>
    (!q || d.searchText.toLowerCase().includes(q)) &&
    (!filter.supplierId || d.supplierId === filter.supplierId) &&
    (!filter.from || (d.listingDate !== null && d.listingDate >= filter.from)) &&
    (!filter.to || (d.listingDate !== null && d.listingDate <= filter.to)) &&
    (!filter.locationId || d.locationIds.has(filter.locationId));

  const filtered = docs.filter(matches);
  const otherCurrencies = [...new Set(filtered.map((d) => d.currency.toUpperCase()).filter((c) => c !== currency))].sort();
  const result: PayablesSummary = {
    currency,
    today,
    totalOpenCents: 0,
    overdueCents: 0,
    documents: 0,
    missingDueDate: { count: 0, cents: 0 },
    multiLocationDocuments: 0,
    suspectedDuplicates: 0,
    unappliedCreditCents: 0,
    otherCurrencies,
  };
  for (const d of filtered) {
    if (d.currency.toUpperCase() !== currency) continue;
    const open = d.settled ? 0 : Math.max(0, d.totalCents - d.allocatedCents);
    if (open === 0) continue;
    if (d.documentType === "credit_note") {
      result.unappliedCreditCents += open;
      continue;
    }
    result.totalOpenCents += open;
    result.documents += 1;
    if (!d.dueDate) {
      result.missingDueDate.count += 1;
      result.missingDueDate.cents += open;
    } else if (d.dueDate < today) {
      result.overdueCents += open;
    }
    if (filter.locationId && d.locationIds.size > 1) result.multiLocationDocuments += 1;
    if (d.duplicateWarning) result.suspectedDuplicates += 1;
  }
  return result;
}
