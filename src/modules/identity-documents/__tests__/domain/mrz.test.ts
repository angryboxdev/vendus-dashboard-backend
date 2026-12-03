import { checkDigit, mrzDate, parseMrz } from "../../domain/services/mrz.js";
import { buildTd3 } from "../fakes/mrz-builder.js";

const TODAY = "2026-12-03";

// Espécimes do ICAO Doc 9303 (Utopia, «Anna Maria Eriksson»).
const TD3 = ["P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<", "L898902C36UTO7408122F1204159ZE184226B<<<<<10"];
const TD1 = ["I<UTOD231458907<<<<<<<<<<<<<<<", "7408122F1204159UTO<<<<<<<<<<<6", "ERIKSSON<<ANNA<MARIA<<<<<<<<<<"];

describe("checkDigit (ICAO 9303, pesos 7-3-1)", () => {
  it("confere com os espécimes oficiais", () => {
    expect(checkDigit("L898902C3")).toBe(6);
    expect(checkDigit("740812")).toBe(2);
    expect(checkDigit("120415")).toBe(9);
    expect(checkDigit("D23145890")).toBe(7);
  });
  it("recusa caracteres fora do alfabeto da MRZ", () => {
    expect(checkDigit("AB-1")).toBeNull();
  });
});

describe("parseMrz", () => {
  it("lê o passaporte (TD3) e confere todos os dígitos", () => {
    const m = parseMrz(TD3, TODAY)!;
    expect(m).toMatchObject({
      format: "TD3",
      documentCode: "P",
      documentNumber: "L898902C3",
      surname: "ERIKSSON",
      givenNames: "ANNA MARIA",
      birthDate: "1974-08-12",
      sex: "F",
      expiryDate: "2012-04-15",
      nationality: null, // UTO não é um país real
      valid: true,
    });
  });

  it("lê o cartão (TD1) e confere todos os dígitos", () => {
    const m = parseMrz(TD1, TODAY)!;
    expect(m).toMatchObject({ format: "TD1", documentCode: "I", documentNumber: "D23145890", surname: "ERIKSSON", givenNames: "ANNA MARIA", birthDate: "1974-08-12", sex: "F", valid: true });
  });

  it("um dígito trocado pela leitura invalida a MRZ", () => {
    const bad = [TD3[0]!, TD3[1]!.replace("L898902C3", "L898902C8")];
    expect(parseMrz(bad, TODAY)!.valid).toBe(false);
  });

  it("aceita espaços e «‹» na transcrição", () => {
    const spaced = TD3.map((l) => l.replace(/</g, "‹").replace(/(.{11})/g, "$1 "));
    expect(parseMrz(spaced, TODAY)!.valid).toBe(true);
  });

  it("número com mais de 9 caracteres continua nos dados opcionais (TD1)", () => {
    const number = "123456789ZZ1";
    const head = number.slice(0, 9);
    const rest = number.slice(9) + String(checkDigit(number));
    const l1 = (`I<PRT${head}<${rest}` + "<".repeat(30)).slice(0, 30);
    const birth = "900115";
    const expiry = "310101";
    const l2noComposite = `${birth}${checkDigit(birth)}M${expiry}${checkDigit(expiry)}PRT${"<".repeat(11)}`;
    const composite = l1.slice(5, 30) + l2noComposite.slice(0, 7) + l2noComposite.slice(8, 15) + l2noComposite.slice(18, 29);
    const l2 = l2noComposite + String(checkDigit(composite));
    const l3 = ("SILVA<<JOAO<PEDRO" + "<".repeat(30)).slice(0, 30);
    const m = parseMrz([l1, l2, l3], TODAY)!;
    expect(m).toMatchObject({ documentNumber: "123456789ZZ1", nationality: "PT", sex: "M", birthDate: "1990-01-15", expiryDate: "2031-01-01", valid: true });
  });

  it("formato desconhecido → null", () => {
    expect(parseMrz(["ABC", "DEF"], TODAY)).toBeNull();
    expect(parseMrz(null, TODAY)).toBeNull();
  });

  it("a MRZ sintética de teste confere", () => {
    expect(parseMrz(buildTd3({ surname: "GURUNG", given: "RAM", number: "PA1234567", nationality: "NPL", birth: "950302", sex: "M", expiry: "300101" }), TODAY)!.valid).toBe(true);
  });
});

describe("mrzDate", () => {
  it("nascimento nunca fica no futuro (século anterior)", () => {
    expect(mrzDate("740812", "birth", TODAY)).toBe("1974-08-12");
    expect(mrzDate("050101", "birth", TODAY)).toBe("2005-01-01");
    expect(mrzDate("271231", "birth", TODAY)).toBe("1927-12-31");
  });
  it("validade fica sempre em 20YY", () => {
    expect(mrzDate("310101", "expiry", TODAY)).toBe("2031-01-01");
  });
  it("data impossível → null", () => {
    expect(mrzDate("741312", "birth", TODAY)).toBeNull();
  });
});
