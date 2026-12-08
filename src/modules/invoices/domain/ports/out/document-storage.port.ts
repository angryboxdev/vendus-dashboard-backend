import type { OrganizationId } from "../../../../../kernel/organization-id.js";

export interface DocumentStoragePort {
  store(buffer: Buffer, filename: string, mimeType: string, organizationId: OrganizationId): Promise<string>;
  delete(url: string): Promise<void>;
  /** O ficheiro guardado (para «Ler linhas» depois da importação). */
  read(url: string, organizationId: OrganizationId): Promise<Buffer>;
}
