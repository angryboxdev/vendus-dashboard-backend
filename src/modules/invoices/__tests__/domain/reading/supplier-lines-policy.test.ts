import { supplierNeedsLines } from "../../../domain/services/reading/supplier-lines-policy.js";

const inv = (...categoryIds: string[]) => ({ categoryIds });

describe("supplierNeedsLines — as linhas fazem falta? (2026-12-06)", () => {
  it("fornecedor novo ou com pouco histórico → sim (aprender)", () => {
    expect(supplierNeedsLines([])).toBe(true);
    expect(supplierNeedsLines([inv("luz"), inv("luz")])).toBe(true);
  });

  it("sempre a mesma categoria → não (fica a aprendida, sem IA)", () => {
    expect(supplierNeedsLines([inv("luz"), inv("luz"), inv("luz")])).toBe(false);
  });

  it("faturas mistas → sim", () => {
    expect(supplierNeedsLines([inv("ingredientes", "limpeza"), inv("ingredientes"), inv("ingredientes")])).toBe(true);
  });

  it("categoria que muda de fatura para fatura → sim", () => {
    expect(supplierNeedsLines([inv("energia"), inv("agua"), inv("energia")])).toBe(true);
  });

  it("faturas sem categoria nenhuma → sim (não há o que aprender)", () => {
    expect(supplierNeedsLines([inv(), inv(), inv()])).toBe(true);
  });
});
