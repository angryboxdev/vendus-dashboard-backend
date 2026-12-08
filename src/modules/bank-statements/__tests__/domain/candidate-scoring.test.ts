import { describe, it, expect } from "@jest/globals";
import { compareCandidates, isStrongSuggestion, rankCandidates, scoreCandidate, supplierNameInDescription } from "../../domain/services/candidate-scoring.service.js";
import { isGenericDescriptionKey } from "../../domain/utils/bank-description.js";

// Dados fictícios.
const base = {
  candidateAmount: 12_345,
  candidateOpenBalance: 12_345,
  candidateDates: ["2026-09-10"],
  candidateName: "Fornecedor Exemplo Lda",
  candidateSupplierId: "sup-1",
  movementAmount: 12_345,
  movementDate: new Date("2026-09-12T00:00:00.000Z"),
  movementDesc: "TRF P/ FORNECEDOR EXEMPLO LDA",
  hintSupplierId: null,
};

describe("supplierNameInDescription", () => {
  it("short brand names count, legal forms don't", () => {
    expect(supplierNameInDescription("EDP SA", "PAGAMENTO EDP SA")).toBe(true);
    expect(supplierNameInDescription("NOS Comunicações SA", "DD NOS COMUNICACOES 0099")).toBe(true);
    expect(supplierNameInDescription("Outra Lda", "TRF P/ EXEMPLO LDA")).toBe(false);
  });

  it("matches whole words only", () => {
    expect(supplierNameInDescription("Meo", "COMPRA MEOWSHOP")).toBe(false);
  });
});

describe("scoreCandidate / isStrongSuggestion", () => {
  it("name + exact amount + close date → strong (≥ 90%)", () => {
    const s = scoreCandidate(base);
    expect(s).toMatchObject({ confidence: 0.95, nameMatched: true, amountMatched: true, rankScore: 0.95, issuedLate: false });
    expect(isStrongSuggestion(s)).toBe(true);
  });

  it("amount and date without the name → not a suggestion", () => {
    const s = scoreCandidate({ ...base, movementDesc: "TRF P/ OUTRA EMPRESA" });
    expect(s.nameMatched).toBe(false);
    expect(isStrongSuggestion(s)).toBe(false);
  });

  it("name but a different amount → not a suggestion", () => {
    const s = scoreCandidate({ ...base, candidateAmount: 12_600, candidateOpenBalance: 12_600 });
    expect(s.amountMatched).toBe(false);
    expect(isStrongSuggestion(s)).toBe(false);
  });

  it("name and amount with a far date still count (80% ≥ 70%)", () => {
    const s = scoreCandidate({ ...base, candidateDates: ["2026-07-01"] });
    expect(s.confidence).toBeCloseTo(0.8);
    expect(isStrongSuggestion(s)).toBe(true);
  });

  it("uses the date closest to the movement (card purchase: issued same day, due 30 days later)", () => {
    const s = scoreCandidate({ ...base, candidateDates: [null, "2026-10-12", "2026-09-12"] });
    expect(s.confidence).toBeCloseTo(0.95);
  });

  it("below 70% is never a suggestion, even with name and amount flags", () => {
    expect(isStrongSuggestion({ confidence: 0.69, nameMatched: true, amountMatched: true })).toBe(false);
  });

  it("learned supplier counts as the name", () => {
    const s = scoreCandidate({ ...base, movementDesc: "TRF 0099 REF X", hintSupplierId: "sup-1", candidateDates: ["2026-08-20"] });
    expect(s.nameMatched).toBe(true);
    expect(s.confidence).toBeCloseTo(1);
    expect(isStrongSuggestion(s)).toBe(true);
  });

  it("open balance within 1 € also counts as the amount (invoice partly paid)", () => {
    const s = scoreCandidate({ ...base, candidateAmount: 20_000, candidateOpenBalance: 12_300 });
    expect(s.amountMatched).toBe(true);
  });
});

describe("precisão (2026-12-06)", () => {
  it("sector words and towns never identify a supplier", () => {
    expect(supplierNameInDescription("Águas e Energia do Porto", "COMPRA MAKRO GAIA PORTO PRT")).toBe(false);
    expect(supplierNameInDescription("Goldenergy Energia", "DD ALFA ENERGIA PT86114298")).toBe(false);
    expect(supplierNameInDescription("Alfa Energia, Lda", "DD ALFA ENERGIA PT86114298")).toBe(true);
  });

  it("rank score is not capped: a learned supplier beats a name-only match at 100%", () => {
    const hinted = scoreCandidate({ ...base, hintSupplierId: "sup-1" });
    const named = scoreCandidate(base);
    expect(hinted.confidence).toBe(1);
    expect(hinted.rankScore).toBeGreaterThan(named.rankScore);
  });

  it("issued more than 1 day after the movement → late, capped below 90%", () => {
    const s = scoreCandidate({ ...base, candidateDates: ["2026-09-20"], issueDate: "2026-09-20" });
    expect(s.issuedLate).toBe(true);
    expect(s.confidence).toBeLessThan(0.9);
    expect(isStrongSuggestion(s)).toBe(true); // continua sugerida — só não é de 1 clique
  });

  it("tie-break: due on the day, then nearest date", () => {
    const onDay = scoreCandidate({ ...base, candidateDates: ["2026-09-12"], dueDate: "2026-09-12" });
    const near = scoreCandidate({ ...base, candidateDates: ["2026-09-10"], dueDate: "2026-09-10" });
    const far = scoreCandidate({ ...base, candidateDates: ["2026-09-07"], dueDate: "2026-09-07" });
    expect([far, near, onDay].sort(compareCandidates)).toEqual([onDay, near, far]);
  });

  it("two strong candidates nothing separates → neither stays ≥ 90%", () => {
    const a = { id: "a", ...scoreCandidate({ ...base, candidateDates: ["2026-09-10"] }) };
    const b = { id: "b", ...scoreCandidate({ ...base, candidateDates: ["2026-09-08"] }) };
    const ranked = rankCandidates([b, a]);
    expect(ranked.map((c) => c.id)).toEqual(["a", "b"]);
    expect(ranked.every((c) => c.confidence < 0.9)).toBe(true);
  });

  it("a candidate due on the movement's day is not ambiguous with another → stays safe", () => {
    const a = { id: "a", ...scoreCandidate({ ...base, candidateDates: ["2026-09-12"], dueDate: "2026-09-12" }) };
    const b = { id: "b", ...scoreCandidate({ ...base, candidateDates: ["2026-09-08"], dueDate: "2026-09-08" }) };
    const [first] = rankCandidates([b, a]);
    expect(first!.id).toBe("a");
    expect(first!.confidence).toBeGreaterThanOrEqual(0.9);
  });

  it("generic bank descriptions don't teach a supplier", () => {
    expect(isGenericDescriptionKey("duc")).toBe(true);
    expect(isGenericDescriptionKey("pagserv instituto nacional")).toBe(true);
    expect(isGenericDescriptionKey("mdb9880 uber eats 83eur")).toBe(false);
    expect(isGenericDescriptionKey("trf dream plus")).toBe(false);
    expect(isGenericDescriptionKey("nos comunicaco pt20100839")).toBe(false);
  });
});
