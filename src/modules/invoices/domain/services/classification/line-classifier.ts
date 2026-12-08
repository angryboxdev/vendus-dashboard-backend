import { KEYWORD_RULES, normalizeDescription, type KeywordRule } from "./keyword-rules.js";

/**
 * Classificação de cada linha real numa subcategoria do catálogo DA ORGANIZAÇÃO
 * (Categoria → Subcategoria). Ordem: tipo da linha (depósito) → decisões já
 * confirmadas para o mesmo fornecedor (código do artigo, depois descrição) →
 * palavras-chave → (IA, fora daqui) → «precisa de atenção». Sempre sugestão
 * com origem e evidência; nunca IDs que não existam no catálogo; sem
 * percentagens de confiança inventadas.
 */

export interface CatalogEntry {
  id: string;
  code: string;
  name: string;
  groupName: string;
  isActive: boolean;
}

/** Linha de uma fatura já confirmada (não rascunho) do mesmo fornecedor. */
export interface ConfirmedLine {
  supplierCode: string | null;
  description: string;
  categoryId: string;
  /**
   * Chave ordenável de quando a classificação vale (o adapter dá a data do documento + entrada). Num
   * histórico em conflito prevalece a mais recente (2026-12-06: corrigir uma vez ensina). Sem ela, o
   * conflito fica por decidir.
   */
  decidedAt?: string | null;
}

export interface LineToClassify {
  index: number;
  kind: "product" | "deposit";
  supplierCode: string | null;
  description: string;
}

export type ClassificationSource =
  | "line_kind"
  | "history_code"
  | "history_description"
  | "keyword"
  | "ai"
  /** Sem regra/histórico/IA: categoria por defeito da ficha do fornecedor. */
  | "supplier_default"
  /** Sem regra/histórico/IA nem categoria do fornecedor: sub-categoria das recorrências deste fornecedor. */
  | "recurrence"
  | "none";

export interface LineClassification {
  index: number;
  categoryId: string | null;
  source: ClassificationSource;
  evidence: string;
  /** Histórico em conflito: não se aplica nada automaticamente (nem IA) — decisão humana. */
  conflict?: true;
}

const DEPOSIT_CODE = "FDR.05";

/**
 * Mapa chave → subcategoria. Unânime → decidida. Em conflito, a decisão mais recente prevalece
 * (`latest`) — o utilizador corrigiu e o sistema aprende; só sem datas (ou empate de datas com
 * categorias diferentes) fica sem decisão.
 */
function decide(entries: [string, string, string | null][]): { decided: Map<string, string>; latest: Set<string>; conflicts: Set<string> } {
  const seen = new Map<string, { cats: Set<string>; at: string | null; cat: string | null; tie: boolean }>();
  for (const [k, cat, at] of entries) {
    const e = seen.get(k) ?? { cats: new Set<string>(), at: null, cat: null, tie: false };
    e.cats.add(cat);
    if (at && (!e.at || at > e.at)) Object.assign(e, { at, cat, tie: false });
    else if (at && at === e.at && cat !== e.cat) e.tie = true;
    seen.set(k, e);
  }
  const decided = new Map<string, string>();
  const latest = new Set<string>();
  const conflicts = new Set<string>();
  for (const [k, e] of seen) {
    if (e.cats.size === 1) decided.set(k, [...e.cats][0]!);
    else if (e.cat && !e.tie) {
      decided.set(k, e.cat);
      latest.add(k);
    } else conflicts.add(k);
  }
  return { decided, latest, conflicts };
}

export function classifyLinesDeterministic(input: {
  lines: LineToClassify[];
  catalog: CatalogEntry[];
  history: ConfirmedLine[];
  rules?: KeywordRule[];
}): LineClassification[] {
  const active = input.catalog.filter((c) => c.isActive);
  const byCode = new Map(active.map((c) => [c.code, c]));
  const activeIds = new Set(active.map((c) => c.id));
  const history = input.history.filter((h) => activeIds.has(h.categoryId));
  const byItem = decide(history.filter((h) => h.supplierCode).map((h) => [h.supplierCode!, h.categoryId, h.decidedAt ?? null]));
  const byDesc = decide(history.map((h) => [normalizeDescription(h.description), h.categoryId, h.decidedAt ?? null]));
  const rules = input.rules ?? KEYWORD_RULES;
  const label = (id: string) => {
    const c = active.find((x) => x.id === id)!;
    return `${c.groupName} › ${c.name}`;
  };

  const perLine = input.lines.map((l): LineClassification => {
    if (l.kind === "deposit" && byCode.has(DEPOSIT_CODE)) {
      return { index: l.index, categoryId: byCode.get(DEPOSIT_CODE)!.id, source: "line_kind", evidence: "Linha de depósito/caução do documento." };
    }
    const notes: string[] = [];
    if (l.supplierCode) {
      const id = byItem.decided.get(l.supplierCode);
      if (id) return { index: l.index, categoryId: id, source: "history_code", evidence: byItem.latest.has(l.supplierCode) ? `Referência ${l.supplierCode}: a classificação mais recente é ${label(id)} (o histórico tem outras).` : `Referência ${l.supplierCode} já classificada como ${label(id)} em faturas confirmadas.` };
      if (byItem.conflicts.has(l.supplierCode)) notes.push(`referência ${l.supplierCode} com classificações diferentes no histórico`);
    }
    const desc = normalizeDescription(l.description);
    const id = byDesc.decided.get(desc);
    if (id) return { index: l.index, categoryId: id, source: "history_description", evidence: byDesc.latest.has(desc) ? `Mesma descrição: a classificação mais recente é ${label(id)} (o histórico tem outras).` : `Mesma descrição já classificada como ${label(id)} em faturas confirmadas.` };
    if (byDesc.conflicts.has(desc)) notes.push("descrição com classificações diferentes no histórico");
    if (!notes.length) {
      for (const r of rules) {
        const cat = byCode.get(r.categoryCode);
        const m = cat ? r.pattern.exec(desc) : null;
        if (cat && m) return { index: l.index, categoryId: cat.id, source: "keyword", evidence: `«${m[0]}» → ${r.label}.` };
      }
    }
    if (notes.length) return { index: l.index, categoryId: null, source: "none", evidence: `Sem decisão: ${notes.join("; ")}.`, conflict: true };
    return { index: l.index, categoryId: null, source: "none", evidence: "Sem regra nem histórico para esta descrição." };
  });

  // Regra de serviço (ex.: eletricidade): uma linha inequívoca classifica as restantes sem decisão do documento.
  const descs = input.lines.map((l) => normalizeDescription(l.description));
  for (const r of rules) {
    const cat = r.wholeDocument ? byCode.get(r.categoryCode) : undefined;
    if (!cat || (r.unlessDocument && descs.some((d) => r.unlessDocument!.test(d)))) continue;
    const hit = input.lines.find((_, i) => r.pattern.test(descs[i]!));
    if (!hit) continue;
    return perLine.map((c) =>
      c.source === "none" && !c.conflict ? { ...c, categoryId: cat.id, source: "keyword", evidence: `Fatura de ${r.label} (linha «${hit.description}») → ${label(cat.id)}.` } : c,
    );
  }
  return perLine;
}
