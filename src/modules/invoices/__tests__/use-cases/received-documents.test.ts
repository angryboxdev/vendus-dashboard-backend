import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { CancelReceivedDocumentUseCase, ListReceivedDocumentsUseCase, ProcessReceivedDocumentsUseCase, ReadReceivedDocumentWithAiUseCase, RetryReceivedDocumentUseCase, SubmitReceivedDocumentsUseCase, type AutoConfirmDeps } from "../../application/use-cases/received-documents.use-cases.js";
import { Invoice } from "../../domain/entities/invoice.js";
import { canAutoConfirm, checkIncomingFile, nextAttemptAfterFailure, sniffContentType } from "../../domain/entities/received-document.js";
import { ReceivedDocumentNotCancellableError, ReceivedDocumentNotRetryableError } from "../../domain/errors.js";
import type { ImportInvoiceFromEmailCommand, ImportInvoiceFromEmailPort, ImportInvoiceFromEmailResult } from "../../domain/ports/in/email-import.ports.js";
import { DEFAULT_INVOICE_SETTINGS } from "../../domain/ports/out/invoice-settings.port.js";
import { FakeInvoiceLineRepository } from "../fakes/fake-invoice-line-repository.js";
import { FakeInvoiceRepository } from "../fakes/fake-invoice-repository.js";
import { FakeReceivedDocumentFiles, FakeReceivedDocumentRepository } from "../fakes/fake-received-documents.js";

const ORG = mintOrganizationId("org-test");
const NOW = new Date("2026-12-04T10:00:00.000Z");
const PDF = { contentType: "application/pdf", buffer: Buffer.from("%PDF-1.7 teste") };

class FakeImporter implements ImportInvoiceFromEmailPort {
  calls: ImportInvoiceFromEmailCommand[] = [];
  next: Array<ImportInvoiceFromEmailResult | Error> = [];
  async execute(c: ImportInvoiceFromEmailCommand) {
    this.calls.push(c);
    const r = this.next.shift() ?? { outcome: "imported", invoiceIds: ["inv-1"] };
    if (r instanceof Error) throw r;
    return r;
  }
}

let seq = 0;
function setup(auto?: AutoConfirmDeps) {
  const repo = new FakeReceivedDocumentRepository();
  const files = new FakeReceivedDocumentFiles();
  const importer = new FakeImporter();
  return {
    repo,
    files,
    importer,
    submit: new SubmitReceivedDocumentsUseCase(repo, files, () => `doc-${++seq}`),
    process: new ProcessReceivedDocumentsUseCase(repo, files, importer, auto),
    list: new ListReceivedDocumentsUseCase(repo),
    retry: new RetryReceivedDocumentUseCase(repo),
  };
}

describe("regras da fila (domínio)", () => {
  it("só PDF, JPG ou PNG até 20 MB; tentativas com espera de 5, 30 e 120 min e a 4.ª final", () => {
    expect(checkIncomingFile({ contentType: "image/png", sizeBytes: 10 })).toEqual({ ok: true, contentType: "image/png" });
    expect(checkIncomingFile({ contentType: "application/zip", sizeBytes: 10 })).toEqual({ ok: false, reason: "type" });
    expect(checkIncomingFile({ contentType: "application/pdf", sizeBytes: 21 * 1024 * 1024 })).toEqual({ ok: false, reason: "size" });
    expect(nextAttemptAfterFailure(1, NOW)?.toISOString()).toBe("2026-12-04T10:05:00.000Z");
    expect(nextAttemptAfterFailure(3, NOW)?.toISOString()).toBe("2026-12-04T12:00:00.000Z");
    expect(nextAttemptAfterFailure(4, NOW)).toBeNull();
  });

  it("confirmação automática só com QR, fornecedor conhecido, categoria e sem possível duplicado", () => {
    const qr = { A: "599999993", B: "999999990" };
    const draft = { readingSource: "deterministic" as const, fiscalQrFields: qr, supplierId: "sup", costCenterCategoryId: "cat", status: "draft_ai" as const, documentType: "invoice" as const };
    const opts = { enabled: true, possibleDuplicate: false, linesCategorized: false };
    expect(canAutoConfirm(draft, opts)).toBe(true);
    expect(canAutoConfirm(draft, { ...opts, enabled: false })).toBe(false);
    expect(canAutoConfirm(draft, { ...opts, possibleDuplicate: true })).toBe(false);
    expect(canAutoConfirm({ ...draft, readingSource: "ai" }, opts)).toBe(false);
    expect(canAutoConfirm({ ...draft, fiscalQrFields: null }, opts)).toBe(false);
    expect(canAutoConfirm({ ...draft, supplierId: null }, opts)).toBe(false);
    expect(canAutoConfirm({ ...draft, costCenterCategoryId: null }, opts)).toBe(false);
    expect(canAutoConfirm({ ...draft, costCenterCategoryId: null }, { ...opts, linesCategorized: true })).toBe(true);
  });
});

