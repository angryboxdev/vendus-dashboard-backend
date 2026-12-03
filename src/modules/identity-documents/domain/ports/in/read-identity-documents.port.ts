import type { OrganizationId } from "../../../../../kernel/organization-id.js";
import type { IdentityImportResult } from "../../entities/identity-document.js";

export interface IdentityDocumentFile {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

export interface ReadIdentityDocumentsCommand {
  organizationId: OrganizationId;
  actor: string;
  files: IdentityDocumentFile[];
}

/**
 * Lê um ou mais documentos de identificação (CC, Título de Residência,
 * Passaporte) e devolve os campos para pré-preencher a ficha de um novo
 * colaborador. Não grava nada: os ficheiros só são guardados quando a ficha é
 * criada (pelo motor de documentos).
 */
export interface ReadIdentityDocumentsPort {
  execute(command: ReadIdentityDocumentsCommand): Promise<IdentityImportResult>;
}
