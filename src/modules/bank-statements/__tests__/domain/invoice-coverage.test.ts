import { describe, it, expect } from "@jest/globals";
import { invoiceCoverage } from "../../domain/services/invoice-coverage.service.js";

describe("invoiceCoverage — quanto do documento os movimentos cobrem", () => {
  it("fatura: nada, parte ou tudo (tolerância de 1 cêntimo)", () => {
    expect(invoiceCoverage(0, 12_300)).toBe("none");
    expect(invoiceCoverage(5_000, 12_300)).toBe("partial");
    expect(invoiceCoverage(12_299, 12_300)).toBe("full");
    expect(invoiceCoverage(12_300, 12_300)).toBe("full");
  });

  it("nota de crédito (total negativo): uma associação parcial não conta como total", () => {
    expect(invoiceCoverage(500, -1_844)).toBe("partial");
    expect(invoiceCoverage(-500, -1_844)).toBe("partial");
    expect(invoiceCoverage(1_844, -1_844)).toBe("full");
    expect(invoiceCoverage(0, -1_844)).toBe("none");
  });
});
