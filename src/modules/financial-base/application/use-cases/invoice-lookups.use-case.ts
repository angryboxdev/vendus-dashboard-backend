import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type {
  CategoryCatalogEntryDto,
  CategoryLookupDto,
  CategoryRulesDto,
  InvoiceLookupsPort,
  SupplierLookupDto,
} from "../../domain/ports/in/invoice-lookups.port.js";
import type { InvoiceLookupsStorePort } from "../../domain/ports/out/invoice-lookups-store.port.js";

/** Porta de entrada das leituras das Faturas (F6b-6: o dono das tabelas lê). */
export class InvoiceLookupsUseCase implements InvoiceLookupsPort {
  constructor(private readonly store: InvoiceLookupsStorePort) {}

  categoryRules(organizationId: OrganizationId, id: string): Promise<CategoryRulesDto | null> {
    return this.store.categoryRules(organizationId, id);
  }

  categoriesByIds(organizationId: OrganizationId, ids: string[]): Promise<CategoryLookupDto[]> {
    return this.store.categoriesByIds(organizationId, ids);
  }

  categoryCatalog(organizationId: OrganizationId): Promise<CategoryCatalogEntryDto[]> {
    return this.store.categoryCatalog(organizationId);
  }

  supplierByNif(organizationId: OrganizationId, nif: string): Promise<SupplierLookupDto | null> {
    return this.store.supplierByNif(organizationId, nif);
  }

  supplierById(organizationId: OrganizationId, id: string): Promise<SupplierLookupDto | null> {
    return this.store.supplierById(organizationId, id);
  }

  suppliersByName(organizationId: OrganizationId, query: string): Promise<SupplierLookupDto[]> {
    return this.store.suppliersByName(organizationId, query);
  }

  allSuppliers(organizationId: OrganizationId): Promise<SupplierLookupDto[]> {
    return this.store.allSuppliers(organizationId);
  }

  supplierForHint(organizationId: OrganizationId, id: string): Promise<SupplierLookupDto | null> {
    return this.store.supplierForHint(organizationId, id);
  }

  organizationNif(organizationId: OrganizationId): Promise<string | null> {
    return this.store.organizationNif(organizationId);
  }

  organizationTimezone(organizationId: OrganizationId): Promise<string> {
    return this.store.organizationTimezone(organizationId);
  }
}
