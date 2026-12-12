import type { CreateCostCenterCategoryPort } from "./domain/ports/in/cost-center-category.ports.js";
import type { Router } from "express";
import { createScopedQuery } from "../../infra/scoped-db/scoped-query.js";
import type { GetCostCenterCatalogPort } from "./domain/ports/in/cost-center-catalog.port.js";
import type { InvoiceLookupsPort } from "./domain/ports/in/invoice-lookups.port.js";
import { InvoiceLookupsUseCase } from "./application/use-cases/invoice-lookups.use-case.js";
import { SupabaseInvoiceLookupsAdapter } from "./adapters/out/supabase-invoice-lookups.adapter.js";
import { GetCostCenterCatalogUseCase } from "./application/use-cases/get-cost-center-catalog.use-case.js";
import { SupabaseCostCenterCatalogAdapter } from "./adapters/out/supabase-cost-center-catalog.adapter.js";
import type { CreateSupplierPort, GetSupplierPort, ListSuppliersPort, UpdateSupplierPort } from "./domain/ports/in/supplier.ports.js";
import type { ListCostCenterCategoriesPort } from "./domain/ports/in/cost-center-category.ports.js";

import { SupabaseCostCenterGroupRepository } from "./adapters/out/supabase-cost-center-group.repository.js";
import { SupabaseLocationReadAdapter } from "./adapters/out/supabase-location-read.adapter.js";
import { SupabaseSupplierLocationRuleRepository } from "./adapters/out/supabase-supplier-location-rule.repository.js";
import { SupplierLocationRulesUseCases } from "./application/use-cases/supplier-location-rules.use-cases.js";
import type { SupplierLocationRulesPort } from "./domain/ports/in/supplier-location-rules.ports.js";
import { SupabaseCostCenterCategoryRepository } from "./adapters/out/supabase-cost-center-category.repository.js";
import { SupabaseSupplierRepository } from "./adapters/out/supabase-supplier.repository.js";
import { GetSupplierPlanningSummaryUseCase } from "./application/use-cases/get-supplier-planning-summary.use-case.js";
import {
  BankStatementsInvoicePaymentReadAdapter,
  OwnersSupplierInvoiceStatsAdapter,
  OwnersSupplierPlanningReadAdapter,
} from "./adapters/out/owner-reads.adapters.js";
import { SupabaseSupplierStockReadAdapter } from "./adapters/out/supabase-supplier-stock-read.adapter.js";
import type { SupplierInvoicesReadPort } from "../invoices/domain/ports/in/supplier-read.port.js";
import type { InvoicePaymentLinksPort } from "../bank-statements/domain/ports/in/supplier-statement-read.ports.js";
import { SupabaseChannelRepository } from "./adapters/out/supabase-channel.repository.js";
import { SupabaseOrganizationIdentityRepository } from "./adapters/out/supabase-organization-identity.repository.js";
import { SupabaseSupplierDeliveryScheduleRepository } from "./adapters/out/supabase-supplier-delivery-schedule.repository.js";

import { ListCostCenterGroupsUseCase } from "./application/use-cases/list-cost-center-groups.use-case.js";
import { GetCostCenterGroupUseCase } from "./application/use-cases/get-cost-center-group.use-case.js";
import { CreateCostCenterGroupUseCase } from "./application/use-cases/create-cost-center-group.use-case.js";
import { UpdateCostCenterGroupUseCase } from "./application/use-cases/update-cost-center-group.use-case.js";
import { ToggleCostCenterGroupStatusUseCase } from "./application/use-cases/toggle-cost-center-group-status.use-case.js";

import { ListCostCenterCategoriesUseCase } from "./application/use-cases/list-cost-center-categories.use-case.js";
import { GetCostCenterCategoryUseCase } from "./application/use-cases/get-cost-center-category.use-case.js";
import { CreateCostCenterCategoryUseCase } from "./application/use-cases/create-cost-center-category.use-case.js";
import { UpdateCostCenterCategoryUseCase } from "./application/use-cases/update-cost-center-category.use-case.js";
import { ToggleCostCenterCategoryStatusUseCase } from "./application/use-cases/toggle-cost-center-category-status.use-case.js";
import { SeedDefaultCostCentersUseCase } from "./application/use-cases/seed-default-cost-centers.use-case.js";

