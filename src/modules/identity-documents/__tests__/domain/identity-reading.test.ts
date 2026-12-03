import type { RawDocumentReading } from "../../domain/entities/identity-document.js";
import { toAlpha2 } from "../../domain/services/country-codes.js";
import { isValidPtNif, mergeReadings, normalizeReading, titleCaseName } from "../../domain/services/identity-reading.service.js";
import { buildTd3 } from "../fakes/mrz-builder.js";

const TODAY = "2026-12-03";
const raw = (o: Partial<RawDocumentReading>): RawDocumentReading => ({
  kind: null,
  givenNames: null,
  surname: null,
  documentNumber: null,
  birthDate: null,
  sex: null,
  nationality: null,
  expiryDate: null,
  nif: null,
  niss: null,
  mrz: null,
  ...o,
});
const file = (index: number) => ({ index, name: `doc${index}.pdf` });

describe("titleCaseName", () => {
  it("põe maiúscula inicial, mantém acentos e partículas em minúsculas", () => {
    expect(titleCaseName("JOÃO DA SILVA DOS SANTOS")).toBe("João da Silva dos Santos");
    expect(titleCaseName("MARIA-JOSÉ D'ÁVILA")).toBe("Maria-José D'Ávila");
    expect(titleCaseName("DE SOUSA")).toBe("de Sousa");
    expect(titleCaseName("DA")).toBe("Da");
    expect(titleCaseName("  ")).toBeNull();
  });
});

describe("isValidPtNif", () => {
  it("confere o dígito de controlo", () => {
    expect(isValidPtNif("123456789")).toBe(true);
    expect(isValidPtNif("123456788")).toBe(false);
    expect(isValidPtNif("12345678")).toBe(false);
  });
});

describe("toAlpha2", () => {
  it("converte alfa-3 da MRZ e os códigos próprios da ICAO", () => {
    expect(toAlpha2("PRT")).toBe("PT");
    expect(toAlpha2("NPL")).toBe("NP");
    expect(toAlpha2("D<<")).toBe("DE");
    expect(toAlpha2("GBD")).toBe("GB");
    expect(toAlpha2("br")).toBe("BR");
    expect(toAlpha2("XXA")).toBeNull();
  });
});

describe("normalizeReading", () => {
  it("normaliza a zona visual do Cartão de Cidadão (NIF e NISS do verso)", () => {
    const d = normalizeReading(
      raw({ kind: "cartao_cidadao", givenNames: "JOÃO PEDRO", surname: "DA SILVA", documentNumber: "12345678 9 ZZ1", birthDate: "1990-01-15", sex: "M", nationality: "PRT", expiryDate: "2031-01-01", nif: "123 456 789", niss: "12345678901" }),
      file(0),
      TODAY,
    );
    expect(d.fields).toEqual({ firstName: "João Pedro", lastName: "da Silva", documentNumber: "123456789ZZ1", birthDate: "1990-01-15", sex: "M", nationality: "PT", expiryDate: "2031-01-01", nif: "123456789", niss: "12345678901" });
    expect(d.warnings).toEqual([]);
  });

  it("NIF e NISS inválidos não são sugeridos, ficam em aviso", () => {
    const d = normalizeReading(raw({ kind: "cartao_cidadao", nif: "123456788", niss: "123" }), file(0), TODAY);
    expect(d.fields.nif).toBeNull();
    expect(d.fields.niss).toBeNull();
    expect(d.warnings).toHaveLength(2);
  });

  it("MRZ verificada corrige número e datas lidos na zona visual", () => {
    const mrz = buildTd3({ surname: "GURUNG", given: "RAM BAHADUR", number: "PA1234567", nationality: "NPL", birth: "950302", sex: "M", expiry: "300101" });
    const d = normalizeReading(raw({ kind: "passaporte", givenNames: "RAM BAHADUR", surname: "GURUNG", documentNumber: "PA1234561", birthDate: "1995-03-02", mrz }), file(0), TODAY);
    expect(d.mrzVerified).toBe(true);
    expect(d.fields).toMatchObject({ documentNumber: "PA1234567", nationality: "NP", sex: "M", expiryDate: "2030-01-01" });
    expect(d.warnings).toEqual(["Número do documento corrigido pela zona de leitura ótica."]);
  });

  it("MRZ que não confere não corrige nada e avisa", () => {
    const mrz = buildTd3({ surname: "GURUNG", given: "RAM", number: "PA1234567", nationality: "NPL", birth: "950302", sex: "M", expiry: "300101" });
    mrz[1] = mrz[1]!.replace("PA1234567", "PA1234568");
    const d = normalizeReading(raw({ kind: "passaporte", documentNumber: "PA1234561", mrz }), file(0), TODAY);
    expect(d.mrzVerified).toBe(false);
    expect(d.fields.documentNumber).toBe("PA1234561");
    expect(d.warnings[0]).toMatch(/não confere/);
  });

  it("nome da MRZ diferente do impresso → aviso", () => {
    const mrz = buildTd3({ surname: "GURUNG", given: "RAM", number: "PA1234567", nationality: "NPL", birth: "950302", sex: "M", expiry: "300101" });
    const d = normalizeReading(raw({ kind: "passaporte", givenNames: "SITA", surname: "THAPA", mrz }), file(0), TODAY);
    expect(d.warnings).toContain("O nome lido não confere com a zona de leitura ótica — confirme-o.");
  });

  it("sem nome visual usa o da MRZ (sem acentos)", () => {
    const mrz = buildTd3({ surname: "GURUNG", given: "RAM", number: "PA1234567", nationality: "NPL", birth: "950302", sex: "M", expiry: "300101" });
    const d = normalizeReading(raw({ kind: "passaporte", mrz }), file(0), TODAY);
    expect(d.fields).toMatchObject({ firstName: "Ram", lastName: "Gurung", birthDate: "1995-03-02" });
  });

  it("documento caducado e tipo desconhecido ficam em aviso", () => {
    const d = normalizeReading(raw({ expiryDate: "2025-06-30" }), file(0), TODAY);
    expect(d.warnings).toEqual(["Documento caducado desde 30/06/2025.", "Não parece um Cartão de Cidadão, Título de Residência ou Passaporte."]);
  });

  it("datas inválidas ou futuras não são sugeridas", () => {
    const d = normalizeReading(raw({ kind: "passaporte", birthDate: "2030-01-01", expiryDate: "2031-02-30" }), file(0), TODAY);
    expect(d.fields.birthDate).toBeNull();
    expect(d.fields.expiryDate).toBeNull();
  });
});