describe("o conteúdo manda, não a extensão (2026-12-13)", () => {
  const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
  const EXE = Buffer.from("MZ\x90\x00 executável");
  const HEIC = Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]); // «ftypheic»

  it("reconhece PDF (mesmo com lixo antes de %PDF-), JPG e PNG; o resto não", () => {
    expect(sniffContentType(Buffer.from("%PDF-1.7"))).toBe("application/pdf");
    expect(sniffContentType(Buffer.concat([Buffer.alloc(300, 0x20), Buffer.from("%PDF-1.4")]))).toBe("application/pdf");
    expect(sniffContentType(JPG)).toBe("image/jpeg");
    expect(sniffContentType(PNG)).toBe("image/png");
    expect(sniffContentType(EXE)).toBeNull();
    expect(sniffContentType(HEIC)).toBeNull();
    expect(sniffContentType(Buffer.alloc(0))).toBeNull();
  });

  it("executável ou HEIC com nome «.jpg» → recusado com a mensagem exata; PNG chamado «.jpg» → entra como PNG", async () => {
    const s = setup();
    const r = await s.submit.execute(ORG, [
      { buffer: EXE, contentType: "image/jpeg", filename: "fatura.jpg" },
      { buffer: HEIC, contentType: "image/jpeg", filename: "IMG_0001.jpg" },
      { buffer: PNG, contentType: "image/jpeg", filename: "talao.jpg" },
    ], "upload", "ana@exemplo.pt");
    expect(r.rejected.map((x) => [x.filename, x.reason])).toEqual([["fatura.jpg", "content"], ["IMG_0001.jpg", "content"]]);
    expect(r.rejected[1]!.message).toContain("HEIC");
    expect(r.accepted.map((d) => d.filename)).toEqual(["talao.jpg"]);
    expect([...s.repo.rows.values()].map((d) => d.contentType)).toEqual(["image/png"]);
  });
});

