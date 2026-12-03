import type { Router } from "express";
import { IdentityDocumentsController } from "./adapters/in/identity-documents.controller.js";
import { OpenAiIdentityReaderAdapter } from "./adapters/out/openai-identity-reader.adapter.js";
import { ReadIdentityDocumentsUseCase } from "./application/use-cases/read-identity-documents.use-case.js";
import type { IdentityClockPort, IdentityReadAuditPort } from "./domain/ports/out/identity-documents.ports.js";

/**
 * Composition root da importação de documentos de identificação (Novo
 * colaborador). Relógio e auditoria vêm de outros módulos pelo server.ts.
 */
export function createIdentityDocumentsModule(deps: {
  openai: { apiKey: string; model: string };
  clock: IdentityClockPort;
  audit: IdentityReadAuditPort;
}): { router: Router } {
  const reader = new OpenAiIdentityReaderAdapter(deps.openai.apiKey, deps.openai.model);
  const useCase = new ReadIdentityDocumentsUseCase(reader, deps.clock, deps.audit);
  return { router: new IdentityDocumentsController(useCase).router };
}
