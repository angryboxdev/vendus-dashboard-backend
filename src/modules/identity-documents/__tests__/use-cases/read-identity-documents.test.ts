import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { ReadIdentityDocumentsUseCase } from "../../application/use-cases/read-identity-documents.use-case.js";
import type { RawDocumentReading } from "../../domain/entities/identity-document.js";
import { IdentityDocumentsValidationError, IdentityReadFailedError, IdentityReaderUnavailableError } from "../../domain/errors.js";
import { FakeAudit, FakeIdentityReader, FixedClock } from "../fakes/fake-identity-ports.js";

const ORG = mintOrganizationId("00000000-0000-4000-8000-000000000001");
const reading = (o: Partial<RawDocumentReading>): RawDocumentReading => ({
  kind: null,
  givenNames: null,
  surname: null,
  documentNumber: null,
  birthDate: null,
  sex: null,
  nationality: null,
  expiryDate: null,
  nif: null,
  niss: null,
  mrz: null,
  ...o,
});
const pdf = (content: string, name = `${content}.pdf`) => ({ name, mimeType: "application/pdf", buffer: Buffer.from(content) });

function setup(byContent: Record<string, RawDocumentReading[]> = {}) {
  const reader = new FakeIdentityReader(byContent);
  const audit = new FakeAudit();
  const useCase = new ReadIdentityDocumentsUseCase(reader, new FixedClock("2026-12-03"), audit);
  const run = (files: ReturnType<typeof pdf>[]) => useCase.execute({ organizationId: ORG, actor: "rh@empresa.pt", files });
  return { reader, audit, run };
}

describe("ReadIdentityDocumentsUseCase", () => {
  it("lê vários ficheiros de uma vez e junta-os numa sugestão", async () => {
    const { run } = setup({
      passaporte: [reading({ kind: "passaporte", givenNames: "RAM", surname: "GURUNG", birthDate: "1995-03-02", nationality: "NPL", documentNumber: "PA1234567" })],
      titulo: [reading({ kind: "titulo_residencia", documentNumber: "Z1234567", expiryDate: "2027-05-01" })],
    });
    const r = await run([pdf("passaporte"), pdf("titulo")]);
    expect(r.documents.map((d) => [d.fileIndex, d.kind])).toEqual([
      [0, "passaporte"],
      [1, "titulo_residencia"],
    ]);
    expect(r.suggested).toMatchObject({ firstName: "Ram", lastName: "Gurung", nationality: "NP", idCardNumber: "Z1234567" });
  });

  it("um ficheiro que falha a leitura não impede os outros", async () => {
    const { run } = setup({ cc: [reading({ kind: "cartao_cidadao", givenNames: "ANA", surname: "COSTA" })] });
    const r = await run([pdf("erro"), pdf("cc")]);
    expect(r.documents[0]).toMatchObject({ fileIndex: 0, kind: null, warnings: [expect.stringMatching(/Não foi possível ler/)] });
    expect(r.suggested.firstName).toBe("Ana");
  });

  it("o motivo da falha do leitor chega à pessoa (ex.: chave recusada)", async () => {
    const { run, reader } = setup();
    reader.read = async () => {
      throw new IdentityReadFailedError("auth");
    };
    const r = await run([pdf("cc")]);
    expect(r.documents[0]!.warnings).toEqual(["A leitura automática está indisponível: a chave da IA foi recusada — avise o administrador."]);
  });

  it("ficheiro sem documentos de identificação → aviso", async () => {
    const { run } = setup();
    const r = await run([pdf("fatura")]);
    expect(r.documents).toHaveLength(1);
    expect(r.documents[0]!.warnings[0]).toMatch(/Não encontrei um documento de identificação/);
    expect(r.suggested).toEqual({});
  });

  it("um PDF com dois documentos dá duas leituras do mesmo ficheiro", async () => {
    const { run } = setup({ ambos: [reading({ kind: "passaporte" }), reading({ kind: "titulo_residencia" })] });
    const r = await run([pdf("ambos")]);
    expect(r.documents.map((d) => [d.fileIndex, d.kind])).toEqual([
      [0, "passaporte"],
      [0, "titulo_residencia"],
    ]);
  });

  it("valida quantidade e formato antes de chamar o leitor", async () => {
    const { run, reader } = setup();
    await expect(run([])).rejects.toBeInstanceOf(IdentityDocumentsValidationError);
    await expect(run(Array.from({ length: 6 }, (_, i) => pdf(`f${i}`)))).rejects.toThrow("No máximo 5");
    await expect(run([{ name: "x.docx", mimeType: "application/msword", buffer: Buffer.from("x") }])).rejects.toThrow("«x.docx» não é PDF, JPG ou PNG.");
    expect(reader.calls).toEqual([]);
  });

  it("sem leitor configurado → indisponível", async () => {
    const { run, reader } = setup();
    reader.available = false;
    await expect(run([pdf("cc")])).rejects.toBeInstanceOf(IdentityReaderUnavailableError);
  });

  it("audita quem enviou e que tipos — nunca os valores lidos", async () => {
    const { run, audit } = setup({ cc: [reading({ kind: "cartao_cidadao", givenNames: "ANA", surname: "COSTA", nif: "123456789" })] });
    await run([pdf("cc")]);
    expect(audit.entries).toEqual([
      { actor: "rh@empresa.pt", action: "identity_documents.read", resourceType: "identity_document", resourceId: null, before: null, after: { files: 1, kinds: ["cartao_cidadao"] }, reason: null },
    ]);
    expect(JSON.stringify(audit.entries)).not.toMatch(/ANA|Ana|123456789/);
  });
});
