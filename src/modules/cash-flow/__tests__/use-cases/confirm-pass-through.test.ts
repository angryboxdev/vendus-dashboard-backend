import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { ConfirmPassThroughUseCase } from "../../application/use-cases/confirm-pass-through.use-case.js";
import { InvalidPassThroughError } from "../../domain/errors.js";
import type { CashFlowToClassify } from "../../domain/entities/cash-flow.js";
import type { GetCashFlowToClassifyPort } from "../../domain/ports/in/cash-flow-to-classify.port.js";
import type { MovementJustifyPort, PassThroughCategoryPort } from "../../domain/ports/out/pass-through-classify.port.js";

const organizationId = mintOrganizationId("org-a");
const candidate = { creditId: "in1", debitId: "out1", amountCents: 1_009_741, creditDate: "2026-11-17", debitDate: "2026-11-19", creditLabel: "TRF. P/O EMPRESA A", debitLabel: "TRF P/ EMPRESA B" };

class FakeToClassify implements GetCashFlowToClassifyPort {
  constructor(private readonly value: CashFlowToClassify) {}
  async toClassify() {
    return this.value;
  }
}
class FakeCategory implements PassThroughCategoryPort {
  calls = 0;
  async ensure() {
    this.calls++;
    return { groupId: "g-fdr", categoryId: "c-pass" };
  }
}
class FakeMovements implements MovementJustifyPort {
  justified: { movementId: string; notes: string; categoryId: string }[] = [];
  async justify(_org: unknown, movementId: string, input: { groupId: string; categoryId: string; notes: string }) {
    this.justified.push({ movementId, notes: input.notes, categoryId: input.categoryId });
  }
}

describe("ConfirmPassThroughUseCase", () => {
  it("justifica a entrada e a saída na categoria «Passagens», cada uma com nota a apontar para a outra", async () => {
    const category = new FakeCategory();
    const movements = new FakeMovements();
    await new ConfirmPassThroughUseCase(new FakeToClassify({ unclassified: [], passThroughCandidates: [candidate] }), category, movements).execute({
      organizationId, year: 2026, month: 11, creditId: "in1", debitId: "out1",
    });
    expect(category.calls).toBe(1);
    expect(movements.justified).toEqual([
      { movementId: "in1", categoryId: "c-pass", notes: "Passagem: saiu 10097,41 € a 19/11/2026 (TRF P/ EMPRESA B)" },
      { movementId: "out1", categoryId: "c-pass", notes: "Passagem: entrou 10097,41 € a 17/11/2026 (TRF. P/O EMPRESA A)" },
    ]);
  });

  it("recusa um par que o relatório não sugere (não mexe em nada)", async () => {
    const movements = new FakeMovements();
    const uc = new ConfirmPassThroughUseCase(new FakeToClassify({ unclassified: [], passThroughCandidates: [candidate] }), new FakeCategory(), movements);
    await expect(uc.execute({ organizationId, year: 2026, month: 11, creditId: "in1", debitId: "outro" })).rejects.toBeInstanceOf(InvalidPassThroughError);
    expect(movements.justified).toEqual([]);
  });
});