describe("fila de documentos recebidos (fase 3)", () => {
  it("carregar: aceita os válidos, recusa os outros, guarda o ficheiro e não lê nada", async () => {
    const s = setup();
    const r = await s.submit.execute(ORG, [{ ...PDF, filename: "a.pdf" }, { buffer: Buffer.from("x"), contentType: "text/plain", filename: "nota.txt" }, { ...PDF, filename: "b.pdf" }], "upload", "ana@exemplo.pt");
    expect(r.accepted.map((d) => [d.filename, d.status])).toEqual([["a.pdf", "received"], ["b.pdf", "received"]]);
    expect(r.rejected).toEqual([{ filename: "nota.txt", reason: "type", message: "Só PDF, JPG ou PNG." }]);
    expect(s.files.files.size).toBe(2);
    expect(s.importer.calls).toHaveLength(0);
  });

  it("ler: rascunho criado → pronto a rever; duplicado; não é fatura — e o ficheiro da fila é apagado", async () => {
    const s = setup();
    await s.submit.execute(ORG, [1, 2, 3].map((n) => ({ ...PDF, filename: `${n}.pdf` })), "upload", "ana@exemplo.pt");
    s.importer.next = [{ outcome: "imported", invoiceIds: ["inv-1"] }, { outcome: "duplicate", invoiceId: "inv-0", message: "Já existe" }, { outcome: "rejected", code: "not_invoice", message: "Não é fatura" }];
    await s.process.execute({ organizationId: ORG, now: NOW });
    const rows = [...s.repo.rows.values()].map((r) => [r.filename, r.status, r.invoiceId, r.storagePath]);
    expect(rows).toEqual([["1.pdf", "ready", "inv-1", null], ["2.pdf", "duplicate", "inv-0", null], ["3.pdf", "not_invoice", null, null]]);
    expect(s.files.files.size).toBe(0);
    expect(s.importer.calls[0]).toMatchObject({ destination: "finance", mimeType: "application/pdf", actor: "ana@exemplo.pt", markEmailIntake: false });
  });

  it("falha passageira volta a tentar com espera; à 4.ª fica final e pode tentar-se à mão (ficheiro guardado)", async () => {
    const s = setup();
    await s.submit.execute(ORG, [{ ...PDF, filename: "f.pdf" }], "photo", "ana@exemplo.pt");
    const id = [...s.repo.rows.keys()][0]!;
    s.importer.next = [new Error("boom"), { outcome: "retry_later", message: "IA esgotada" }, new Error("boom"), new Error("boom")];
    let t = NOW.getTime();
    for (let k = 0; k < 4; k += 1) {
      await s.process.execute({ organizationId: ORG, now: new Date(t) });
      t += 3 * 60 * 60_000;
    }
    const row = s.repo.rows.get(id)!;
    expect(row).toMatchObject({ status: "read_error", attempts: 4, nextAttemptAt: null });
    expect(s.files.files.size).toBe(1);
    expect((await s.list.execute(ORG)).counts).toEqual({ pending: 0, ready: 0, needsAttention: 1 });

    await s.retry.execute(ORG, id);
    expect(s.repo.rows.get(id)).toMatchObject({ status: "received", attempts: 0 });
    await s.process.execute({ organizationId: ORG, now: new Date(t) });
    expect(s.repo.rows.get(id)!.status).toBe("ready");
  });

  it("à espera da próxima tentativa não é lido antes da hora; «Tentar agora» antecipa-a sem zerar as tentativas", async () => {
    const s = setup();
    await s.submit.execute(ORG, [{ ...PDF, filename: "f.pdf" }], "upload", "x");
    const id = [...s.repo.rows.keys()][0]!;
    s.importer.next = [new Error("boom")];
    await s.process.execute({ organizationId: ORG, now: NOW });
    const later = new Date(NOW.getTime() + 60_000);
    expect((await s.process.execute({ organizationId: ORG, now: later })).processed).toBe(0);
    const dto = (await s.list.execute(ORG)).recent.find((d) => d.id === id)!;
    expect(dto.retrying).toBe(true);
    expect(dto.nextAttemptAt).toEqual(s.repo.rows.get(id)!.nextAttemptAt!.toISOString());

    await s.retry.execute(ORG, id, later);
    expect(s.repo.rows.get(id)).toMatchObject({ status: "read_error", attempts: 1, nextAttemptAt: later });
    expect((await s.process.execute({ organizationId: ORG, now: later })).processed).toBe(1);
    expect(s.repo.rows.get(id)!.status).toBe("ready");
    expect(s.repo.rows.get(id)!.attempts).toBe(2);
  });

  it("«Tentar agora» recusado num documento que não falhou ou sem ficheiro", async () => {
    const s = setup();
    await s.submit.execute(ORG, [{ ...PDF, filename: "f.pdf" }], "upload", "x");
    const id = [...s.repo.rows.keys()][0]!;
    await expect(s.retry.execute(ORG, id)).rejects.toBeInstanceOf(ReceivedDocumentNotRetryableError);
    s.repo.rows.set(id, { ...s.repo.rows.get(id)!, status: "read_error", nextAttemptAt: NOW, storagePath: null });
    await expect(s.retry.execute(ORG, id)).rejects.toBeInstanceOf(ReceivedDocumentNotRetryableError);
  });

  it("leitura interrompida (reinício) com as tentativas gastas fica final «crashed»", async () => {
    const s = setup();
    await s.submit.execute(ORG, [{ ...PDF, filename: "f.pdf" }], "upload", "x");
    const id = [...s.repo.rows.keys()][0]!;
    s.repo.rows.set(id, { ...s.repo.rows.get(id)!, status: "reading", attempts: 4, lockedAt: new Date(NOW.getTime() - 60 * 60_000) });
    await s.process.execute({ organizationId: ORG, now: NOW });
    expect(s.repo.rows.get(id)).toMatchObject({ status: "read_error", errorCode: "crashed", nextAttemptAt: null });
  });

  describe("confirmação automática", () => {
    function withInvoice(opts: { enabled: boolean; confirmFails?: boolean }) {
      const invoiceRepo = new FakeInvoiceRepository();
      const confirmed: string[] = [];
      const deps: AutoConfirmDeps = {
        settings: { get: async () => ({ ...DEFAULT_INVOICE_SETTINGS, autoConfirmWithQr: opts.enabled }) },
        invoiceRepo,
        lineRepo: new FakeInvoiceLineRepository(),
        confirm: {
          execute: async (c) => {
            if (opts.confirmFails) throw new Error("falta a decisão do Stock");
            confirmed.push(c.id);
            return {} as never;
          },
        },
      };
      return { invoiceRepo, confirmed, deps };
    }
    const qrDraft = () =>
      Invoice.reconstitute({
        ...(Invoice.create({ supplierName: "EDP", invoiceNumber: "FT 1", invoiceDate: new Date("2026-11-20"), subtotalWithoutVat: 1_000, totalVat: 230, totalWithVat: 1_230, costCenterCategoryId: "cat" }) as unknown as { toProps(): object })["toProps"](),
        supplierId: "sup-1",
        status: "draft_ai",
        readingSource: "deterministic",
        fiscalQrFields: { A: "599999993" },
      } as never);

    it("ligada e tudo bate certo → confirmada sozinha", async () => {
      const w = withInvoice({ enabled: true });
      const inv = qrDraft();
      await w.invoiceRepo.save(ORG, inv);
      const s = setup(w.deps);
      await s.submit.execute(ORG, [{ ...PDF, filename: "edp.pdf" }], "upload", "x");
      s.importer.next = [{ outcome: "imported", invoiceIds: [inv.id] }];
      await s.process.execute({ organizationId: ORG, now: NOW });
      expect(w.confirmed).toEqual([inv.id]);
      expect([...s.repo.rows.values()][0]).toMatchObject({ status: "ready", autoConfirmed: true });
    });

    it("desligada → fica para rever; confirmação recusada → fica para rever com o motivo", async () => {
      for (const [opts, note] of [[{ enabled: false }, null], [{ enabled: true, confirmFails: true }, "Não foi confirmada sozinha: falta a decisão do Stock"]] as const) {
        const w = withInvoice(opts);
        const inv = qrDraft();
        await w.invoiceRepo.save(ORG, inv);
        const s = setup(w.deps);
        await s.submit.execute(ORG, [{ ...PDF, filename: "edp.pdf" }], "upload", "x");
        s.importer.next = [{ outcome: "imported", invoiceIds: [inv.id] }];
        await s.process.execute({ organizationId: ORG, now: NOW });
        expect([...s.repo.rows.values()][0]).toMatchObject({ status: "ready", autoConfirmed: false, errorMessage: note });
      }
    });
  });
});

