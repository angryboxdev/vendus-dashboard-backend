import { checkDigit, parseMrz } from "../../domain/services/mrz.js";
import { isValidPtNiss } from "../../domain/services/identity-reading.service.js";
import { kindFromText, looksLikeMrzLine, pickPersonalNumbers, repairMrz } from "../../domain/services/ocr-text.js";

const TODAY = "2026-12-03";
const pad = (s: string, n: number) => (s + "<".repeat(n)).slice(0, n);

/** MRZ TD1 fictícia de um Título de Residência português (código «IR», emissor PRT). */
function trMrz(): string[] {
  const num = "9X1234A56";
  const l1 = pad(`IRPRT${num}${checkDigit(num)}`, 30);
  const head = `950302${checkDigit("950302")}M300101${checkDigit("300101")}BRA${"<".repeat(11)}`;
  const composite = l1.slice(5, 30) + head.slice(0, 7) + head.slice(8, 15) + head.slice(18, 29);
  return [l1, head + String(checkDigit(composite)), pad("DOS<SANTOS<SILVA<<JOAO", 30)];
}

describe("repairMrz — MRZ lida por OCR", () => {
  it("MRZ limpa passa como está", () => {
    expect(repairMrz(trMrz(), TODAY)).toEqual(trMrz());
  });

  it("preenchimento lido como K/L e caracteres a mais no fim são corrigidos", () => {
    const [l1, l2, l3] = trMrz();
    const noisy = [l1!.replace(/<+$/, (m) => m.slice(0, -6) + "K<KLKLKK"), l2!.replace(/<{11}/, "<K<KLLLLKLK"), l3!.replace(/<+$/, (m) => m.slice(0, -4) + "KLKLKK")];
    const fixed = repairMrz(noisy, TODAY)!;
    expect(fixed).toEqual(trMrz());
    expect(parseMrz(fixed, TODAY)!.valid).toBe(true);
  });

  it("dígito composto ilegível («?») é recuperado pelos dígitos de controlo", () => {
    const [l1, l2, l3] = trMrz();
    expect(repairMrz([l1!, l2!.slice(0, -1) + "?", l3!], TODAY)).toEqual(trMrz());
  });

  it("letras confundidas com dígitos nas datas (O→0, I→1)", () => {
    const [l1, l2, l3] = trMrz();
    const noisy = l2!.replace(/^950302/, "95O3O2").replace("300101", "3OOIOI");
    expect(parseMrz(repairMrz([l1!, noisy, l3!], TODAY)!, TODAY)!.valid).toBe(true);
  });

  it("sem linhas suficientes → null", () => {
    expect(repairMrz(["ABC<<DEF"], TODAY)).toBeNull();
  });

  it("reconhece linhas de MRZ", () => {
    expect(looksLikeMrzLine("IRPRT9X1234A560<<<<<<<<<<<<<<<")).toBe(true);
    expect(looksLikeMrzLine("NUMEROS DE IDENTIFICACAO / PERSONAL NUMBERS")).toBe(false);
  });
});

describe("pickPersonalNumbers — NIF e NISS só com dígito de controlo certo", () => {
  it("ignora números que não passam o controlo e escolhe o mais lido", () => {
    expect(isValidPtNiss("12345678902")).toBe(true);
    const r = pickPersonalNumbers(["123456789 12345678902", "123456788 12345678901", "123456789 1234567890"]);
    expect(r).toEqual({ nif: "123456789", niss: "12345678902", nifVotes: 2, nissVotes: 1 });
  });

  it("nada válido → nulls", () => {
    expect(pickPersonalNumbers(["999", "12345"])).toMatchObject({ nif: null, niss: null });
  });
});

describe("kindFromText — tipo pelo texto impresso", () => {
  it("tolera palavras partidas ou coladas pelo OCR e acentos", () => {
    expect(kindFromText("PRT TÍTULO DE RESIDÊNCIA 9X1234A56")).toBe("titulo_residencia");
    expect(kindFromText("TITULO  ... AUTORIZACAODERESIDENCIACPLP")).toBe("titulo_residencia");
    expect(kindFromText("CARTÃO DE CIDADÃO / CITIZEN CARD")).toBe("cartao_cidadao");
    expect(kindFromText("REPUBLICA FEDERATIVA DO BRASIL PASSAPORTE PASSPORT")).toBe("passaporte");
    expect(kindFromText("FATURA SIMPLIFICADA")).toBeNull();
  });
});