describe("mergeReadings — vários documentos de uma vez", () => {
  const passport = () =>
    normalizeReading(
      raw({ kind: "passaporte", givenNames: "RAM", surname: "GURUNG", mrz: buildTd3({ surname: "GURUNG", given: "RAM", number: "PA1234567", nationality: "NPL", birth: "950302", sex: "M", expiry: "300101" }) }),
      file(0),
      TODAY,
    );
  const residence = (o: Partial<RawDocumentReading> = {}) =>
    normalizeReading(raw({ kind: "titulo_residencia", givenNames: "RAM", surname: "GURUNG", documentNumber: "Z1234567", birthDate: "1995-03-02", nationality: "NPL", expiryDate: "2027-05-01", ...o }), file(1), TODAY);

  it("passaporte + título: dados pessoais da MRZ, número de identificação do TR, sem conflitos", () => {
    const r = mergeReadings([passport(), residence()]);
    expect(r.suggested).toEqual({ firstName: "Ram", lastName: "Gurung", birthDate: "1995-03-02", gender: "M", nationality: "NP", idCardNumber: "Z1234567" });
    expect(r.sources.idCardNumber).toMatchObject({ kind: "titulo_residencia", fileIndex: 1 });
    expect(r.sources.birthDate).toMatchObject({ kind: "passaporte" });
    expect(r.conflicts).toEqual([]);
  });

  it("valores diferentes entre documentos ficam como conflito, com a sugestão do mais fiável", () => {
    const r = mergeReadings([passport(), residence({ birthDate: "1995-02-03" })]);
    expect(r.suggested.birthDate).toBe("1995-03-02");
    expect(r.conflicts).toEqual([
      {
        field: "birthDate",
        chosen: "1995-03-02",
        options: [
          { value: "1995-03-02", fileIndex: 0, kind: "passaporte" },
          { value: "1995-02-03", fileIndex: 1, kind: "titulo_residencia" },
        ],
      },
    ]);
  });

  it("acentos/maiúsculas diferentes no nome não são conflito", () => {
    const cc = normalizeReading(raw({ kind: "cartao_cidadao", givenNames: "JOÃO", surname: "SILVA" }), file(0), TODAY);
    const other = normalizeReading(raw({ kind: "passaporte", givenNames: "JOAO", surname: "SILVA" }), file(1), TODAY);
    const r = mergeReadings([other, cc]);
    expect(r.conflicts).toEqual([]);
    expect(r.suggested.firstName).toBe("João");
  });

  it("documento desconhecido não dá número de identificação", () => {
    const unknown = normalizeReading(raw({ documentNumber: "AB12345" }), file(0), TODAY);
    expect(mergeReadings([unknown]).suggested.idCardNumber).toBeUndefined();
  });
});
