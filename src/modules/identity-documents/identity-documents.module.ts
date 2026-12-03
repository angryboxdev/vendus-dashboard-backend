import type { Router } from "express";
import { IdentityDocumentsController } from "./adapters/in/identity-documents.controller.js";
import { FallbackIdentityReaderAdapter } from "./adapters/out/fallback-identity-reader.adapter.js";
import { GeminiIdentityReaderAdapter } from "./adapters/out/gemini-identity-reader.adapter.js";
import { OpenAiIdentityReaderAdapter } from "./adapters/out/openai-identity-reader.adapter.js";
import { ReadIdentityDocumentsUseCase } from "./application/use-cases/read-identity-documents.use-case.js";
import type { IdentityClockPort, IdentityReadAuditPort } from "./domain/ports/out/identity-documents.ports.js";

/**
 * Composition root da importação de documentos de identificação (Novo
 * colaborador). Leitores por ordem: Gemini (o do assistente) e depois OpenAI
 * (o das faturas) — só entram os que têm chave; se um falhar, tenta o outro.
 * Relógio e auditoria vêm de outros módulos pelo server.ts.
 */
export function createIdentityDocumentsModule(deps: {
  gemini: { apiKey: string; model: string };
  openai: { apiKey: string; model: string };
  clock: IdentityClockPort;
  audit: IdentityReadAuditPort;
}): { router: Router } {
  const reader = new FallbackIdentityReaderAdapter([
    new GeminiIdentityReaderAdapter(deps.gemini.apiKey, deps.gemini.model),
    new OpenAiIdentityReaderAdapter(deps.openai.apiKey, deps.openai.model),
  ]);
  const useCase = new ReadIdentityDocumentsUseCase(reader, deps.clock, deps.audit);
  return { router: new IdentityDocumentsController(useCase).router };
}
