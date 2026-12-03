import type { Router } from "express";
import { IdentityDocumentsController } from "./adapters/in/identity-documents.controller.js";
import { FallbackIdentityReaderAdapter } from "./adapters/out/fallback-identity-reader.adapter.js";
import { GeminiIdentityReaderAdapter } from "./adapters/out/gemini-identity-reader.adapter.js";
import { LocalOcrIdentityReaderAdapter } from "./adapters/out/local-ocr-identity-reader.adapter.js";
import { ReadIdentityDocumentsUseCase } from "./application/use-cases/read-identity-documents.use-case.js";
import type { IdentityClockPort, IdentityReadAuditPort } from "./domain/ports/out/identity-documents.ports.js";

/**
 * Composition root da importação de documentos de identificação (Novo
 * colaborador). Leitores por ordem: OCR local (sem IA, nada sai do servidor)
 * e, só se houver chave, o Gemini como segunda tentativa. A OpenAI não é
 * usada aqui (decisão do utilizador: a chave é só para o chat).
 * Relógio e auditoria vêm de outros módulos pelo server.ts.
 */
export function createIdentityDocumentsModule(deps: {
  gemini: { apiKey: string; model: string };
  clock: IdentityClockPort;
  audit: IdentityReadAuditPort;
}): { router: Router } {
  const reader = new FallbackIdentityReaderAdapter([new LocalOcrIdentityReaderAdapter(), new GeminiIdentityReaderAdapter(deps.gemini.apiKey, deps.gemini.model)]);
  const useCase = new ReadIdentityDocumentsUseCase(reader, deps.clock, deps.audit);
  return { router: new IdentityDocumentsController(useCase).router };
}
