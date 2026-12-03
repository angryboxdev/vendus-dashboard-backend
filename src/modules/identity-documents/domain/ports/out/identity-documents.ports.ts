import type { OrganizationId } from "../../../../../kernel/organization-id.js";
import type { RawDocumentReading } from "../../entities/identity-document.js";

/**
 * Lê o conteúdo de um ficheiro (PDF ou imagem) e devolve cada documento de
 * identificação que lá encontrar (um PDF pode trazer frente/verso de um só
 * documento ou mais de um). Não guarda o ficheiro.
 */
export interface IdentityDocumentReaderPort {
  readonly available: boolean;
  read(file: { buffer: Buffer; mimeType: string }): Promise<RawDocumentReading[]>;
}

/** Data de hoje no fuso da organização (YYYY-MM-DD) — para documentos caducados e o século da MRZ. */
export interface IdentityClockPort {
  today(organizationId: OrganizationId): Promise<string>;
}

/** Registo de quem enviou documentos para leitura — sem dados pessoais (só quantos e de que tipo). */
export interface IdentityReadAuditPort {
  record(
    organizationId: OrganizationId,
    entry: { actor: string; action: string; resourceType: string; resourceId: string | null; before: unknown; after: unknown; reason: string | null },
  ): Promise<void>;
}
