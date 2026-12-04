import type { Invoice } from "../entities/invoice.js";
import { NOT_IN_LEDGER, type LedgerDocument } from "./payables-summary.service.js";
import { derivePaymentState, HISTORICAL_CUTOFF, legacyManualPayment, outstandingCents, type PaymentStateKind } from "./payment-state.service.js";

/**
 * Conferência «página atual × novo Financeiro» (fase 0 de `.scratch/faturas-v2-principal/spec.md`).
 * Função pura, só leitura: para cada mês (data da fatura) compara o que a página atual de Faturas
 * mostra — razão de `buildLedgerDocuments` + `summarizePayables` — com a regra nova do estado de
 * pagamento (ADR-0047). Números agregados; só as listas «para corrigir» (faturas por categorizar e
 * datas suspeitas) dizem o fornecedor e o número, para se poder corrigir.
 *
 * O que se espera: o valor em dívida é igual nas duas regras (pagar à mão fecha a dívida nas duas);
 * o que muda é o ESTADO mostrado — uma fatura «paga» sem movimento no banco passa a «Paga · a
 * confirmar no banco» (ou «Paga fora do banco», se foi em numerário). Qualquer diferença no valor
 * em dívida é listada pelo id da fatura, para se explicar antes de ligar o novo ecrã.
 */

export interface MonthConference {
  /** YYYY-MM (data da fatura) ou «sem data». */
  month: string;
  invoices: number;
  creditNotes: number;
  /** Soma com sinal (notas de crédito negativas), cêntimos. */
  totalCents: number;
  vatCents: number;
  /** Valor em dívida pela regra da página atual. */
  legacyOpenCents: number;
  /** Valor em dívida pela regra nova. */
  newOpenCents: number;
  /** Quantas faturas em cada estado novo (só faturas, não notas de crédito). */
  states: Partial<Record<PaymentStateKind, number>>;
  /** Faturas marcadas «pagas» sem movimento bancário que as cubra («a confirmar», «fora do banco» ou «histórico»). */
  paidWithoutBankProof: number;
  /** Totais por categoria (id do centro de custo; «sem categoria»), cêntimos com sinal. */
  byCategory: Record<string, number>;
  /** Faturas cujo valor em dívida difere entre as duas regras (deveria ficar vazio). */
  openMismatches: string[];
  /** Faturas com valor sem categoria (cabeçalho, linhas e repartições). */
  uncategorized: number;
  uncategorizedCents: number;
}

/** Uma fatura a corrigir (dados do próprio documento). */
export interface FixItem {
  id: string;
  date: string;
  supplier: string;
  number: string;
  totalCents: number;
  reason: string;
}

/** Linhas e repartições, para a categoria de faturas «Por artigo» e «Por valores». */
export interface CategoryDetail {
  lines: ReadonlyArray<{ invoiceId: string; costCenterCategoryId: string | null; totalWithVat: number }>;
  allocations: ReadonlyArray<{ invoiceId: string; costCenterCategoryId: string; netCents: number }>;
}

export interface ConferenceReport {
  today: string;
  months: MonthConference[];
  /** Faturas fora do razão (por rever ou canceladas): não entram em nenhum lado. */
  notInLedger: Record<string, number>;
  /** Obrigações sem fatura (contas a pagar soltas): ficam na página atual, no novo ecrã vão para «A pagar». */
  obligationsWithoutInvoice: { count: number; openCents: number };
  totals: { legacyOpenCents: number; newOpenCents: number; invoices: number };
  /** Faturas com valor sem categoria — todas têm de ser categorizadas (decisão de 2026-12-04). */
  toCategorize: FixItem[];
  /** Data da fatura mais de um ano antes de ser lançada, ou mais de 30 dias depois: provável erro. */
  suspiciousDates: FixItem[];
}

export const NO_CATEGORY = "sem categoria";
const DAY = 86_400_000;
const ymd = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Como o total (com IVA, com sinal) se reparte por categoria: «Por valores» → repartições (na
 * proporção do líquido); categoria no cabeçalho → toda; senão as linhas; o que sobra fica «sem categoria».
 */
