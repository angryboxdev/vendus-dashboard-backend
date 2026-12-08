import type { OrganizationId } from "../../../../../kernel/organization-id.js";
import type { DeliveryPlatformKey, DreParameters, ResolvedDreParameters } from "../../entities/dre-parameters.js";

/** Parâmetros da DRE de um mês (próprios, herdados ou de omissão). */
export interface GetDreParametersPort {
  execute(params: { organizationId: OrganizationId; year: number; month: number }): Promise<ResolvedDreParameters>;
}

/** Grava os parâmetros da DRE de um mês (taxas e marketing das plataformas). */
export interface SaveDreParametersPort {
  execute(params: {
    organizationId: OrganizationId;
    year: number;
    month: number;
    parameters: DreParameters;
    updatedBy: string | null;
  }): Promise<ResolvedDreParameters>;
}

/**
 * Lança no fim do mês o que a AirMenu não dá: ads (marketing, sem IVA) e mercadoria oferecida (a preço
 * de venda, sem IVA) por plataforma. Mantém as taxas do mês (ou herda-as) e marca o mês como lançado.
 */
export interface SaveDreDeliveryExtrasPort {
  execute(params: {
    organizationId: OrganizationId;
    year: number;
    month: number;
    marketingNetCents: Partial<Record<DeliveryPlatformKey, number>>;
    offeredNetCents: Partial<Record<DeliveryPlatformKey, number>>;
    updatedBy: string | null;
  }): Promise<ResolvedDreParameters>;
}
