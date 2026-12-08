import type { ReadAttemptEntry } from "../ports/out/read-attempt-log.port.js";

/**
 * Relatório dos tempos de leitura da fila (pedido de 2026-12-05): quanto demora, por forma de leitura,
 * e as mais lentas — para perceber o padrão e otimizar. Função pura.
 */

export interface TimingStats {
  count: number;
  medianMs: number;
  p90Ms: number;
  maxMs: number;
}

export interface ReadTimingsReport {
  /** Leituras com resultado (lida, duplicada, não é fatura), por forma de leitura. */
  bySource: Record<"deterministic" | "ai" | "unknown", TimingStats | null>;
  outcomes: Record<string, number>;
  /** As 10 mais lentas (de qualquer resultado). */
  slowest: Array<Pick<ReadAttemptEntry, "filename" | "durationMs" | "outcome" | "readingSource" | "aiCalls" | "sizeBytes" | "startedAt">>;
}

function stats(ms: number[]): TimingStats | null {
  if (ms.length === 0) return null;
  const s = [...ms].sort((a, b) => a - b);
  const at = (q: number) => s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)]!;
  return { count: s.length, medianMs: at(0.5), p90Ms: at(0.9), maxMs: s[s.length - 1]! };
}

export function summarizeReadTimings(entries: readonly ReadAttemptEntry[]): ReadTimingsReport {
  const outcomes: Record<string, number> = {};
  for (const e of entries) outcomes[e.outcome] = (outcomes[e.outcome] ?? 0) + 1;
  const finished = entries.filter((e) => e.outcome === "ready" || e.outcome === "duplicate" || e.outcome === "not_invoice");
  const of = (src: "deterministic" | "ai" | null) => finished.filter((e) => e.readingSource === src).map((e) => e.durationMs);
  return {
    bySource: { deterministic: stats(of("deterministic")), ai: stats(of("ai")), unknown: stats(of(null)) },
    outcomes,
    slowest: [...entries].sort((a, b) => b.durationMs - a.durationMs).slice(0, 10).map(({ filename, durationMs, outcome, readingSource, aiCalls, sizeBytes, startedAt }) => ({ filename, durationMs, outcome, readingSource, aiCalls, sizeBytes, startedAt })),
  };
}

const sec = (ms: number) => `${(ms / 1000).toFixed(1).replace(".", ",")} s`;
const SOURCE_LABEL = { deterministic: "QR / modelo", ai: "IA", unknown: "sem leitura (duplicado/recusado antes de ler)" } as const;
const OUTCOME_LABEL: Record<string, string> = { ready: "lida", duplicate: "duplicada", not_invoice: "não é fatura", retry_later: "tentar mais tarde", timeout: "passou do limite", error: "erro" };

export function readTimingsText(orgName: string, days: number, r: ReadTimingsReport): string {
  const lines = [`Tempos de leitura — ${orgName} — últimos ${days} dias`, ""];
  for (const k of ["deterministic", "ai", "unknown"] as const) {
    const s = r.bySource[k];
    lines.push(s ? `${SOURCE_LABEL[k]}: ${s.count} · mediana ${sec(s.medianMs)} · 90% até ${sec(s.p90Ms)} · máx. ${sec(s.maxMs)}` : `${SOURCE_LABEL[k]}: —`);
  }
  lines.push("", `Resultados: ${Object.entries(r.outcomes).map(([k, n]) => `${OUTCOME_LABEL[k] ?? k} ${n}`).join(" · ") || "—"}`, "", "Mais lentas:");
  for (const e of r.slowest) lines.push(`  ${sec(e.durationMs)}  ${OUTCOME_LABEL[e.outcome] ?? e.outcome}  ${e.readingSource ?? "—"}${e.aiCalls ? ` (${e.aiCalls} IA)` : ""}  ${Math.round(e.sizeBytes / 1024)} KB  ${e.filename}`);
  return lines.join("\n");
}
