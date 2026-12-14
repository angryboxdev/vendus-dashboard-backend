import { GeminiExtractionAdapter, GeminiHttpError, INLINE_MAX_BYTES, classifyGeminiFailure } from "../../adapters/out/gemini-extraction.adapter.js";
import { GeminiLineCategoryAdapter } from "../../adapters/out/gemini-line-category.adapter.js";
import { AiReadingFailedError } from "../../domain/errors.js";
import { invoiceAiConfig } from "../../invoice-ai-config.js";

type Call = { url: string; init: RequestInit };

function fakeFetch(respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    const call = { url, init };
    calls.push(call);
    return respond(call);
  }) as unknown as typeof fetch;
  return { fn, calls };
}

const answer = (text: string) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status: 200 });
const body = (c: Call) => JSON.parse(String(c.init.body));

const FATURA = {
  supplierName: "Fornecedor Fictício Lda",
  supplierNif: "500000000",
  invoiceNumber: "FT A/1",
  issueDate: "2026-12-01",
  subtotalWithoutVat: 1000,
  vatAmount: 230,
  totalWithVat: 1230,
  currency: "EUR",
  confidence: 0.9,
  documentType: "invoice",
  lines: [{ description: "Artigo de teste", quantity: 1, unitPriceWithoutVat: 1000, vatRate: 23, totalWithoutVat: 1000, totalWithVat: 1230 }],
  validationIssues: [],
};

describe("GeminiExtractionAdapter (faturas pelo Gemini, 2026-12-14)", () => {
  it("envia a fotografia inline, a chave só no cabeçalho, e devolve o mesmo resultado da OpenAI", async () => {
    const f = fakeFetch(() => answer(JSON.stringify(FATURA)));
    const r = await new GeminiExtractionAdapter("chave-ficticia", "gemini-2.5-flash", undefined, f.fn).extract(Buffer.from("jpg"), "image/jpeg");
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0].url).toContain("/models/gemini-2.5-flash:generateContent");
    expect(f.calls[0].url).not.toContain("chave-ficticia");
    expect((f.calls[0].init.headers as Record<string, string>)["x-goog-api-key"]).toBe("chave-ficticia");
    const parts = body(f.calls[0]).contents[0].parts;
    expect(parts[1].inlineData).toEqual({ mimeType: "image/jpeg", data: Buffer.from("jpg").toString("base64") });
    expect(r.supplierName).toBe("Fornecedor Fictício Lda");
    expect(r.totalWithVat).toBe(1230);
    expect(r.issueDate?.toISOString().slice(0, 10)).toBe("2026-12-01");
    expect(r.lines[0].vatRate).toBe(23);
  });

  it("o PDF vai tal como está (o Gemini lê PDF), sem converter páginas", async () => {
    const f = fakeFetch(() => answer(JSON.stringify(FATURA)));
    const render = jest.fn();
    await new GeminiExtractionAdapter("k", "m", render, f.fn).extract(Buffer.from("%PDF"), "application/pdf");
    expect(render).not.toHaveBeenCalled();
    expect(body(f.calls[0]).contents[0].parts[1].inlineData.mimeType).toBe("application/pdf");
  });

  it("PDF acima do limite inline → imagens das páginas", async () => {
    const f = fakeFetch(() => answer(JSON.stringify(FATURA)));
    const render = jest.fn(async () => [Buffer.from("p1"), Buffer.from("p2")]);
    await new GeminiExtractionAdapter("k", "m", render, f.fn).extract(Buffer.alloc(INLINE_MAX_BYTES + 1), "application/pdf");
    const parts = body(f.calls[0]).contents[0].parts;
    expect(parts.slice(1).map((p: { inlineData: { mimeType: string } }) => p.inlineData.mimeType)).toEqual(["image/png", "image/png"]);
  });

  it("resposta em bloco ```json``` também se lê", async () => {
    const f = fakeFetch(() => answer("```json\n" + JSON.stringify(FATURA) + "\n```"));
    const r = await new GeminiExtractionAdapter("k", "m", undefined, f.fn).extract(Buffer.from("x"), "image/png");
    expect(r.invoiceNumber).toBe("FT A/1");
  });

  it.each([
    [400, '{"error":{"status":"INVALID_ARGUMENT","details":[{"reason":"API_KEY_INVALID"}]}}', "auth", "recusou a chave"],
    [403, '{"error":{"status":"PERMISSION_DENIED"}}', "auth", "recusou a chave"],
    [429, '{"error":{"status":"RESOURCE_EXHAUSTED"}}', "rate_limit", "excesso de pedidos"],
    [500, '{"error":{"status":"INTERNAL"}}', "unavailable", "HTTP 500"],
  ])("HTTP %s → %s (motivo exato, sem rascunho vazio)", async (status, text, reason, msg) => {
    const f = fakeFetch(() => new Response(text, { status }));
    const p = new GeminiExtractionAdapter("k", "m", undefined, f.fn).extract(Buffer.from("x"), "image/jpeg");
    await expect(p).rejects.toBeInstanceOf(AiReadingFailedError);
    await expect(p).rejects.toMatchObject({ reason });
    await expect(p).rejects.toThrow(msg);
  });

  it("documento recusado pelo Gemini → falha com o motivo", async () => {
    const f = fakeFetch(() => new Response(JSON.stringify({ promptFeedback: { blockReason: "OTHER" } }), { status: 200 }));
    await expect(new GeminiExtractionAdapter("k", "m", undefined, f.fn).extract(Buffer.from("x"), "image/jpeg")).rejects.toThrow("recusou o documento (OTHER)");
  });

  it("resposta que não é JSON, ou que não é um objeto → resposta ilegível", async () => {
    for (const text of ["isto não é json", "null", "[]"]) {
      const f = fakeFetch(() => answer(text));
      await expect(new GeminiExtractionAdapter("k", "m", undefined, f.fn).extract(Buffer.from("x"), "image/jpeg")).rejects.toMatchObject({ reason: "unreadable_response" });
    }
  });

  it("tempo esgotado e falta de ligação → motivos próprios", () => {
    const timeout = new Error("t");
    timeout.name = "TimeoutError";
    expect(classifyGeminiFailure(timeout).reason).toBe("timeout");
    expect(classifyGeminiFailure(new TypeError("fetch failed")).message).toContain("sem ligação");
    expect(classifyGeminiFailure(new GeminiHttpError(503, "")).message).toContain("HTTP 503");
  });

  it("formato não suportado → erro", async () => {
    const f = fakeFetch(() => answer("{}"));
    await expect(new GeminiExtractionAdapter("k", "m", undefined, f.fn).extract(Buffer.from("x"), "text/plain")).rejects.toThrow("Unsupported mimeType");
    expect(f.calls).toHaveLength(0);
  });
});