export function categoryShares(inv: Invoice, detail: CategoryDetail): Array<[string, number]> {
  const allocs = detail.allocations.filter((a) => a.invoiceId === inv.id);
  const net = allocs.reduce((s, a) => s + Math.abs(a.netCents), 0);
  if (inv.lineDetailMode === "by_values" && net > 0) {
    const out = new Map<string, number>();
    let used = 0;
    allocs.forEach((a, k) => {
      const share = k === allocs.length - 1 ? inv.totalWithVat - used : Math.round((inv.totalWithVat * Math.abs(a.netCents)) / net);
      used += share;
      out.set(a.costCenterCategoryId, (out.get(a.costCenterCategoryId) ?? 0) + share);
    });
    return [...out.entries()];
  }
  if (inv.costCenterCategoryId) return [[inv.costCenterCategoryId, inv.totalWithVat]];
  const lines = detail.lines.filter((l) => l.invoiceId === inv.id);
  if (lines.length === 0) return [[NO_CATEGORY, inv.totalWithVat]];
  const sign = inv.totalWithVat < 0 ? -1 : 1;
  const out = new Map<string, number>();
  let used = 0;
  for (const l of lines) {
    const c = l.costCenterCategoryId ?? NO_CATEGORY;
    const v = sign * Math.abs(l.totalWithVat);
    used += v;
    out.set(c, (out.get(c) ?? 0) + v);
  }
  // Diferença entre a soma das linhas e o total do documento (arredondamentos, descontos): fica na maior parcela.
  if (used !== inv.totalWithVat) {
    const [biggest] = [...out.entries()].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
    out.set(biggest![0], biggest![1] + inv.totalWithVat - used);
  }
  return [...out.entries()];
}

export function buildConference(invoices: readonly Invoice[], docs: readonly LedgerDocument[], today: string, detail: CategoryDetail = { lines: [], allocations: [] }): ConferenceReport {
  const byId = new Map(invoices.map((i) => [i.id, i]));
  const months = new Map<string, MonthConference>();
  const month = (key: string): MonthConference => {
    let m = months.get(key);
    if (!m) {
      m = { month: key, invoices: 0, creditNotes: 0, totalCents: 0, vatCents: 0, legacyOpenCents: 0, newOpenCents: 0, states: {}, paidWithoutBankProof: 0, byCategory: {}, openMismatches: [], uncategorized: 0, uncategorizedCents: 0 };
      months.set(key, m);
    }
    return m;
  };

  const notInLedger: Record<string, number> = {};
  for (const inv of invoices) if (NOT_IN_LEDGER.has(inv.status)) notInLedger[inv.status] = (notInLedger[inv.status] ?? 0) + 1;

  const obligations = { count: 0, openCents: 0 };
  const toCategorize: FixItem[] = [];
  const suspiciousDates: FixItem[] = [];
  const fix = (inv: Invoice, reason: string): FixItem => ({ id: inv.id, date: ymd(inv.invoiceDate), supplier: inv.supplierName, number: inv.invoiceNumber, totalCents: inv.totalWithVat, reason });
  for (const d of docs) {
    const legacyOpen = d.settled ? 0 : Math.max(0, d.totalCents - d.allocatedCents);
    if (d.kind === "obligation") {
      obligations.count += 1;
      obligations.openCents += legacyOpen;
      continue;
    }
    const inv = byId.get(d.id);
    if (!inv) continue;
    const m = month(d.listingDate ? d.listingDate.slice(0, 7) : "sem data");
    m.totalCents += inv.totalWithVat;
    m.vatCents += inv.totalVat;
    const shares = categoryShares(inv, detail);
    for (const [cat, cents] of shares) m.byCategory[cat] = (m.byCategory[cat] ?? 0) + cents;
    const missing = shares.find(([cat]) => cat === NO_CATEGORY);
    if (missing) {
      m.uncategorized += 1;
      m.uncategorizedCents += missing[1];
      const lines = detail.lines.filter((l) => l.invoiceId === inv.id);
      toCategorize.push(fix(inv, lines.length === 0 ? "sem categoria e sem linhas" : `${lines.filter((l) => !l.costCenterCategoryId).length} de ${lines.length} linhas sem categoria`));
    }
    const lag = inv.createdAt.getTime() - inv.invoiceDate.getTime();
    if (lag > 365 * DAY) suspiciousDates.push(fix(inv, `data ${Math.round(lag / (365 * DAY))} ano(s) antes de ser lançada (${ymd(inv.createdAt)})`));
    else if (lag < -30 * DAY) suspiciousDates.push(fix(inv, `data depois de ser lançada (${ymd(inv.createdAt)})`));

    if (d.documentType === "credit_note") {
      m.creditNotes += 1;
      continue;
    }
    m.invoices += 1;
    const paidOn = inv.paidAt ? inv.paidAt.toISOString().slice(0, 10) : null;
    const state = derivePaymentState(
      { totalCents: d.totalCents, bankMatchedCents: d.allocatedCents, manualPayment: legacyManualPayment(d.settled, paidOn, inv.paymentMethod, ymd(inv.invoiceDate)), dueDate: d.dueDate, historicalBefore: HISTORICAL_CUTOFF },
      today,
    );
    const newOpen = outstandingCents(state);
    m.legacyOpenCents += legacyOpen;
    m.newOpenCents += newOpen;
    m.states[state.kind] = (m.states[state.kind] ?? 0) + 1;
    if (state.kind === "paid_pending_bank" || state.kind === "paid_off_bank" || state.kind === "paid_historical") m.paidWithoutBankProof += 1;
    if (newOpen !== legacyOpen) m.openMismatches.push(d.id);
  }

  const sorted = [...months.values()].sort((a, b) => a.month.localeCompare(b.month));
  return {
    today,
    months: sorted,
    notInLedger,
    obligationsWithoutInvoice: obligations,
    totals: {
      legacyOpenCents: sorted.reduce((s, m) => s + m.legacyOpenCents, 0),
      newOpenCents: sorted.reduce((s, m) => s + m.newOpenCents, 0),
      invoices: sorted.reduce((s, m) => s + m.invoices, 0),
    },
    toCategorize: toCategorize.sort((a, b) => a.date.localeCompare(b.date)),
    suspiciousDates,
  };
}

