import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { SupplierCategoryHintPort } from "../../domain/ports/in/supplier-category-hint.port.js";
import type { SupplierCategoryHintStorePort } from "../../domain/ports/out/supplier-category-hint-store.port.js";

/** Porta de entrada da sugestão de categoria para as Faturas (F6b-6: o dono da tabela lê). */
export class SupplierCategoryHintUseCase implements SupplierCategoryHintPort {
  constructor(private readonly store: SupplierCategoryHintStorePort) {}

  forSupplier(organizationId: OrganizationId, supplierId: string): Promise<{ categoryId: string; recurrenceName: string } | null> {
    return this.store.forSupplier(organizationId, supplierId);
  }
}
