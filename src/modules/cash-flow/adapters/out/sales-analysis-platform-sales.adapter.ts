import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { GetStoredMonthTotalsPort } from "../../../sales-analysis/domain/ports/in/sales-analysis.ports.js";
import type { DeliverySalesAnalysis } from "../../domain/entities/dre.js";
import type { PlatformSalesReadPort } from "../../domain/ports/out/platform-sales-read.port.js";

/**
 * Ponte para a Análise de Vendas (D10): totais guardados do mês nos canais da AirMenu (Uber Eats, Glovo,
 * Bolt Food). Só lê a cache — nunca pede à AirMenu; o Mapa muda quando a Análise de Vendas é atualizada.
 */
export class SalesAnalysisPlatformSalesAdapter implements PlatformSalesReadPort {
  constructor(private readonly getTotals: GetStoredMonthTotalsPort) {}

  async forMonth(organizationId: OrganizationId, year: number, month: number): Promise<DeliverySalesAnalysis> {
    const t = await this.getTotals.execute({ organizationId, source: "airmenu", month: `${year}-${String(month).padStart(2, "0")}` });
    return {
      closedDays: t.closedDays,
      storedDays: t.storedDays,
      platforms: t.channels.map((c) => ({ platform: c.channel, grossCents: c.grossCents, netCents: c.netCents, orders: c.count })),
    };
  }
}
