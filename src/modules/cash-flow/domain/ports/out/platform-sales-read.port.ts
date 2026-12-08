import type { OrganizationId } from "../../../../../kernel/organization-id.js";
import type { DeliverySalesAnalysis } from "../../entities/dre.js";

/** Vendas das plataformas do mês guardadas na Análise de Vendas (nunca pede à AirMenu). */
export interface PlatformSalesReadPort {
  forMonth(organizationId: OrganizationId, year: number, month: number): Promise<DeliverySalesAnalysis>;
}