describe("fila: um documento que empanca não prende os outros (piloto, 2026-12-05)", () => {
  it("leitura que passa do limite → erro passageiro (tenta de novo); os outros são lidos", async () => {
    const repo = new FakeReceivedDocumentRepository();
    const files = new FakeReceivedDocumentFiles();
    const calls: string[] = [];
    const importer: ImportInvoiceFromEmailPort = {
      execute: (c) => {
        calls.push(c.filename);
        // A circular nunca responde (como a leitura que ficou pendurada); as faturas respondem logo.
        return c.filename.startsWith("circular") ? new Promise(() => undefined) : Promise.resolve({ outcome: "imported", invoiceIds: [`inv-${c.filename}`] });
      },
    };
    const submit = new SubmitReceivedDocumentsUseCase(repo, files, () => `d-${++seq}`);
    await submit.execute(ORG, ["circular.pdf", "ft1.pdf", "ft2.pdf"].map((filename) => ({ ...PDF, filename })), "upload", "x");
    const process = new ProcessReceivedDocumentsUseCase(repo, files, importer, undefined, () => undefined, { timeoutMs: 50, concurrency: 3 });
    await process.execute({ organizationId: ORG, now: NOW });
    const byName = new Map([...repo.rows.values()].map((r) => [r.filename, r]));
    expect(byName.get("ft1.pdf")).toMatchObject({ status: "ready", invoiceId: "inv-ft1.pdf" });
    expect(byName.get("ft2.pdf")).toMatchObject({ status: "ready", invoiceId: "inv-ft2.pdf" });
    expect(byName.get("circular.pdf")).toMatchObject({ status: "read_error", errorCode: "timeout" });
    expect(byName.get("circular.pdf")!.nextAttemptAt).not.toBeNull();
  });

  it("mesmo lendo um de cada vez, o documento pendurado só atrasa até ao limite", async () => {
    const repo = new FakeReceivedDocumentRepository();
    const files = new FakeReceivedDocumentFiles();
    const importer: ImportInvoiceFromEmailPort = {
      execute: (c) => (c.filename === "a.pdf" ? new Promise(() => undefined) : Promise.resolve({ outcome: "imported", invoiceIds: ["inv-b"] })),
    };
    await new SubmitReceivedDocumentsUseCase(repo, files, () => `e-${++seq}`).execute(ORG, ["a.pdf", "b.pdf"].map((filename) => ({ ...PDF, filename })), "upload", "x");
    await new ProcessReceivedDocumentsUseCase(repo, files, importer, undefined, () => undefined, { timeoutMs: 30, concurrency: 1 }).execute({ organizationId: ORG, now: NOW });
    expect([...repo.rows.values()].map((r) => [r.filename, r.status])).toEqual([["a.pdf", "read_error"], ["b.pdf", "ready"]]);
  });
});