import { CreateSupplierUseCase } from "./application/use-cases/create-supplier.use-case.js";
import { UpdateSupplierUseCase } from "./application/use-cases/update-supplier.use-case.js";
import { ToggleSupplierStatusUseCase } from "./application/use-cases/toggle-supplier-status.use-case.js";
import { ListSuppliersUseCase } from "./application/use-cases/list-suppliers.use-case.js";
import { GetSupplierUseCase } from "./application/use-cases/get-supplier.use-case.js";
import { ListSuppliersWithStatsUseCase } from "./application/use-cases/list-suppliers-with-stats.use-case.js";
import { GetSuppliersKpisUseCase } from "./application/use-cases/get-suppliers-kpis.use-case.js";
import { GetSupplierDetailUseCase } from "./application/use-cases/get-supplier-detail.use-case.js";
import { GetSupplierStatementUseCase } from "./application/use-cases/get-supplier-statement.use-case.js";
import { ListChannelsUseCase } from "./application/use-cases/list-channels.use-case.js";
import { GetOrganizationIdentityUseCase } from "./application/use-cases/get-organization-identity.use-case.js";
import { ListSupplierDeliverySchedulesUseCase } from "./application/use-cases/list-supplier-delivery-schedules.use-case.js";
import { UpsertSupplierDeliveryScheduleUseCase } from "./application/use-cases/upsert-supplier-delivery-schedule.use-case.js";

import { FinancialBaseController } from "./adapters/in/financial-base.controller.js";
import type { ListSupplierDeliverySchedulesPort } from "./domain/ports/in/supplier-delivery-schedule.ports.js";

/**
 * Subcategorias, fornecedores e identidade da organização para o módulo invoices (F6b-6). Fábrica à parte
 * para os comandos (ex.: conferência das faturas) a poderem usar sem o módulo completo.
 */
export function createInvoiceLookups(): InvoiceLookupsPort {
  return new InvoiceLookupsUseCase(new SupabaseInvoiceLookupsAdapter(createScopedQuery));
}

/**
 * Composition root do módulo financial-base.
 *
 * Único lugar que conhece as implementações concretas dos adapters.
 * Use cases e domínio apenas conhecem interfaces (ports).
 *
 * Segue D2: os adapters de saída não guardam um `SupabaseClient` — recebem o
 * factory `createScopedQuery` injectado aqui e constroem um `ScopedQuery`
 * escopado por chamada. A organização já não é resolvida por uma constante
 * fixa deste módulo (o antigo `DEFAULT_ORG_ID`) — chega como parâmetro
 * explícito em cada porta, vinda do `orgId` da claim verificada
 * (`req.auth.orgId`) nos caminhos autenticados, e do `UNATTENDED_SCOPE`
 * (`src/infra/scoped-db/unattended-scope.ts`, D6) em qualquer caminho sem
 * utilizador.
 */
/**
 * `owners`: faturas (invoices) e pagamentos (bank-statements) do fornecedor pelas portas dos donos (F6b-8),
 * pelas fábricas `createSupplierInvoicesRead()`/`createInvoicePaymentLinks()` — este módulo é criado antes deles.
 */
