import type { RawDocumentReading } from "../../domain/entities/identity-document.js";
import { IdentityReadFailedError } from "../../domain/errors.js";
import type { IdentityDocumentReaderPort } from "../../domain/ports/out/identity-documents.ports.js";

/**
 * Vários fornecedores de IA por ordem: usa o primeiro configurado e, se falhar
 * (chave recusada, limite, serviço em baixo, recusa ou resposta ilegível),
 * tenta o seguinte. Assim uma chave expirada num fornecedor não deixa a
 * importação parada. Se todos falharem, fica o erro mais útil (o primeiro
 * que não seja «chave recusada»).
 */
export class FallbackIdentityReaderAdapter implements IdentityDocumentReaderPort {
  constructor(private readonly readers: IdentityDocumentReaderPort[]) {}

  get available(): boolean {
    return this.readers.some((r) => r.available);
  }

  async read(file: { buffer: Buffer; mimeType: string }): Promise<RawDocumentReading[]> {
    const errors: unknown[] = [];
    for (const reader of this.readers.filter((r) => r.available)) {
      try {
        return await reader.read(file);
      } catch (e) {
        errors.push(e);
      }
    }
    // O erro que diz algo do ficheiro (ex.: ilegível) vale mais do que «chave recusada» de um fornecedor de reserva.
    throw errors.find((e) => !(e instanceof IdentityReadFailedError && e.reason === "auth")) ?? errors.at(-1) ?? new IdentityReadFailedError("auth");
  }
}
