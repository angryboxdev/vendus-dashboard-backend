import type { ReceivedDocument } from "../../domain/entities/received-document.js";
import type { NewReceivedDocument, ReceivedDocumentFilePort, ReceivedDocumentRepositoryPort, ReceivedDocumentUpdate } from "../../domain/ports/out/received-document.ports.js";

/** Fila em memória — o mesmo contrato da tabela (reserva condicional ao estado e às tentativas). */
export class FakeReceivedDocumentRepository implements ReceivedDocumentRepositoryPort {
  rows = new Map<string, ReceivedDocument>();
  private t = Date.parse("2026-12-04T09:00:00.000Z");
  async insertMany(_o: unknown, docs: NewReceivedDocument[]) {
    return docs.map((d) => {
      this.t += 1000;
      const row: ReceivedDocument = { ...d, status: "received", invoiceId: null, autoConfirmed: false, errorCode: null, errorMessage: null, attempts: 0, nextAttemptAt: null, lockedAt: null, forceAi: false, createdAt: new Date(this.t), updatedAt: new Date(this.t) };
      this.rows.set(d.id, row);
      return row;
    });
  }
  async findDue(_o: unknown, now: Date, staleBefore: Date, limit: number) {
    return [...this.rows.values()]
      .filter((r) => r.status === "received" || (r.status === "read_error" && r.nextAttemptAt !== null && r.nextAttemptAt <= now) || (r.status === "reading" && r.lockedAt !== null && r.lockedAt < staleBefore))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .slice(0, limit);
  }
  async claim(_o: unknown, d: ReceivedDocument, now: Date) {
    const cur = this.rows.get(d.id);
    if (!cur || cur.status !== d.status || cur.attempts !== d.attempts) return null;
    const next = { ...cur, status: "reading" as const, lockedAt: now, attempts: cur.attempts + 1 };
    this.rows.set(d.id, next);
    return next;
  }
  async update(_o: unknown, id: string, p: ReceivedDocumentUpdate) {
    // Como na tabela: atualizar um documento que já não existe (cancelado) não faz nada.
    const cur = this.rows.get(id);
    if (!cur) return;
    const next: ReceivedDocument = { ...cur, status: p.status, lockedAt: null };
    if (p.invoiceId !== undefined) next.invoiceId = p.invoiceId;
    if (p.autoConfirmed !== undefined) next.autoConfirmed = p.autoConfirmed;
    if (p.errorCode !== undefined) next.errorCode = p.errorCode;
    if (p.errorMessage !== undefined) next.errorMessage = p.errorMessage;
    if (p.nextAttemptAt !== undefined) next.nextAttemptAt = p.nextAttemptAt;
    if (p.storagePath !== undefined) next.storagePath = p.storagePath;
    if (p.attempts !== undefined) next.attempts = p.attempts;
    if (p.forceAi !== undefined) next.forceAi = p.forceAi;
    this.rows.set(id, next);
  }
  async findById(_o: unknown, id: string) {
    return this.rows.get(id) ?? null;
  }
  async delete(_o: unknown, id: string) {
    this.rows.delete(id);
  }
  async listRecent(_o: unknown, limit: number) {
    return [...this.rows.values()].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, limit);
  }
}

export class FakeReceivedDocumentFiles implements ReceivedDocumentFilePort {
  files = new Map<string, Buffer>();
  removed: string[] = [];
  async put(_o: unknown, id: string, buffer: Buffer) {
    const path = `org/inbox/${id}`;
    this.files.set(path, buffer);
    return path;
  }
  async get(_o: unknown, path: string) {
    const b = this.files.get(path);
    if (!b) throw new Error("not found");
    return b;
  }
  async remove(path: string) {
    this.files.delete(path);
    this.removed.push(path);
  }
}
