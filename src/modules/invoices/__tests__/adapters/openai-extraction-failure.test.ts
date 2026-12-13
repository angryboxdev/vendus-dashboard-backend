// O conversor de PDF é ESM e não interessa aqui (só imagens).
jest.mock("pdf-to-img", () => ({ pdf: jest.fn() }));
import OpenAI from "openai";
import { classifyAiFailure, OpenAiExtractionAdapter } from "../../adapters/out/openai-extraction.adapter.js";
import { AiReadingFailedError } from "../../domain/errors.js";

const h = new Headers();

describe("motivo exato da falha da IA (2026-12-13)", () => {
  it.each([
    [new OpenAI.AuthenticationError(401, { message: "Incorrect API key" }, "401", h), "auth", "recusou a chave"],
    [new OpenAI.PermissionDeniedError(403, { message: "no" }, "403", h), "auth", "recusou a chave"],
    [new OpenAI.RateLimitError(429, { code: "insufficient_quota", message: "quota" }, "429", h), "quota", "não tem crédito"],
    [new OpenAI.RateLimitError(429, { code: "rate_limit_exceeded", message: "slow" }, "429", h), "rate_limit", "excesso de pedidos"],
    [new OpenAI.APIConnectionTimeoutError(), "timeout", "não respondeu a tempo"],
    [new SyntaxError("Unexpected token"), "unreadable_response", "não se conseguiu ler"],
    [new OpenAI.InternalServerError(500, { message: "boom" }, "500", h), "unavailable", "HTTP 500"],
    [new Error("pdf_conversion_failed"), "unavailable", "converter o PDF"],
  ])("%s → %s", (err, reason, text) => {
    const e = classifyAiFailure(err);
    expect(e).toBeInstanceOf(AiReadingFailedError);
    expect(e.reason).toBe(reason);
    expect(e.message).toContain(text);
  });

  it("a extração lança o erro (já não devolve um resultado vazio)", async () => {
    const adapter = new OpenAiExtractionAdapter("sk-ficticia");
    (adapter as unknown as { openai: unknown }).openai = { chat: { completions: { create: async () => { throw new OpenAI.AuthenticationError(401, { message: "x" }, "401", h); } } } };
    await expect(adapter.extract(Buffer.from("x"), "image/jpeg")).rejects.toMatchObject({ reason: "auth" });
  });

  it("resposta que não é um objeto JSON → resposta ilegível", async () => {
    const adapter = new OpenAiExtractionAdapter("sk-ficticia");
    (adapter as unknown as { openai: unknown }).openai = { chat: { completions: { create: async () => ({ choices: [{ message: { content: "null" } }] }) } } };
    await expect(adapter.extract(Buffer.from("x"), "image/png")).rejects.toMatchObject({ reason: "unreadable_response" });
  });
});