describe("registo dos tempos de leitura (pedido de 2026-12-05)", () => {
  it("cada tentativa fica registada: duração, como foi lida e resultado — também as que penduram", async () => {
    const repo = new FakeReceivedDocumentRepository();
    const files = new FakeReceivedDocumentFiles();
    const logged: Array<{ filename: string; outcome: string; readingSource: string | null; aiCalls: number | null; durationMs: number }> = [];
    const timings = { record: async (_o: unknown, e: { filename: string; outcome: string; readingSource: string | null; aiCalls: number | null; durationMs: number }) => void logged.push(e), listSince: async () => [] };
    let t = 1_000;
    const importer: ImportInvoiceFromEmailPort = {
      execute: (c) => {
        t += c.filename === "qr.pdf" ? 1_500 : 0;
        if (c.filename === "pendura.pdf") return new Promise(() => undefined);
        return Promise.resolve(c.filename === "qr.pdf" ? { outcome: "imported", invoiceIds: ["i1"], reading: { source: "deterministic", aiCalls: 0 } } : { outcome: "rejected", code: "not_invoice", message: "Não é fatura" });
      },
    };
    await new SubmitReceivedDocumentsUseCase(repo, files, () => `t-${++seq}`).execute(ORG, ["qr.pdf", "circular.pdf", "pendura.pdf"].map((filename) => ({ ...PDF, filename })), "upload", "x");
    await new ProcessReceivedDocumentsUseCase(repo, files, importer, undefined, () => undefined, { timeoutMs: 20, concurrency: 3, timings: timings as never, clock: () => t }).execute({ organizationId: ORG, now: NOW });
    const byName = new Map(logged.map((e) => [e.filename, e]));
    expect(byName.get("qr.pdf")).toMatchObject({ outcome: "ready", readingSource: "deterministic", aiCalls: 0, durationMs: 1_500 });
    expect(byName.get("circular.pdf")).toMatchObject({ outcome: "not_invoice", readingSource: null });
    expect(byName.get("pendura.pdf")).toMatchObject({ outcome: "timeout" });
  });
});

