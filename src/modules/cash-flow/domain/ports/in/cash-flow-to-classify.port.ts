import type { OrganizationId } from "../../../../../kernel/organization-id.js";
import type { CashFlowToClassify } from "../../entities/cash-flow.js";
import type { GetCashFlowParams } from "./get-cash-flow.port.js";

/** Por classificar no mês, com os descritivos do extrato (permissão de Bancos). */
export interface GetCashFlowToClassifyPort {
  toClassify(params: GetCashFlowParams): Promise<CashFlowToClassify>;
}

export interface ConfirmPassThroughCommand {
  organizationId: OrganizationId;
  /** Mês da entrada (onde a passagem foi sugerida). */
  year: number;
  month: number;
  creditId: string;
  debitId: string;
}

/** Confirma uma passagem: entrada e saída ficam na categoria «Passagens» e deixam de contar no fluxo. */
export interface ConfirmPassThroughPort {
  execute(command: ConfirmPassThroughCommand): Promise<void>;
}
