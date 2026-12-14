/**
 * Fornecedor da IA das faturas (leitura do documento e categoria das linhas), 2026-12-14:
 * `INVOICE_AI_PROVIDER=gemini|openai`; vazio = Gemini se houver `GEMINI_API_KEY`, senão OpenAI
 * (a mesma regra do assistente). Modelo do Gemini: `GEMINI_MODEL` (por omissão `gemini-2.5-flash`).
 */
export function invoiceAiConfig(env: Record<string, string | undefined>): { provider: "gemini" | "openai"; apiKey: string; model: string } {
  const wanted = env.INVOICE_AI_PROVIDER?.trim().toLowerCase();
  if (wanted && wanted !== "gemini" && wanted !== "openai") throw new Error(`INVOICE_AI_PROVIDER inválido: ${wanted} (gemini ou openai)`);
  const provider = wanted === "gemini" || wanted === "openai" ? wanted : env.GEMINI_API_KEY ? "gemini" : "openai";
  if (provider === "gemini") {
    if (!env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY não configurado (INVOICE_AI_PROVIDER=gemini)");
    return { provider, apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL || "gemini-2.5-flash" };
  }
  if (!env.OPENAI_API_KEY) throw new Error("Sem chave da IA das faturas: configurar GEMINI_API_KEY ou OPENAI_API_KEY");
  return { provider, apiKey: env.OPENAI_API_KEY, model: "gpt-4o" };
}
