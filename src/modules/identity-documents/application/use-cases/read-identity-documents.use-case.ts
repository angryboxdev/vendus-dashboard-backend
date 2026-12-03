import type { IdentityImportResult, ReadDocument } from "../../domain/entities/identity-document.js";
import { IdentityDocumentsValidationError, IdentityReadFailedError, IdentityReaderUnavailableError } from "../../domain/errors.js";
import type { ReadIdentityDocumentsCommand, ReadIdentityDocumentsPort } from "../../domain/ports/in/read-identity-documents.port.js";
import type { IdentityClockPort, IdentityDocumentReaderPort, IdentityReadAuditPort } from "../../domain/ports/out/identity-documents.ports.js";
import { mergeReadings, normalizeReading } from "../../domain/services/identity-reading.service.js";

export const MAX_IDENTITY_FILES = 5;
export const ACCEPTED_IDENTITY_MIME_TYPES = ["application/pdf", "image/jpeg", "image/png"] as const;

export class ReadIdentityDocumentsUseCase implements ReadIdentityDocumentsPort {
  constructor(
    private readonly reader: IdentityDocumentReaderPort,
    private readonly clock: IdentityClockPort,
    private readonly audit: IdentityReadAuditPort,
  ) {}

  async execute(command: ReadIdentityDocumentsCommand): Promise<IdentityImportResult> {
    const { files } = command;
    if (files.length === 0) throw new IdentityDocumentsValidationError("Escolha pelo menos um documento.");
    if (files.length > MAX_IDENTITY_FILES) throw new IdentityDocumentsValidationError(`No máximo ${MAX_IDENTITY_FILES} documentos de cada vez.`);
    const bad = files.find((f) => !(ACCEPTED_IDENTITY_MIME_TYPES as readonly string[]).includes(f.mimeType));
    if (bad) throw new IdentityDocumentsValidationError(`«${bad.name}» não é PDF, JPG ou PNG.`);
    if (!this.reader.available) throw new IdentityReaderUnavailableError();

    const today = await this.clock.today(command.organizationId);
    // Em paralelo: cada ficheiro é uma chamada independente ao leitor; um que falhe não deita os outros abaixo.
    const perFile = await Promise.all(
      files.map(async (file, index): Promise<ReadDocument[]> => {
        try {
          const raws = await this.reader.read({ buffer: file.buffer, mimeType: file.mimeType });
          if (raws.length === 0) return [failed(index, file.name, "Não encontrei um documento de identificação neste ficheiro — use uma foto nítida do verso do cartão (com as linhas «<») ou da página do passaporte.")];
          return raws.map((raw) => normalizeReading(raw, { index, name: file.name }, today));
        } catch (e) {
          return [failed(index, file.name, (e instanceof IdentityReadFailedError ? e : new IdentityReadFailedError("unreadable")).message)];
        }
      }),
    );
    const result = mergeReadings(perFile.flat());

    // RGPD: fica registado quem enviou documentos para leitura automática — nunca os valores lidos.
    await this.audit.record(command.organizationId, {
      actor: command.actor,
      action: "identity_documents.read",
      resourceType: "identity_document",
      resourceId: null,
      before: null,
      after: { files: files.length, kinds: result.documents.map((d) => d.kind ?? "desconhecido") },
      reason: null,
    });
    return result;
  }
}

function failed(fileIndex: number, fileName: string, warning: string): ReadDocument {
  return {
    fileIndex,
    fileName,
    kind: null,
    fields: { firstName: null, lastName: null, documentNumber: null, birthDate: null, sex: null, nationality: null, expiryDate: null, nif: null, niss: null },
    mrzVerified: false,
    namesFromPrint: false,
    warnings: [warning],
  };
}
