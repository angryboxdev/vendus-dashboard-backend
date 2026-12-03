// pdf-to-img é ESM puro (o Jest corre em CJS); a conversão não é exercida aqui.
jest.mock("pdf-to-img", () => ({ pdf: jest.fn() }));

import { OpenAiIdentityReaderAdapter, parseReaderJson } from "../../adapters/out/openai-identity-reader.adapter.js";

describe("parseReaderJson", () => {
  it("aceita a resposta do modelo (com ou sem bloco ```json) e ignora tipos errados", () => {
    const text = '```json\n{"documents":[{"kind":"passaporte","surname":"GURUNG","givenNames":"RAM","documentNumber":12345,"sex":"m","mrz":["P<NPL",3],"nif":""},{"kind":"carta"}]}\n```';
    expect(parseReaderJson(text)).toEqual([
      { kind: "passaporte", surname: "GURUNG", givenNames: "RAM", documentNumber: "12345", birthDate: null, sex: "M", nationality: null, expiryDate: null, nif: null, niss: null, mrz: ["P<NPL"] },
      { kind: null, surname: null, givenNames: null, documentNumber: null, birthDate: null, sex: null, nationality: null, expiryDate: null, nif: null, niss: null, mrz: null },
    ]);
  });

  it("sem documentos → lista vazia", () => {
    expect(parseReaderJson("{}")).toEqual([]);
  });
});

describe("OpenAiIdentityReaderAdapter", () => {
  it("sem chave fica indisponível", () => {
    expect(new OpenAiIdentityReaderAdapter("", "gpt-4o").available).toBe(false);
    expect(new OpenAiIdentityReaderAdapter("sk-test", "gpt-4o").available).toBe(true);
  });
});