describe("fila: nada fica preso sem limite (piloto, 2026-12-05 — 2.ª vez)", () => {
  it("descarregar o ficheiro que não responde → erro passageiro, e os outros documentos seguem", async () => {
    const repo = new FakeReceivedDocumentRepository();
    const files = new FakeReceivedDocumentFiles();
    const realGet = files.get.bind(files);
    files.get = async (o, path) => (path.endsWith("d-pendura") ? new Promise<Buffer>(() => undefined) : realGet(o, path));
    let k = 0;
    const ids = ["d-pendura", "d-ok"];
    await new SubmitReceivedDocumentsUseCase(repo, files, () => ids[k++]!).execute(ORG, ["circular.pdf", "ft.pdf"].map((filename) => ({ ...PDF, filename })), "upload", "x");
    const importer: ImportInvoiceFromEmailPort = { execute: async () => ({ outcome: "imported", invoiceIds: ["inv-ok"] }) };
    // O limite da descarga é fixo (20 s): com relógio falso, avança-se o tempo.
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate"] });
    const run = new ProcessReceivedDocumentsUseCase(repo, files, importer, undefined, () => undefined, { concurrency: 2 }).execute({ organizationId: ORG, now: NOW });
    await jest.advanceTimersByTimeAsync(21_000);
    await run;
    jest.useRealTimers();
    expect(repo.rows.get("d-ok")).toMatchObject({ status: "ready" });
    expect(repo.rows.get("d-pendura")).toMatchObject({ status: "read_error", errorCode: "timeout" });
  });
});

describe("fila e «o QR da AT manda» (decisão B, 2026-12-05)", () => {
  it("sem QR → «não é fatura» com o ficheiro guardado; «É fatura — ler com IA» volta a ler com a IA", async () => {
    const repo = new FakeReceivedDocumentRepository();
    const files = new FakeReceivedDocumentFiles();
    const calls: Array<{ allowAiWithoutQr?: boolean }> = [];
    const importer: ImportInvoiceFromEmailPort = {
      execute: async (c) => {
        calls.push({ allowAiWithoutQr: c.allowAiWithoutQr });
        return c.allowAiWithoutQr ? { outcome: "imported", invoiceIds: ["inv-ia"], reading: { source: "ai", aiCalls: 1 } } : { outcome: "rejected", code: "no_qr", message: "Sem QR da AT" };
      },
    };
    await new SubmitReceivedDocumentsUseCase(repo, files, () => "q-1").execute(ORG, [{ ...PDF, filename: "estrangeira.pdf" }], "upload", "x");
    const process = new ProcessReceivedDocumentsUseCase(repo, files, importer);
    await process.execute({ organizationId: ORG, now: NOW });
    expect(repo.rows.get("q-1")).toMatchObject({ status: "not_invoice", errorCode: "no_qr" });
    expect(repo.rows.get("q-1")!.storagePath).not.toBeNull();
    expect(files.files.size).toBe(1);

    await new ReadReceivedDocumentWithAiUseCase(repo).execute(ORG, "q-1");
    await process.execute({ organizationId: ORG, now: NOW });
    expect(repo.rows.get("q-1")).toMatchObject({ status: "ready", invoiceId: "inv-ia", forceAi: true });
    expect(calls.map((c) => c.allowAiWithoutQr)).toEqual([false, true]);
    expect(files.files.size).toBe(0);
  });

  it("«ler com IA» só em documentos recusados por falta de QR", async () => {
    const repo = new FakeReceivedDocumentRepository();
    await repo.insertMany(ORG, [{ id: "q-2", channel: "upload", filename: "a.pdf", contentType: "application/pdf", sizeBytes: 10, storagePath: "p", createdBy: "x" }]);
    await expect(new ReadReceivedDocumentWithAiUseCase(repo).execute(ORG, "q-2")).rejects.toBeInstanceOf(ReceivedDocumentNotRetryableError);
  });
});

