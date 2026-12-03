// pdf-to-img é ESM puro (o Jest corre em CJS); a conversão não é exercida aqui.
jest.mock("pdf-to-img", () => ({ pdf: jest.fn() }));
const mockCreate = jest.fn();
jest.mock("openai", () => ({
  __esModule: true,
  default: class {
    chat = { completions: { create: mockCreate } };
  },
}));

import { OpenAiIdentityReaderAdapter, parseReaderJson, reasonOf } from "../../adapters/out/openai-identity-reader.adapter.js";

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

describe("reasonOf — erro da API → motivo para a pessoa", () => {
  it("separa chave, limite, pedido inválido e falha do serviço", () => {
    expect(reasonOf({ status: 401 })).toBe("auth");
    expect(reasonOf({ status: 403 })).toBe("auth");
    expect(reasonOf({ status: 429 })).toBe("rate_limit");
    expect(reasonOf({ status: 400 })).toBe("unreadable");
    expect(reasonOf({ status: 500 })).toBe("service");
    expect(reasonOf(new Error("rede"))).toBe("service");
  });
});

describe("OpenAiIdentityReaderAdapter.read (API simulada)", () => {
  const jpg = { buffer: Buffer.from("foto"), mimeType: "image/jpeg" };
  const reader = () => new OpenAiIdentityReaderAdapter("sk-test", "gpt-4o");
  beforeEach(() => {
    mockCreate.mockReset();
    jest.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  it("envia a foto com parâmetros aceites por todos os modelos e lê a resposta", async () => {
    mockCreate.mockResolvedValue({ choices: [{ message: { content: '{"documents":[{"kind":"titulo_residencia","nif":"123456789"}]}' } }] });
    const out = await reader().read(jpg);
    expect(out[0]).toMatchObject({ kind: "titulo_residencia", nif: "123456789" });
    const req = mockCreate.mock.calls[0][0];
    expect(req).toMatchObject({ model: "gpt-4o", max_completion_tokens: 2000, response_format: { type: "json_object" } });
    expect(req).not.toHaveProperty("max_tokens");
    expect(req).not.toHaveProperty("temperature");
    expect(req.messages[0].content[1].image_url.url).toMatch(/^data:image\/jpeg;base64,/);
  });

  it("chave recusada → motivo «auth», sem dados pessoais no log", async () => {
    mockCreate.mockRejectedValue(Object.assign(new Error("Incorrect API key"), { status: 401, code: "invalid_api_key" }));
    await expect(reader().read(jpg)).rejects.toMatchObject({ reason: "auth" });
    expect((console.error as jest.Mock).mock.calls[0][0]).toBe('{"event":"identity_documents.read_failed","provider":"openai","stage":"request","status":401,"code":"invalid_api_key"}');
  });

  it("recusa do modelo → motivo «refused»", async () => {
    mockCreate.mockResolvedValue({ choices: [{ message: { content: null, refusal: "I can't help with that." } }] });
    await expect(reader().read(jpg)).rejects.toMatchObject({ reason: "refused" });
  });

  it("resposta que não é JSON → motivo «unreadable»", async () => {
    mockCreate.mockResolvedValue({ choices: [{ message: { content: "não sei" } }] });
    await expect(reader().read(jpg)).rejects.toMatchObject({ reason: "unreadable" });
  });
});
