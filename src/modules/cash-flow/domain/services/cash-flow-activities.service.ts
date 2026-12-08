import type {
  ActivityAmounts,
  BankCredit,
  BankDebit,
  CashActivity,
  CashFlowActivityDay,
  CashFlowFlows,
  CashFlowToClassify,
  CashFlowLine,
  CostCenterCatalog,
  CountedActivity,
  ExpenseSources,
  PassThroughCandidate,
  UnclassifiedMovement,
} from "../entities/cash-flow.js";
import { daysBetween } from "./cash-flow-period.js";
import { categorizeDebit } from "./expense-categorizer.service.js";
import { isRefund, refundAsDebit } from "./refunds.js";

/**
 * Fluxo de caixa por atividade (V2, 2026-12-08 — `.scratch/fluxo-caixa-v2/spec.md` do backend): cada
 * movimento (ou cada parte dele, numa prestação de empréstimo ou fatura repartida) vai para uma só
 * atividade, pela categoria e pela justificação que o utilizador lhe deu na conciliação.
 */

/** Categoria das passagens (dinheiro que só atravessa a conta), no grupo «Fora da DRE». */
export const PASS_THROUGH_CATEGORY_NAME = "Passagens (entra e sai)";
const OUT_OF_DRE_GROUP_CODE = "FDR";
const CAPEX_GROUP_CODE = "CAP";
/** Estados da conciliação já resolvidos (uma transferência resolvida sem categoria conta como operação). */
const RESOLVED_STATUSES = new Set(["conciliado_com_fatura", "conciliado_sem_fatura", "justificado", "ignorado_com_motivo"]);
/** Tipos do banco que, sem categoria, são dinheiro por explicar (e não uma despesa ou venda reconhecível). */
const UNEXPLAINED_IN = new Set(["transfer_in", "to_review"]);
const UNEXPLAINED_OUT = new Set(["transfer_out", "to_review"]);
/** Diferença máxima, em dias, entre a entrada e a saída de uma passagem. */
const PASS_THROUGH_MAX_DAYS = 7;
const UNCLASSIFIED_LIST_SIZE = 8;

const PLATFORM_LABELS: Record<string, string> = { uber_eats: "Uber Eats", glovo: "Glovo", bolt_food: "Bolt Food" };

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
export const isPassThroughCategoryName = (name: string | null | undefined): boolean => !!name && norm(name) === norm(PASS_THROUGH_CATEGORY_NAME);

export interface WindowMovements {
  debits: BankDebit[];
  credits: BankCredit[];
}

/** Uma parte de um movimento já com a atividade e a linha onde entra. */
interface Part {
  movementId: string;
  direction: "in" | "out";
  date: string;
  activity: CashActivity;
  key: string;
  label: string | null;
  kind: string | null;
  groupId: string | null;
  code: string | null;
  amountCents: number;
  /** Descrição do extrato (listas de por classificar e passagens). */
  text: string;
}

function catalogIndex(catalog: CostCenterCatalog) {
  const groups = new Map(catalog.groups.map((g) => [g.id, g]));
  const categories = new Map(catalog.categories.map((c) => [c.id, c]));
  return { groups, categories };
}
type CatalogIndex = ReturnType<typeof catalogIndex>;

/** Atividade de uma categoria (ou só de um grupo). `null` = sem categoria conhecida. */
export function activityOfCategory(groupId: string | null, categoryId: string | null, idx: CatalogIndex): CashActivity | null {
  const category = categoryId ? idx.categories.get(categoryId) : undefined;
  const group = idx.groups.get(category?.groupId ?? groupId ?? "");
  if (!category && !group) return null;
  if (category && isPassThroughCategoryName(category.name)) return "pass_through";
  if (group?.code === CAPEX_GROUP_CODE || category?.financialType === "capex") return "investing";
  if (group?.code !== OUT_OF_DRE_GROUP_CODE) return "operating";
  switch (category?.financialType) {
    case "internal_transfer":
      return "internal";
    case "fiscal":
      return "operating"; // IVA pago/recebido: é da operação
    case "transitory":
      return "investing"; // cauções e adiantamentos
    default:
      return "financing"; // empréstimos (financial), sócios (off_dre) e o resto fora da DRE
  }
}