describe("fila: «linhas por ler» em segundo plano (2026-12-06)", () => {
  it("a fatura fica logo pronta; as linhas leem-se no fim da ronda e só depois se tenta confirmar sozinha", async () => {
    const invoiceRepo = new FakeInvoiceRepository();
    const inv = Invoice.reconstitute({
      ...(Invoice.create({ supplierName: "Makro", invoiceNumber: "FAC 1", invoiceDate: new Date("2026-11-20"), subtotalWithoutVat: 1_000, totalVat: 60, totalWithVat: 1_060, costCenterCategoryId: "cat" }) as unknown as { toProps(): object })["toProps"](),
      supplierId: "sup-1",
      status: "draft_ai",
      readingSource: "deterministic",
      fiscalQrFields: { A: "599999993" },
    } as never);
    await invoiceRepo.save(ORG, inv);
    const events: string[] = [];
    const pending = new Set([inv.id]);
    const auto: AutoConfirmDeps = {
      settings: { get: async () => ({ ...DEFAULT_INVOICE_SETTINGS, autoConfirmWithQr: true }) },
      invoiceRepo,
      lineRepo: new FakeInvoiceLineRepository(),
      confirm: { execute: async () => (events.push("confirmar"), {} as never) },
    };
    const repo = new FakeReceivedDocumentRepository();
    const files = new FakeReceivedDocumentFiles();
    const importer = new FakeImporter();
    importer.next = [{ outcome: "imported", invoiceIds: [inv.id], linesPending: true }];
    const statusAtRead: string[] = [];
    const process = new ProcessReceivedDocumentsUseCase(repo, files, importer, auto, () => undefined, {
      pendingLines: {
        list: async () => [...pending],
        read: async (_o, id) => {
          statusAtRead.push([...repo.rows.values()][0]!.status);
          events.push(`ler ${id}`);
          pending.delete(id);
          return "read";
        },
      },
    });
    await new SubmitReceivedDocumentsUseCase(repo, files, () => `doc-${++seq}`).execute(ORG, [{ ...PDF, filename: "makro.pdf" }], "upload", "x");
    await process.execute({ organizationId: ORG, now: NOW });
    expect(statusAtRead).toEqual(["ready"]);
    expect(events[0]).toBe(`ler ${inv.id}`);
    expect(events.slice(1).every((e) => e === "confirmar")).toBe(true);
  });

  it("a lista indica as faturas com linhas ainda por ler (o ecrã continua a acompanhar)", async () => {
    const repo = new FakeReceivedDocumentRepository();
    const files = new FakeReceivedDocumentFiles();
    const importer = new FakeImporter();
    importer.next = [{ outcome: "imported", invoiceIds: ["inv-9"], linesPending: true }];
    await new SubmitReceivedDocumentsUseCase(repo, files, () => `doc-${++seq}`).execute(ORG, [{ ...PDF, filename: "makro.pdf" }], "upload", "x");
    await new ProcessReceivedDocumentsUseCase(repo, files, importer).execute({ organizationId: ORG, now: NOW });
    const view = await new ListReceivedDocumentsUseCase(repo, { listPending: async () => ["inv-9"] }).execute(ORG);
    expect(view.recent[0]).toMatchObject({ status: "ready", invoiceId: "inv-9", linesPending: true });
    const none = await new ListReceivedDocumentsUseCase(repo, { listPending: async () => [] }).execute(ORG);
    expect(none.recent[0]!.linesPending).toBeUndefined();
  });
});

