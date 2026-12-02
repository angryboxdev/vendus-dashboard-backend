import { DELIVERY_PLATFORMS, type DeliveryPlatformKey, type DreParameters, type ResolvedDreParameters } from "../../domain/entities/dre-parameters.js";
import type { GetDreParametersPort, SaveDreDeliveryExtrasPort, SaveDreParametersPort } from "../../domain/ports/in/dre-parameters.port.js";
import type { DreParametersRepositoryPort } from "../../domain/ports/out/dre-parameters-repository.port.js";
import type { OrganizationId } from "../../../../kernel/organization-id.js";
import { cashFlowPeriod } from "../../domain/services/cash-flow-period.js";
import { resolveDreParameters, validateDreParameters } from "../../domain/services/dre-parameters.service.js";

const todayIso = () => new Date().toISOString().slice(0, 10);

/** Valor por plataforma; o que faltar vale 0. */
const platformCents = (v: Partial<Record<DeliveryPlatformKey, number>> | undefined): Record<DeliveryPlatformKey, number> =>
  Object.fromEntries(DELIVERY_PLATFORMS.map((k) => [k, v?.[k] ?? 0])) as Record<DeliveryPlatformKey, number>;

export class GetDreParametersUseCase implements GetDreParametersPort {
  constructor(
    private readonly repository: DreParametersRepositoryPort,
    private readonly today: () => string = todayIso,
  ) {}

  async execute({ organizationId, year, month }: { organizationId: OrganizationId; year: number; month: number }): Promise<ResolvedDreParameters> {
    cashFlowPeriod(year, month, this.today());
    const { own, previous } = await this.repository.forMonth(organizationId, year, month);
    return resolveDreParameters(own, previous);
  }
}

export class SaveDreParametersUseCase implements SaveDreParametersPort {
  constructor(
    private readonly repository: DreParametersRepositoryPort,
    private readonly today: () => string = todayIso,
  ) {}

  async execute(params: {
    organizationId: OrganizationId;
    year: number;
    month: number;
    parameters: DreParameters;
    updatedBy: string | null;
  }): Promise<ResolvedDreParameters> {
    const { organizationId, year, month, parameters, updatedBy } = params;
    cashFlowPeriod(year, month, this.today());
    // A mercadoria oferecida e o «já lançado» têm ecrã próprio: quem não os envia mantém os do mês.
    const own = parameters.offeredNetCents === undefined || parameters.deliveryExtrasConfirmed === undefined
      ? (await this.repository.forMonth(organizationId, year, month)).own
      : null;
    const clean: DreParameters = {
      deliverySalesVatPct: parameters.deliverySalesVatPct,
      platformCommissionPct: parameters.platformCommissionPct,
      platformCommissionVatPct: parameters.platformCommissionVatPct,
      commissionOnGross: parameters.commissionOnGross,
      marketingVatPct: parameters.marketingVatPct,
      cardFeePct: parameters.cardFeePct,
      expenseDefaultVatPct: parameters.expenseDefaultVatPct,
      marketingNetCents: {
        uber_eats: parameters.marketingNetCents?.uber_eats ?? 0,
        glovo: parameters.marketingNetCents?.glovo ?? 0,
        bolt_food: parameters.marketingNetCents?.bolt_food ?? 0,
      },
      offeredNetCents: platformCents(parameters.offeredNetCents ?? own?.offeredNetCents),
      deliveryExtrasConfirmed: parameters.deliveryExtrasConfirmed ?? own?.deliveryExtrasConfirmed ?? false,
      // Quem ainda não envia a despesa de empréstimos (frontend antigo) grava 0.
      loanExpenseCents: parameters.loanExpenseCents ?? 0,
      rentThresholdCents: parameters.rentThresholdCents ?? 0,
      rentVariablePct: parameters.rentVariablePct ?? 0,
    };
    validateDreParameters(clean);
    await this.repository.save(organizationId, year, month, clean, updatedBy);
    return { ...clean, source: "month" };
  }
}

/** Ads e mercadoria oferecida do mês (ver `SaveDreDeliveryExtrasPort`): só mexe nestes campos. */
export class SaveDreDeliveryExtrasUseCase implements SaveDreDeliveryExtrasPort {
  constructor(
    private readonly repository: DreParametersRepositoryPort,
    private readonly today: () => string = todayIso,
  ) {}

  async execute(params: {
    organizationId: OrganizationId;
    year: number;
    month: number;
    marketingNetCents: Partial<Record<DeliveryPlatformKey, number>>;
    offeredNetCents: Partial<Record<DeliveryPlatformKey, number>>;
    updatedBy: string | null;
  }): Promise<ResolvedDreParameters> {
    const { organizationId, year, month, updatedBy } = params;
    cashFlowPeriod(year, month, this.today());
    const { own, previous } = await this.repository.forMonth(organizationId, year, month);
    // Sem linha do mês, grava as taxas herdadas (ou de omissão) com os valores lançados.
    const { source: _source, ...base } = resolveDreParameters(own, previous);
    const next: DreParameters = {
      ...base,
      marketingNetCents: platformCents(params.marketingNetCents),
      offeredNetCents: platformCents(params.offeredNetCents),
      deliveryExtrasConfirmed: true,
    };
    validateDreParameters(next);
    await this.repository.save(organizationId, year, month, next, updatedBy);
    return { ...next, source: "month" };
  }
}
