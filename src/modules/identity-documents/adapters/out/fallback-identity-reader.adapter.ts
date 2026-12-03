import type { RawDocumentReading } from "../../domain/entities/identity-document.js";
import { IdentityReadFailedError } from "../../domain/errors.js";
import type { IdentityDocumentReaderPort } from "../../domain/ports/out/identity-documents.ports.js";

/**
 * Vários fornecedores de IA por ordem: usa o primeiro configurado e, se falhar
 * (chave recusada, limite, serviço em baixo, recusa ou resposta ilegível),
 * tenta o seguinte. Assim uma chave expirada num fornecedor não deixa a
 * importação parada. Se todos falharem, fica o erro do último tentado.
 */
export class FallbackIdentityReaderAdapter implements IdentityDocumentReaderPort {
  constructor(private readonly readers: IdentityDocumentReaderPort[]) {}

  get available(): boolean {
    return this.readers.some((r) => r.available);
  }

  async read(file: { buffer: Buffer; mimeType: string }): Promise<RawDocumentReading[]> {
    let last: unknown = new IdentityReadFailedError("auth");
    for (const reader of this.readers.filter((r) => r.available)) {
      try {
        return await reader.read(file);
      } catch (e) {
        last = e;
      }
    }
    throw last;
  }
}