describe("«Cancelar» um documento da fila (2026-12-14)", () => {
  async function queued() {
    const s = setup();
    await s.submit.execute(ORG, [{ ...PDF, filename: "nao-e-fatura.pdf" }], "photo", "x");
    const id = [...s.repo.rows.keys()][0]!;
    return { ...s, id, path: s.repo.rows.get(id)!.storagePath!, cancel: new CancelReceivedDocumentUseCase(s.repo, s.files) };
  }

  it("por ler: sai da fila, o ficheiro é apagado e nunca chega a ser lido", async () => {
    const s = await queued();
    await s.cancel.execute(ORG, s.id);
    expect(s.repo.rows.has(s.id)).toBe(false);
    expect(s.files.files.has(s.path)).toBe(false);
    expect((await s.process.execute({ organizationId: ORG, now: NOW })).processed).toBe(0);
    expect(s.importer.calls).toHaveLength(0);
  });

  it("com erro à espera de nova tentativa, ou recusado: também se cancela", async () => {
    const s = await queued();
    s.importer.next = [new Error("boom")];
    await s.process.execute({ organizationId: ORG, now: NOW });
    expect(s.repo.rows.get(s.id)!.status).toBe("read_error");
    await s.cancel.execute(ORG, s.id);
    expect(s.repo.rows.has(s.id)).toBe(false);

    const t = await queued();
    t.importer.next = [{ outcome: "rejected", code: "no_qr", message: "Sem QR." }];
    await t.process.execute({ organizationId: ORG, now: NOW });
    await t.cancel.execute(ORG, t.id);
    expect(t.repo.rows.has(t.id)).toBe(false);
  });

  it("já lido (está nas faturas) ou duplicado: recusado com a mensagem exata; já cancelado: nada a fazer", async () => {
    const s = await queued();
    await s.process.execute({ organizationId: ORG, now: NOW });
    await expect(s.cancel.execute(ORG, s.id)).rejects.toBeInstanceOf(ReceivedDocumentNotCancellableError);
    await expect(s.cancel.execute(ORG, "nao-existe")).resolves.toBeUndefined();
  });

  it("cancelado enquanto era lido: o rascunho criado pela leitura é apagado e nada volta à fila", async () => {
    const repo = new FakeReceivedDocumentRepository();
    const files = new FakeReceivedDocumentFiles();
    const discarded: string[] = [];
    const cancel = new CancelReceivedDocumentUseCase(repo, files);
    const importer: ImportInvoiceFromEmailPort = {
      execute: async () => {
        await cancel.execute(ORG, "doc-a"); // a pessoa carrega em «Cancelar» a meio da leitura
        return { outcome: "imported", invoiceIds: ["inv-9"] };
      },
    };
    await new SubmitReceivedDocumentsUseCase(repo, files, () => "doc-a").execute(ORG, [{ ...PDF, filename: "f.jpg" }], "photo", "x");
    const process = new ProcessReceivedDocumentsUseCase(repo, files, importer, undefined, () => undefined, { discardDraft: { discard: async (_o, id) => void discarded.push(id) } });
    await process.execute({ organizationId: ORG, now: NOW });
    expect(discarded).toEqual(["inv-9"]);
    expect(repo.rows.size).toBe(0);
    expect(files.files.size).toBe(0);
  });

  it("cancelado a meio de uma leitura que deu «duplicado»: a fatura que já existia não é apagada", async () => {
    const repo = new FakeReceivedDocumentRepository();
    const files = new FakeReceivedDocumentFiles();
    const discarded: string[] = [];
    const cancel = new CancelReceivedDocumentUseCase(repo, files);
    const importer: ImportInvoiceFromEmailPort = {
      execute: async () => {
        await cancel.execute(ORG, "doc-b");
        return { outcome: "duplicate", invoiceId: "inv-antiga", message: "Já existe." };
      },
    };
    await new SubmitReceivedDocumentsUseCase(repo, files, () => "doc-b").execute(ORG, [{ ...PDF, filename: "f.pdf" }], "upload", "x");
    await new ProcessReceivedDocumentsUseCase(repo, files, importer, undefined, () => undefined, { discardDraft: { discard: async (_o, id) => void discarded.push(id) } }).execute({ organizationId: ORG, now: NOW });
    expect(discarded).toEqual([]);
    expect(repo.rows.size).toBe(0);
  });
});
