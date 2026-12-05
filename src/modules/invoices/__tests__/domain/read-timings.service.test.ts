import { readTimingsText, summarizeReadTimings } from "../../domain/services/read-timings.service.js";
import type { ReadAttemptEntry } from "../../domain/ports/out/read-attempt-log.port.js";

const e = (filename: string, durationMs: number, outcome: ReadAttemptEntry["outcome"], readingSource: ReadAttemptEntry["readingSource"], aiCalls: number | null = null): ReadAttemptEntry => ({
  documentId: filename, attempt: 1, startedAt: new Date("2026-12-05T00:00:00Z"), durationMs, outcome, readingSource, aiCalls, contentType: "application/pdf", sizeBytes: 200 * 1024, filename,
});

describe("relatório dos tempos de leitura", () => {
  const entries = [
    e("qr1.pdf", 1_200, "ready", "deterministic", 0),
    e("qr2.pdf", 2_000, "ready", "deterministic", 0),
    e("qr3.pdf", 3_100, "ready", "deterministic", 0),
    e("ia1.pdf", 14_000, "ready", "ai", 1),
    e("ia2.pdf", 31_000, "ready", "ai", 2),
    e("circular.pdf", 60_000, "timeout", null),
  ];
  it("mediana, 90% e máximo por forma de leitura; resultados; as mais lentas primeiro", () => {
    const r = summarizeReadTimings(entries);
    expect(r.bySource.deterministic).toEqual({ count: 3, medianMs: 2_000, p90Ms: 3_100, maxMs: 3_100 });
    expect(r.bySource.ai).toEqual({ count: 2, medianMs: 14_000, p90Ms: 31_000, maxMs: 31_000 });
    expect(r.outcomes).toEqual({ ready: 5, timeout: 1 });
    expect(r.slowest.map((s) => s.filename).slice(0, 2)).toEqual(["circular.pdf", "ia2.pdf"]);
  });
  it("texto do relatório", () => {
    const txt = readTimingsText("Org teste", 30, summarizeReadTimings(entries));
    expect(txt).toContain("QR / modelo: 3 · mediana 2,0 s · 90% até 3,1 s · máx. 3,1 s");
    expect(txt).toContain("passou do limite 1");
    expect(txt).toContain("60,0 s  passou do limite  —  200 KB  circular.pdf");
  });
});