function lineOf(activity: CashActivity, groupId: string | null, categoryId: string | null, idx: CatalogIndex): Pick<Part, "key" | "label" | "groupId" | "code"> {
  const category = categoryId ? idx.categories.get(categoryId) : undefined;
  const group = idx.groups.get(category?.groupId ?? groupId ?? "");
  // Operação por grupo (como na página anterior); fora da operação por categoria (sócios ≠ empréstimo).
  if (activity === "operating" || !category) return { key: `g:${group?.id ?? "none"}`, label: group?.name ?? null, groupId: group?.id ?? null, code: group?.code ?? null };
  return { key: `c:${category.id}`, label: category.name, groupId: group?.id ?? null, code: category.code };
}

function debitParts(d: BankDebit, sources: ExpenseSources, idx: CatalogIndex, catalog: CostCenterCatalog): Part[] {
  const text = d.text ?? d.label ?? "";
  const base = { movementId: d.id, direction: "out" as const, date: d.date, kind: d.kind, text };
  if (d.reconciliationStatus === "transferencia_interna" || d.justificationType === "transferencia_interna" || d.kind === "internal_transfer") return [];
  if (d.justificationType === "emprestimo_financiamento" && !sources.loanSplits?.has(d.id)) {
    return [{ ...base, activity: "financing", key: "k:loan_out", label: "Empréstimos (capital)", groupId: null, code: null, amountCents: d.amountCents }];
  }
  return categorizeDebit(d, sources, catalog)
    .filter((s) => s.amountCents !== 0)
    .map((s) => {
      const activity = activityOfCategory(s.groupId, s.categoryId, idx);
      if (activity) return { ...base, activity, ...lineOf(activity, s.groupId, s.categoryId, idx), amountCents: s.amountCents };
      // Sem categoria: uma transferência por resolver é dinheiro por explicar; o resto é despesa pelo tipo do banco.
      const unexplained = UNEXPLAINED_OUT.has(d.kind) && !RESOLVED_STATUSES.has(d.reconciliationStatus) && d.links.length === 0;
      return {
        ...base,
        activity: unexplained ? ("unclassified" as const) : ("operating" as const),
        key: `k:${d.kind}`,
        label: null,
        groupId: null,
        code: null,
        amountCents: s.amountCents,
      };
    });
}

function creditParts(c: BankCredit, sources: ExpenseSources, idx: CatalogIndex, catalog: CostCenterCatalog): Part[] {
  const text = c.text ?? c.label ?? "";
  if (c.reconciliationStatus === "transferencia_interna" || c.justificationType === "transferencia_interna" || c.kind === "internal_transfer") return [];
  // Devolução: abate à saída da sua categoria (valor negativo), como na página anterior.
  if (isRefund(c)) return debitParts(refundAsDebit(c), sources, idx, catalog).map((p) => ({ ...p, amountCents: -p.amountCents, text }));
  const base = { movementId: c.id, direction: "in" as const, date: c.date, kind: c.kind, amountCents: c.amountCents, text };
  if (c.justificationType === "emprestimo_financiamento") return [{ ...base, activity: "financing", key: "k:loan_in", label: "Empréstimo recebido", groupId: null, code: null }];
  const categorized = activityOfCategory(c.groupId ?? null, c.categoryId ?? null, idx);
  if (categorized === "internal") return [];
  if (categorized) return [{ ...base, activity: categorized, ...lineOf(categorized, c.groupId ?? null, c.categoryId ?? null, idx) }];
  if (c.platform) return [{ ...base, activity: "operating", key: `p:${c.platform}`, label: PLATFORM_LABELS[c.platform] ?? c.platform, groupId: null, code: null }];
  if (c.restaurantSale === "card") return [{ ...base, activity: "operating", key: "r:card", label: "Terminal de pagamento (TPA)", groupId: null, code: null }];
  if (c.restaurantSale === "cash") return [{ ...base, activity: "operating", key: "r:cash", label: "Depósitos de numerário", groupId: null, code: null }];
  if (c.onlineSale) return [{ ...base, activity: "operating", key: "r:online", label: "Vendas online (site)", groupId: null, code: null }];
  const unexplained = UNEXPLAINED_IN.has(c.kind);
  return [{ ...base, activity: unexplained ? "unclassified" : "operating", key: `k:${c.kind}`, label: null, groupId: null, code: null }];
}

export function classifyWindow(w: WindowMovements, sources: ExpenseSources, catalog: CostCenterCatalog): Part[] {
  const idx = catalogIndex(catalog);
  return [...w.credits.flatMap((c) => creditParts(c, sources, idx, catalog)), ...w.debits.flatMap((d) => debitParts(d, sources, idx, catalog))];
}

const counted = (a: CashActivity): a is CountedActivity => a === "operating" || a === "investing" || a === "financing" || a === "unclassified";
const zero = (): ActivityAmounts => ({ operating: 0, investing: 0, financing: 0, unclassified: 0 });

