import type { OrganizationId } from "../../../../kernel/organization-id.js";
import { objectStorage } from "../../../../infra/scoped-db/object-storage.js";
import type { ReceivedDocumentFilePort } from "../../domain/ports/out/received-document.ports.js";

const BUCKET = "invoice-documents";

/**
 * Ficheiros da fila no bucket das faturas, pasta `inbox/` (com o prefixo da organização, ADR-0015).
 * O caminho leva o id do documento (UUID), não o nome do ficheiro. Apagados quando a leitura termina.
 */
export class SupabaseReceivedDocumentFileAdapter implements ReceivedDocumentFilePort {
  async put(organizationId: OrganizationId, id: string, buffer: Buffer, contentType: string, filename: string): Promise<string> {
    const ext = /\.(pdf|jpe?g|png)$/i.exec(filename)?.[1]?.toLowerCase() ?? (contentType === "application/pdf" ? "pdf" : contentType === "image/png" ? "png" : "jpg");
    return objectStorage.upload(BUCKET, `inbox/${id}.${ext}`, buffer, contentType, organizationId);
  }
  get(organizationId: OrganizationId, path: string): Promise<Buffer> {
    return objectStorage.download(BUCKET, path, organizationId);
  }
  remove(path: string): Promise<void> {
    return objectStorage.remove(BUCKET, path);
  }
}