export function createFinancialBaseModule(owners: {
  supplierInvoices: SupplierInvoicesReadPort;
  invoicePayments: InvoicePaymentLinksPort;
}): {
  router: Router;
  createSupplier: CreateSupplierPort;
  listCostCenterCategories: ListCostCenterCategoriesPort;
  /** Módulo loans: criar a categoria «Juros e encargos de financiamento» quando faltar. */
  createCostCenterCategory: CreateCostCenterCategoryPort;
  /** Módulo Stock — Compra por rever (D10): preferência de stock do fornecedor. */
  getSupplier: GetSupplierPort;
  /** Módulo Stock — Planeamento (D10): calendário de entrega por fornecedor×loja. */
  listSupplierDeliverySchedules: ListSupplierDeliverySchedulesPort;
  /** Módulo bank-statements (D10): identificar fornecedor por nome na liquidação agrupada. */
  listSuppliers: ListSuppliersPort;
  /** F2 v1.2: exceções por loja (sugestão de envio para Stock e centro de custo). */
  supplierLocationRules: SupplierLocationRulesPort;
  /** Módulo invoices (D10): logótipo do fornecedor tirado das faturas. */
  updateSupplier: UpdateSupplierPort;
  /** Módulo cash-flow: catálogo de centros de custo do Fluxo de caixa / DRE (F6b-3). */
  getCostCenterCatalog: GetCostCenterCatalogPort;
} {
  // Adapters de saída
  const groupRepository = new SupabaseCostCenterGroupRepository(createScopedQuery);
  const categoryRepository = new SupabaseCostCenterCategoryRepository(createScopedQuery);
  const supplierRepository = new SupabaseSupplierRepository(createScopedQuery);
  // Stock: «porta aberta» — ainda lê as tabelas do Stock; trocar o adapter quando se tratar desse módulo.
  const supplierStock = new SupabaseSupplierStockReadAdapter(createScopedQuery);
  const supplierInvoiceStats = new OwnersSupplierInvoiceStatsAdapter(owners.supplierInvoices, supplierStock);
  const invoicePaymentRead = new BankStatementsInvoicePaymentReadAdapter(owners.invoicePayments);
  const channelRepository = new SupabaseChannelRepository(createScopedQuery);
  const organizationIdentityRepository = new SupabaseOrganizationIdentityRepository(createScopedQuery);
  const supplierDeliveryScheduleRepository = new SupabaseSupplierDeliveryScheduleRepository(createScopedQuery);
  const locationRead = new SupabaseLocationReadAdapter(createScopedQuery);
  const supplierLocationRuleRepository = new SupabaseSupplierLocationRuleRepository(createScopedQuery);

  // Use cases — grupos de centros de custo
  const listCostCenterGroups = new ListCostCenterGroupsUseCase(groupRepository);
  const getCostCenterGroup = new GetCostCenterGroupUseCase(groupRepository);
  const createCostCenterGroup = new CreateCostCenterGroupUseCase(groupRepository);
  const updateCostCenterGroup = new UpdateCostCenterGroupUseCase(groupRepository);
  const toggleCostCenterGroupStatus = new ToggleCostCenterGroupStatusUseCase(groupRepository);

  // Use cases — subcategorias de centros de custo
  const listCostCenterCategories = new ListCostCenterCategoriesUseCase(categoryRepository);
  const getCostCenterCategory = new GetCostCenterCategoryUseCase(categoryRepository);
  const createCostCenterCategory = new CreateCostCenterCategoryUseCase(
    groupRepository,
    categoryRepository,
  );
  const updateCostCenterCategory = new UpdateCostCenterCategoryUseCase(categoryRepository);
  const toggleCostCenterCategoryStatus = new ToggleCostCenterCategoryStatusUseCase(
    categoryRepository,
  );
  const seedDefaultCostCenters = new SeedDefaultCostCentersUseCase(
    groupRepository,
    categoryRepository,
  );

  // Use cases — canais
  const listChannels = new ListChannelsUseCase(channelRepository);

  // Use cases — identidade da organização
  const getOrganizationIdentity = new GetOrganizationIdentityUseCase(organizationIdentityRepository);

  // Use cases — calendário de entrega de fornecedores (módulo Stock — Planeamento)
  const listSupplierDeliverySchedules = new ListSupplierDeliverySchedulesUseCase(supplierDeliveryScheduleRepository);
  const upsertSupplierDeliverySchedule = new UpsertSupplierDeliveryScheduleUseCase(supplierDeliveryScheduleRepository);

  // Use cases — fornecedores
  const createSupplier = new CreateSupplierUseCase(supplierRepository, categoryRepository, locationRead);
  const updateSupplier = new UpdateSupplierUseCase(supplierRepository, categoryRepository, locationRead);
  const supplierLocationRules = new SupplierLocationRulesUseCases(supplierRepository, supplierLocationRuleRepository, categoryRepository, locationRead);
  const toggleSupplierStatus = new ToggleSupplierStatusUseCase(supplierRepository);
  const listSuppliers = new ListSuppliersUseCase(supplierRepository);
  const getSupplier = new GetSupplierUseCase(supplierRepository);
  const listSuppliersWithStats = new ListSuppliersWithStatsUseCase(
    supplierRepository,
    supplierInvoiceStats,
  );
  const getSuppliersKpis = new GetSuppliersKpisUseCase(supplierRepository, supplierInvoiceStats);
  const getSupplierDetail = new GetSupplierDetailUseCase(supplierRepository, supplierInvoiceStats);
  const getSupplierStatement = new GetSupplierStatementUseCase(
    supplierRepository,
    supplierInvoiceStats,
    invoicePaymentRead,
  );

  // Adapter de entrada (HTTP)
  const controller = new FinancialBaseController(
    listCostCenterGroups,
    getCostCenterGroup,
    createCostCenterGroup,
    updateCostCenterGroup,
    toggleCostCenterGroupStatus,
    listCostCenterCategories,
    getCostCenterCategory,
    createCostCenterCategory,
    updateCostCenterCategory,
    toggleCostCenterCategoryStatus,
    seedDefaultCostCenters,
    createSupplier,
    updateSupplier,
    toggleSupplierStatus,
    listSuppliers,
    getSupplier,
    listSuppliersWithStats,
    getSuppliersKpis,
    getSupplierDetail,
    getSupplierStatement,
    listChannels,
    getOrganizationIdentity,
    listSupplierDeliverySchedules,
    upsertSupplierDeliverySchedule,
    supplierLocationRules,
    new GetSupplierPlanningSummaryUseCase(supplierRepository, new OwnersSupplierPlanningReadAdapter(createScopedQuery, owners.supplierInvoices, supplierStock)),
  );

  return {
    createCostCenterCategory,
    router: controller.router,
    createSupplier,
    listCostCenterCategories,
    getSupplier,
    listSupplierDeliverySchedules,
    listSuppliers,
    supplierLocationRules,
    updateSupplier,
    getCostCenterCatalog: new GetCostCenterCatalogUseCase(new SupabaseCostCenterCatalogAdapter(createScopedQuery)),
  };
}