function lines(current: Part[], previous: Part[]): CashFlowLine[] {
  const byKey = new Map<string, CashFlowLine>();
  const add = (parts: Part[], field: "amountCents" | "previousAmountCents") => {
    for (const p of parts) {
      if (!counted(p.activity)) continue;
      const key = `${p.direction}:${p.activity}:${p.key}`;
      let line = byKey.get(key);
      if (!line) {
        line = { key, direction: p.direction, activity: p.activity, label: p.label, kind: p.label ? null : p.kind, groupId: p.groupId, code: p.code, amountCents: 0, previousAmountCents: 0, count: 0 };
        byKey.set(key, line);
      }
      line[field] += p.amountCents;
      if (field === "amountCents") line.count += 1;
    }
  };
  add(current, "amountCents");
  add(previous, "previousAmountCents");
  return [...byKey.values()].filter((l) => l.amountCents !== 0).sort((a, b) => b.amountCents - a.amountCents);
}

function days(from: string, to: string, parts: Part[]): CashFlowActivityDay[] {
  const byDay = new Map(daysBetween(from, to).map((date) => [date, { date, inflow: zero(), outflow: zero() }]));
  for (const p of parts) {
    const day = byDay.get(p.date);
    if (!day || !counted(p.activity)) continue;
    // Devoluções (negativas) reduzem as saídas do dia.
    (p.direction === "in" ? day.inflow : day.outflow)[p.activity] += p.amountCents;
  }
  return [...byDay.values()];
}

const dayDiff = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

/**
 * Passagens prováveis: uma entrada e uma saída POR CLASSIFICAR com o mesmo valor, até 7 dias de diferença
 * (em qualquer ordem). Cada movimento entra num só par; as maiores primeiro, e a saída mais próxima.
 */
export function passThroughCandidates(parts: Part[]): PassThroughCandidate[] {
  const ins = parts.filter((p) => p.activity === "unclassified" && p.direction === "in").sort((a, b) => b.amountCents - a.amountCents);
  const outs = parts.filter((p) => p.activity === "unclassified" && p.direction === "out");
  const used = new Set<string>();
  const out: PassThroughCandidate[] = [];
  for (const i of ins) {
    const match = outs
      .filter((o) => !used.has(o.movementId) && o.amountCents === i.amountCents && dayDiff(o.date, i.date) <= PASS_THROUGH_MAX_DAYS)
      .sort((a, b) => dayDiff(a.date, i.date) - dayDiff(b.date, i.date))[0];
    if (!match) continue;
    used.add(match.movementId);
    out.push({ creditId: i.movementId, debitId: match.movementId, amountCents: i.amountCents, creditDate: i.date, debitDate: match.date, creditLabel: i.text, debitLabel: match.text });
  }
  return out;
}

export interface BuildFlowsInput {
  from: string;
  to: string;
  current: WindowMovements;
  previous: WindowMovements;
  sources: ExpenseSources;
  catalog: CostCenterCatalog;
}

/** O bloco `flows` do relatório (sem os saldos, que vêm de outra porta, e sem descritivos). */
export function buildCashFlowFlows(input: BuildFlowsInput): Omit<CashFlowFlows, "balances"> {
  const current = classifyWindow(input.current, input.sources, input.catalog);
  const previous = classifyWindow(input.previous, input.sources, input.catalog);
  return {
    lines: lines(current, previous),
    days: days(input.from, input.to, current),
    passThrough: {
      candidateCount: passThroughCandidates(current).length,
      // Cada passagem confirmada tem entrada e saída: conta-se o valor uma vez (a entrada).
      confirmedCents: current.filter((p) => p.activity === "pass_through" && p.direction === "in").reduce((a, p) => a + p.amountCents, 0),
    },
  };
}

/** Por classificar no período, com os descritivos: os maiores movimentos e as passagens prováveis. */
export function buildToClassify(w: WindowMovements, sources: ExpenseSources, catalog: CostCenterCatalog): CashFlowToClassify {
  const parts = classifyWindow(w, sources, catalog);
  return {
    unclassified: parts
      .filter((p) => p.activity === "unclassified")
      .sort((a, b) => b.amountCents - a.amountCents)
      .slice(0, UNCLASSIFIED_LIST_SIZE)
      .map((p) => ({ id: p.movementId, direction: p.direction, date: p.date, amountCents: p.amountCents, label: p.text })),
    passThroughCandidates: passThroughCandidates(parts),
  };
}
