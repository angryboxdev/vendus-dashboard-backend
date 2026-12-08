import { describe, it, expect, beforeEach } from "@jest/globals";
import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { ClassifyMovementUseCase } from "../../application/use-cases/classify-movement.use-case.js";
import { BankMovement } from "../../domain/entities/bank-movement.js";
import { FakeBankMovementRepository } from "../fakes/fake-bank-movement-repository.js";
import { MovementNotFoundError } from "../../domain/errors.js";
import { FakeBankMovementEntityLinkRepository } from "../fakes/fake-bank-movement-entity-link-repository.js";
import type { UnreconcileMovementCommand, UnreconcileMovementPort } from "../../domain/ports/in/bank-statement.ports.js";

function makeMovement(id?: string) {
  const m = BankMovement.create({
    statementImportId: "s1",
    bookingDate: new Date("2026-07-01T00:00:00.000Z"),
    valueDate: new Date("2026-07-01T00:00:00.000Z"),
    description: "COM.MAN.CONTA",
    amount: 500,
    balanceAfter: 149_500,
    movementType: "debit",
    deduplicationHash: id ?? "hash-1",
  });
  // Reconstitute with known id for testing
  if (id) {
    return BankMovement.reconstitute({
      ...Object.assign({}, m),
      id,
    } as Parameters<typeof BankMovement.reconstitute>[0]);
  }
  return m;
}