const eur = (c: number) => `${(c / 100).toFixed(2).replace(".", ",")} €`;

/** Relatório em Markdown (agregado; ids só para diferenças a explicar). */
export function conferenceMarkdown(orgName: string, r: ConferenceReport, categoryName: (id: string) => string = (id) => id): string {
  const out: string[] = [];
  out.push(`# Conferência de Faturas — ${orgName}`, "", `Data de referência: ${r.today}. Só leitura; valores agregados.`, "");
  out.push(
    `**Em dívida (página atual):** ${eur(r.totals.legacyOpenCents)} · **Em dívida (regra nova):** ${eur(r.totals.newOpenCents)} · ` +
      (r.totals.legacyOpenCents === r.totals.newOpenCents ? "✅ iguais" : `⚠️ diferença ${eur(r.totals.newOpenCents - r.totals.legacyOpenCents)}`),
    "",
  );
  out.push("| Mês | Faturas | NC | Total | IVA | Em dívida (atual) | Em dívida (nova) | Pagas sem prova do banco | Por categorizar |", "|---|---:|---:|---:|---:|---:|---:|---:|---:|");
  for (const m of r.months)
    out.push(`| ${m.month} | ${m.invoices} | ${m.creditNotes} | ${eur(m.totalCents)} | ${eur(m.vatCents)} | ${eur(m.legacyOpenCents)} | ${eur(m.newOpenCents)} | ${m.paidWithoutBankProof} | ${m.uncategorized} (${eur(m.uncategorizedCents)}) |`);
  out.push("", "## Estado novo por mês", "", "| Mês | " + Object.keys(STATE_ORDER).map((k) => STATE_ORDER[k as PaymentStateKind]).join(" | ") + " |", "|---|" + Object.keys(STATE_ORDER).map(() => "---:").join("|") + "|");
  for (const m of r.months) out.push(`| ${m.month} | ` + (Object.keys(STATE_ORDER) as PaymentStateKind[]).map((k) => m.states[k] ?? 0).join(" | ") + " |");
  out.push("", "## Total por categoria (com IVA)", "");
  for (const m of r.months) {
    const cats = Object.entries(m.byCategory).sort((a, b) => b[1] - a[1]);
    out.push(`- **${m.month}:** ` + cats.map(([id, c]) => `${categoryName(id)} ${eur(c)}`).join(" · "));
  }
  out.push("", "## Fora da comparação", "");
  out.push(`- Faturas por rever ou canceladas: ${Object.entries(r.notInLedger).map(([s, n]) => `${s} ${n}`).join(", ") || "nenhuma"}.`);
  out.push(`- Contas a pagar sem fatura: ${r.obligationsWithoutInvoice.count} (${eur(r.obligationsWithoutInvoice.openCents)} em dívida) — no novo Financeiro vão para «A pagar», não para Faturas.`);
  const fixTable = (items: FixItem[]) => ["| Data | Fornecedor | Número | Total | Motivo |", "|---|---|---|---:|---|", ...items.map((i) => `| ${i.date} | ${i.supplier} | ${i.number} | ${eur(i.totalCents)} | ${i.reason} |`)].join("\n");
  out.push("", `## Para corrigir: datas suspeitas (${r.suspiciousDates.length})`, "", r.suspiciousDates.length ? fixTable(r.suspiciousDates) : "Nenhuma.");
  out.push("", `## Para corrigir: por categorizar (${r.toCategorize.length}, ${eur(r.toCategorize.reduce((s, i) => s + i.totalCents, 0))})`, "", r.toCategorize.length ? fixTable(r.toCategorize) : "Nenhuma: todas as faturas estão categorizadas.");
  const mism = r.months.flatMap((m) => m.openMismatches);
  out.push("", "## Diferenças a explicar", "", mism.length ? mism.map((id) => `- fatura ${id}`).join("\n") : "Nenhuma: o valor em dívida é igual fatura a fatura.");
  return out.join("\n") + "\n";
}

const STATE_ORDER: Record<PaymentStateKind, string> = {
  to_pay: "Por pagar",
  overdue: "Em atraso",
  partially_paid: "Parcial",
  paid_pending_bank: "A confirmar no banco",
  paid_confirmed: "Paga ✓",
  paid_off_bank: "Fora do banco",
  paid_compensated: "Compensação",
  paid_historical: "Histórico",
};
