import { Router } from "express";
import multer from "multer";
import { problem } from "../../../../infra/http/problem-details.js";
import { MAX_IDENTITY_FILES } from "../../application/use-cases/read-identity-documents.use-case.js";
import { IdentityDocumentsValidationError, IdentityReaderUnavailableError } from "../../domain/errors.js";
import type { ReadIdentityDocumentsPort } from "../../domain/ports/in/read-identity-documents.port.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: MAX_IDENTITY_FILES }, // 20 MB, como os documentos de colaborador
});

function toProblem(e: unknown): unknown {
  if (e instanceof IdentityDocumentsValidationError) return problem(400, "validation_error", e.message);
  if (e instanceof IdentityReaderUnavailableError) return problem(503, "identity_reader_unavailable", e.message);
  if (e instanceof multer.MulterError) {
    const msg = e.code === "LIMIT_FILE_SIZE" ? "Cada ficheiro pode ter até 20 MB." : e.code === "LIMIT_FILE_COUNT" || e.code === "LIMIT_UNEXPECTED_FILE" ? `No máximo ${MAX_IDENTITY_FILES} documentos de cada vez.` : e.message;
    return problem(400, "validation_error", msg);
  }
  return e;
}

/**
 * Novo RH → Novo colaborador → «Importar documento».
 * `POST /api/novo-rh/identity-documents/read` (multipart, campo `files`, até 5;
 * permissão `hr.employees` MANAGE). Só lê — não grava ficheiros nem fichas, por
 * isso fica fora do `/novo-rh/people` (sem Idempotency-Key: a resposta tem dados
 * pessoais e não deve ficar guardada na tabela de idempotência).
 */
export class IdentityDocumentsController {
  readonly router: Router;

  constructor(read: ReadIdentityDocumentsPort) {
    const r = Router();
    r.post("/novo-rh/identity-documents/read", (req, res, next) => upload.array("files", MAX_IDENTITY_FILES)(req, res, (err: unknown) => (err ? next(toProblem(err)) : next())), async (req, res) => {
      const files = ((req.files as Express.Multer.File[] | undefined) ?? []).map((f) => ({
        name: f.originalname,
        mimeType: f.mimetype,
        buffer: f.buffer,
      }));
      try {
        res.set("Cache-Control", "no-store");
        res.json(await read.execute({ organizationId: req.auth!.orgId, actor: req.auth!.email || req.auth!.sub, files }));
      } catch (e) {
        throw toProblem(e);
      }
    });
    this.router = r;
  }
}