describe("ClassifyMovementUseCase", () => {
  const organizationId = mintOrganizationId("org-a");
  let repo: FakeBankMovementRepository;
  let useCase: ClassifyMovementUseCase;
  let movement: BankMovement;

  beforeEach(async () => {
    repo = new FakeBankMovementRepository();
    useCase = new ClassifyMovementUseCase(repo);
    movement = BankMovement.create({
      statementImportId: "s1",
      bookingDate: new Date("2026-07-01T00:00:00.000Z"),
      valueDate: new Date("2026-07-01T00:00:00.000Z"),
      description: "COM.MAN.CONTA",
      amount: 500,
      balanceAfter: 149_500,
      movementType: "debit",
      deduplicationHash: "hash-1",
    });
    await repo.saveBulk(organizationId, [movement]);
  });

  it("throws MovementNotFoundError for unknown id", async () => {
    await expect(
      useCase.execute({
        organizationId,
        movementId: "not-found",
        justificationType: "despesa_bancaria_automatica",
      })
    ).rejects.toThrow(MovementNotFoundError);
  });

  it("classifies movement as bank fee → justificado", async () => {
    await useCase.execute({
      organizationId,
      movementId: movement.id,
      justificationType: "despesa_bancaria_automatica",
    });
    const updated = await repo.findById(organizationId, movement.id);
    expect(updated?.reconciliationStatus).toBe("justificado");
    expect(updated?.isResolved).toBe(true);
  });

  it("classifies movement as contrato_recorrencia → justificado with matched occurrence", async () => {
    await useCase.execute({
      organizationId,
      movementId: movement.id,
      justificationType: "contrato_recorrencia",
      matchedEntityType: "recurrence_occurrence",
      matchedEntityId: "occ-aug-2026",
    });
    const updated = await repo.findById(organizationId, movement.id);
    expect(updated?.reconciliationStatus).toBe("justificado");
    expect(updated?.matchedEntityType).toBe("recurrence_occurrence");
    expect(updated?.matchedEntityId).toBe("occ-aug-2026");
    expect(updated?.isResolved).toBe(true);
  });

  it("classifies movement as internal transfer with notes", async () => {
    await useCase.execute({
      organizationId,
      movementId: movement.id,
      justificationType: "transferencia_interna",
      notes: "Conta poupança para conta corrente",
    });
    const updated = await repo.findById(organizationId, movement.id);
    expect(updated?.reconciliationStatus).toBe("transferencia_interna");
    expect(updated?.notes).toBe("Conta poupança para conta corrente");
  });

  it("persists costCenterGroupId and costCenterCategoryId", async () => {
    await useCase.execute({
      organizationId,
      movementId: movement.id,
      justificationType: "despesa_bancaria_automatica",
      costCenterGroupId: "grp-cap",
      costCenterCategoryId: "cat-bancaria",
    });
    const updated = await repo.findById(organizationId, movement.id);
    expect(updated?.costCenterGroupId).toBe("grp-cap");
    expect(updated?.costCenterCategoryId).toBe("cat-bancaria");
  });

  it("persists supplierId", async () => {
    await useCase.execute({
      organizationId,
      movementId: movement.id,
      justificationType: "recibo_comprovativo",
      supplierId: "sup-edp",
    });
    const updated = await repo.findById(organizationId, movement.id);
    expect(updated?.supplierId).toBe("sup-edp");
  });

  it("persists vatRate and vatIncluded", async () => {
    await useCase.execute({
      organizationId,
      movementId: movement.id,
      justificationType: "recibo_comprovativo",
      vatRate: 23,
      vatIncluded: false,
    });
    const updated = await repo.findById(organizationId, movement.id);
    expect(updated?.vatRate).toBe(23);
    expect(updated?.vatIncluded).toBe(false);
  });

  it("persists documentUrl", async () => {
    await useCase.execute({
      organizationId,
      movementId: movement.id,
      justificationType: "recibo_comprovativo",
      documentUrl: "https://storage.example.com/doc.pdf",
    });
    const updated = await repo.findById(organizationId, movement.id);
    expect(updated?.documentUrl).toBe("https://storage.example.com/doc.pdf");
  });

  describe("movimento conciliado com fatura que passa a ser classificado", () => {
    class RecordingUnreconcile implements UnreconcileMovementPort {
      calls: UnreconcileMovementCommand[] = [];
      constructor(private readonly links: FakeBankMovementEntityLinkRepository) {}
      async execute(c: UnreconcileMovementCommand): Promise<void> {
        this.calls.push(c);
        await this.links.deleteByMovementId(c.organizationId, c.movementId);
      }
    }

    it("desfaz primeiro a conciliação (as faturas voltam a por conciliar) e depois classifica", async () => {
      const links = new FakeBankMovementEntityLinkRepository();
      const unreconcile = new RecordingUnreconcile(links);
      const uc = new ClassifyMovementUseCase(repo, undefined, { linkRepo: links, unreconcile });
      await links.saveAll(organizationId, [{
        id: "l1", movementId: movement.id, entityType: "invoice", entityId: "inv-1",
        amountCents: 500, allocatedAmountCents: 500, entityLabel: "Banco — FT 1",
      }]);

      await uc.execute({ organizationId, movementId: movement.id, justificationType: "despesa_bancaria_automatica" });

      expect(unreconcile.calls).toEqual([{ organizationId, movementId: movement.id }]);
      expect((await repo.findById(organizationId, movement.id))?.justificationType).toBe("despesa_bancaria_automatica");
      expect(await links.findByMovementIds(organizationId, [movement.id])).toHaveLength(0);
    });

    it("sem ligações não desfaz nada", async () => {
      const links = new FakeBankMovementEntityLinkRepository();
      const unreconcile = new RecordingUnreconcile(links);
      const uc = new ClassifyMovementUseCase(repo, undefined, { linkRepo: links, unreconcile });

      await uc.execute({ organizationId, movementId: movement.id, justificationType: "despesa_bancaria_automatica" });

      expect(unreconcile.calls).toHaveLength(0);
    });
  });

  describe("devolução / estorno", () => {
    const credit = (description = "REVER PT18100002 Generali Tra") => BankMovement.create({
      statementImportId: "s1", bookingDate: new Date("2026-09-08T00:00:00.000Z"), valueDate: new Date("2026-09-08T00:00:00.000Z"),
      description, amount: 24_262, balanceAfter: 0, movementType: "credit", deduplicationHash: `h-${description}`,
    });

    it("entrada com categoria → justificada como devolução", async () => {
      const c = credit();
      await repo.saveBulk(organizationId, [c]);
      await useCase.execute({ organizationId, movementId: c.id, justificationType: "devolucao", costCenterCategoryId: "cat-seguros" });
      const saved = await repo.findById(organizationId, c.id);
      expect(saved).toMatchObject({ justificationType: "devolucao", reconciliationStatus: "justificado", costCenterCategoryId: "cat-seguros" });
    });

    it("sem categoria, ou numa saída, recusa", async () => {
      const c = credit("REVER OUTRO");
      await repo.saveBulk(organizationId, [c]);
      await expect(useCase.execute({ organizationId, movementId: c.id, justificationType: "devolucao" })).rejects.toThrow(/categoria/);
      await expect(useCase.execute({ organizationId, movementId: movement.id, justificationType: "devolucao", costCenterCategoryId: "cat-x" })).rejects.toThrow(/entrada/);
    });
  });
});