describe("GeminiLineCategoryAdapter", () => {
  const catalog = [
    { id: "cat-a", code: "A", label: "Grupo › Alimentação" },
    { id: "cat-b", code: "B", label: "Grupo › Bebidas" },
  ];

  it("só descrições e catálogo vão para a IA; ids fora do catálogo e linhas não pedidas são descartados", async () => {
    const f = fakeFetch(() =>
      answer(JSON.stringify({ lines: [{ index: 0, categoryId: "cat-a" }, { index: 1, categoryId: "inventado" }, { index: 9, categoryId: "cat-b" }] })),
    );
    const r = await new GeminiLineCategoryAdapter("k", "m", f.fn).suggest(
      [
        { index: 0, description: "Arroz" },
        { index: 1, description: "Água" },
      ],
      catalog,
    );
    expect(r).toEqual([
      { index: 0, categoryId: "cat-a" },
      { index: 1, categoryId: null },
    ]);
    const sent = body(f.calls[0]);
    expect(sent.generationConfig.responseSchema.properties.lines.items.properties.categoryId.enum).toEqual(["cat-a", "cat-b"]);
    expect(JSON.parse(sent.contents[0].parts[0].text)).toEqual([
      { index: 0, description: "Arroz" },
      { index: 1, description: "Água" },
    ]);
  });

  it("sem linhas ou sem catálogo não chama a IA", async () => {
    const f = fakeFetch(() => answer("{}"));
    expect(await new GeminiLineCategoryAdapter("k", "m", f.fn).suggest([], catalog)).toEqual([]);
    expect(f.calls).toHaveLength(0);
  });

  it("erro HTTP → lança (o caso de uso regista aiError e segue sem IA)", async () => {
    const f = fakeFetch(() => new Response("", { status: 500 }));
    await expect(new GeminiLineCategoryAdapter("k", "m", f.fn).suggest([{ index: 0, description: "x" }], catalog)).rejects.toThrow("HTTP 500");
  });
});

describe("invoiceAiConfig (qual IA lê as faturas)", () => {
  it("com GEMINI_API_KEY usa o Gemini (modelo por omissão gemini-2.5-flash)", () => {
    expect(invoiceAiConfig({ GEMINI_API_KEY: "g", OPENAI_API_KEY: "o" })).toEqual({ provider: "gemini", apiKey: "g", model: "gemini-2.5-flash" });
    expect(invoiceAiConfig({ GEMINI_API_KEY: "g", GEMINI_MODEL: "gemini-2.5-pro" }).model).toBe("gemini-2.5-pro");
  });

  it("sem GEMINI_API_KEY fica na OpenAI", () => {
    expect(invoiceAiConfig({ OPENAI_API_KEY: "o" })).toMatchObject({ provider: "openai", apiKey: "o" });
  });

  it("INVOICE_AI_PROVIDER escolhe explicitamente", () => {
    expect(invoiceAiConfig({ INVOICE_AI_PROVIDER: "openai", GEMINI_API_KEY: "g", OPENAI_API_KEY: "o" }).provider).toBe("openai");
    expect(() => invoiceAiConfig({ INVOICE_AI_PROVIDER: "gemini", OPENAI_API_KEY: "o" })).toThrow("GEMINI_API_KEY");
    expect(() => invoiceAiConfig({ INVOICE_AI_PROVIDER: "outra", GEMINI_API_KEY: "g" })).toThrow("INVOICE_AI_PROVIDER inválido");
  });

  it("sem nenhuma chave → erro claro no arranque", () => {
    expect(() => invoiceAiConfig({})).toThrow("GEMINI_API_KEY ou OPENAI_API_KEY");
  });
});
