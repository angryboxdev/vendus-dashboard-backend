import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ClassifyMovementPort } from "../../../bank-statements/domain/ports/in/bank-statement.ports.js";
import type { CreateCostCenterCategoryPort, ListCostCenterCategoriesPort } from "../../../financial-base/domain/ports/in/cost-center-category.ports.js";
import type { MovementJustifyPort, PassThroughCategoryPort } from "../../domain/ports/out/pass-through-classify.port.js";
import { isPassThroughCategoryName, PASS_THROUGH_CATEGORY_NAME } from "../../domain/services/cash-flow-activities.service.js";

/** Categoria «Passagens (entra e sai)» no grupo «Fora da DRE» (financial-base), com o próximo código FDR livre. */
export class FinancialBasePassThroughCategoryAdapter implements PassThroughCategoryPort {
  constructor(private readonly list: ListCostCenterCategoriesPort, private readonly create: CreateCostCenterCategoryPort) {}

  async ensure(organizationId: OrganizationId): Promise<{ groupId: string; categoryId: string }> {
    const all = await this.list.execute({ organizationId });
    const found = all.find((c) => isPassThroughCategoryName(c.name));
    if (found) return { groupId: found.groupId, categoryId: found.id };
    const fdr = all.filter((c) => /^FDR\.\d+$/.test(c.code));
    const groupId = fdr[0]?.groupId;
    if (!groupId) throw new Error("Não foi encontrado o grupo «Fora da DRE» para a categoria das passagens.");
    const next = Math.max(0, ...fdr.map((c) => Number(c.code.slice(4)))) + 1;
    const created = await this.create.execute({
      organizationId,
      groupId,
      code: `FDR.${String(next).padStart(2, "0")}`,
      name: PASS_THROUGH_CATEGORY_NAME,
      financialType: "transitory",
      affectsDre: false,
      affectsCashflow: false,
      affectsProfitability: false,
      vatDeductible: false,
    });
    return { groupId: created.groupId, categoryId: created.id };
  }
}

/** Justifica o movimento pela conciliação bancária (bank-statements), como faria o utilizador no painel. */
export class BankStatementsMovementJustifyAdapter implements MovementJustifyPort {
  constructor(private readonly classify: ClassifyMovementPort) {}

  async justify(organizationId: OrganizationId, movementId: string, input: { groupId: string; categoryId: string; notes: string }): Promise<void> {
    await this.classify.execute({
      organizationId,
      movementId,
      mode: "justify",
      justificationType: "recibo_comprovativo",
      costCenterGroupId: input.groupId,
      costCenterCategoryId: input.categoryId,
      notes: input.notes,
    });
  }
}
