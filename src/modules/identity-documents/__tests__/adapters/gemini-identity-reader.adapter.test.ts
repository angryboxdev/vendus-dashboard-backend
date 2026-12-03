import { FallbackIdentityReaderAdapter } from "../../adapters/out/fallback-identity-reader.adapter.js";
import { GeminiIdentityReaderAdapter } from "../../adapters/out/gemini-identity-reader.adapter.js";
import type { RawDocumentReading } from "../../domain/entities/identity-document.js";
import { IdentityReadFailedError } from "../../domain/errors.js";
import type { IdentityDocumentReaderPort } from "../../domain/ports/out/identity-documents.ports.js";

const jpg = { buffer: Buffer.from("foto"), mimeType: "image/jpeg" };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const answer = (text: string) => json(200, { candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }] });

describe("GeminiIdentityReaderAdapter", () => {
  beforeEach(() => jest.spyOn(console, "error").mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it("envia o ficheiro inline com a chave só no cabeçalho e lê a resposta JSON", async () => {
    const fetchFn = jest.fn(async () => answer('{"documents":[{"kind":"titulo_residencia","nif":"123456789"}]}'));
    const out = await new GeminiIdentityReaderAdapter("g-key", "gemini-2.5-flash", fetchFn as unknown as typeof fetch).read(jpg);
    expect(out[0]).toMatchObject({ kind: "titulo_residencia", nif: "123456789" });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent");
    expect(url).not.toContain("g-key");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("g-key");
    const body = JSON.parse(String(init.body));
    expect(body.contents[0].parts[1].inlineData).toEqual({ mimeType: "image/jpeg", data: Buffer.from("foto").toString("base64") });
    expect(body.generationConfig.responseMimeType).toBe("application/json");
  });

  it("PDF vai tal como está (o Gemini lê PDF)", async () => {
    const fetchFn = jest.fn(async () => answer('{"documents":[]}'));
    await new GeminiIdentityReaderAdapter("g-key", "m", fetchFn as unknown as typeof fetch).read({ buffer: Buffer.from("%PDF"), mimeType: "application/pdf" });
    const body = JSON.parse(String((fetchFn.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.contents[0].parts[1].inlineData.mimeType).toBe("application/pdf");
  });

  it("erros HTTP e bloqueios viram motivos", async () => {
    const reader = (r: Response) => new GeminiIdentityReaderAdapter("g-key", "m", (async () => r) as unknown as typeof fetch);
    await expect(reader(json(403, {})).read(jpg)).rejects.toMatchObject({ reason: "auth" });
    await expect(reader(json(429, {})).read(jpg)).rejects.toMatchObject({ reason: "rate_limit" });
    await expect(reader(json(200, { promptFeedback: { blockReason: "SAFETY" } })).read(jpg)).rejects.toMatchObject({ reason: "refused" });
    await expect(reader(answer("não é json")).read(jpg)).rejects.toMatchObject({ reason: "unreadable" });
  });

  it("sem chave fica indisponível", () => {
    expect(new GeminiIdentityReaderAdapter("", "m").available).toBe(false);
  });
});

class StubReader implements IdentityDocumentReaderPort {
  calls = 0;
  constructor(
    readonly available: boolean,
    private readonly outcome: RawDocumentReading[] | IdentityReadFailedError,
  ) {}
  async read(): Promise<RawDocumentReading[]> {
    this.calls++;
    if (this.outcome instanceof Error) throw this.outcome;
    return this.outcome;
  }
}

describe("FallbackIdentityReaderAdapter", () => {
  const ok: RawDocumentReading[] = [];

  it("usa o primeiro fornecedor configurado", async () => {
    const a = new StubReader(true, ok);
    const b = new StubReader(true, ok);
    await new FallbackIdentityReaderAdapter([a, b]).read(jpg);
    expect([a.calls, b.calls]).toEqual([1, 0]);
  });

  it("se um falhar (ex.: chave recusada), tenta o seguinte", async () => {
    const a = new StubReader(true, new IdentityReadFailedError("auth"));
    const b = new StubReader(true, ok);
    await expect(new FallbackIdentityReaderAdapter([a, b]).read(jpg)).resolves.toBe(ok);
    expect(b.calls).toBe(1);
  });

  it("salta os que não têm chave; sem nenhum fica indisponível", async () => {
    const a = new StubReader(false, ok);
    const b = new StubReader(true, ok);
    await new FallbackIdentityReaderAdapter([a, b]).read(jpg);
    expect(a.calls).toBe(0);
    expect(new FallbackIdentityReaderAdapter([a]).available).toBe(false);
  });

  it("se todos falharem, fica o erro mais útil: o do ficheiro antes de «chave recusada»", async () => {
    const r = new FallbackIdentityReaderAdapter([new StubReader(true, new IdentityReadFailedError("unreadable")), new StubReader(true, new IdentityReadFailedError("auth"))]);
    await expect(r.read(jpg)).rejects.toMatchObject({ reason: "unreadable" });
    const onlyAuth = new FallbackIdentityReaderAdapter([new StubReader(true, new IdentityReadFailedError("auth"))]);
    await expect(onlyAuth.read(jpg)).rejects.toMatchObject({ reason: "auth" });
  });
});
