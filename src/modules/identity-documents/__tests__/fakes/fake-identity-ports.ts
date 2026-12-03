import type { RawDocumentReading } from "../../domain/entities/identity-document.js";
import type { IdentityClockPort, IdentityDocumentReaderPort, IdentityReadAuditPort } from "../../domain/ports/out/identity-documents.ports.js";

/** Leitor falso: devolve leituras por conteúdo do ficheiro (texto do buffer); "erro" lança. */
export class FakeIdentityReader implements IdentityDocumentReaderPort {
  available = true;
  readonly calls: string[] = [];
  constructor(private readonly byContent: Record<string, RawDocumentReading[]>) {}

  async read(file: { buffer: Buffer; mimeType: string }): Promise<RawDocumentReading[]> {
    const key = file.buffer.toString("utf8");
    this.calls.push(key);
    if (key === "erro") throw new Error("boom");
    return this.byContent[key] ?? [];
  }
}

export class FixedClock implements IdentityClockPort {
  constructor(private readonly day: string) {}
  async today(): Promise<string> {
    return this.day;
  }
}

export class FakeAudit implements IdentityReadAuditPort {
  readonly entries: Parameters<IdentityReadAuditPort["record"]>[1][] = [];
  async record(_org: unknown, entry: Parameters<IdentityReadAuditPort["record"]>[1]): Promise<void> {
    this.entries.push(entry);
  }
}
