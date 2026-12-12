import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { CategorySnapshot } from "../../domain/entities/invoice-line.js";
import type { CategoryLookup, CostCenterCategoryReaderPort } from "../../domain/ports/out/cost-center-category-reader.port.js";
import type { CategoryCatalogReadPort } from "../../domain/ports/out/line-classification.ports.js";
import type { CatalogEntry } from "../../domain/services/classification/line-classifier.js";
import type { SupplierLookupPort, SupplierSummary } from "../../domain/ports/out/supplier-lookup.port.js";
import type { OrganizationIdentityReadPort } from "../../domain/ports/out/organization-identity-read.port.js";
import type { InvoiceBankLink, InvoiceBankLinksReadPort } from "../../domain/ports/out/invoice-bank-links-read.port.js";
import type { InvoiceReconciliationCleanupPort } from "../../domain/ports/out/invoice-reconciliation-cleanup.port.js";
import type { LedgerPayable, PayablesLedgerReadPort } from "../../domain/ports/out/payables-ledger-read.port.js";
import type { RecurrenceCategoryHintPort } from "../../domain/ports/out/recurrence-category-hint.port.js";
import type { InvoiceLookupsPort } from "../../../financial-base/domain/ports/in/invoice-lookups.port.js";
import type { InvoiceBankAccessPort } from "../../../bank-statements/domain/ports/in/invoice-bank-access.port.js";
import type { PayableInvoiceSupportPort } from "../../../payable-entries/domain/ports/in/invoice-support.port.js";
import type { SupplierCategoryHintPort } from "../../../payable-recurrences/domain/ports/in/supplier-category-hint.port.js";

/**
 * F6b-6: o módulo invoices lê (e, na limpeza ao apagar, escreve) os dados de outros módulos pelas portas de
 * entrada dos donos (ligadas em `server.ts`), nunca pelas tabelas. O SQL foi movido sem alterações.
 */

/** Subcategorias — financial-base. */
export class FinancialBaseCategoryReaderAdapter implements CostCenterCategoryReaderPort {
  constructor(private readonly lookups: InvoiceLookupsPort) {}

  findById(organizationId: OrganizationId, id: string): Promise<CategorySnapshot | null> {
    return this.lookups.categoryRules(organizationId, id);
  }

  findManyByIds(organizationId: OrganizationId, ids: string[]): Promise<CategoryLookup[]> {
    return this.lookups.categoriesByIds(organizationId, ids);
  }
}

/** Catálogo de categorias para a classificação das linhas — financial-base. */
export class FinancialBaseCategoryCatalogAdapter implements CategoryCatalogReadPort {
  constructor(private readonly lookups: InvoiceLookupsPort) {}

  list(organizationId: OrganizationId): Promise<CatalogEntry[]> {
    return this.lookups.categoryCatalog(organizationId);
  }
}

/** Fornecedores — financial-base. */
export class FinancialBaseSupplierLookupAdapter implements SupplierLookupPort {
  constructor(private readonly lookups: InvoiceLookupsPort) {}

  findByNif(organizationId: OrganizationId, nif: string): Promise<SupplierSummary | null> {
    return this.lookups.supplierByNif(organizationId, nif);
  }

  findById(organizationId: OrganizationId, id: string): Promise<SupplierSummary | null> {
    return this.lookups.supplierById(organizationId, id);
  }

  findByName(organizationId: OrganizationId, query: string): Promise<SupplierSummary[]> {
    return this.lookups.suppliersByName(organizationId, query);
  }

  findAll(organizationId: OrganizationId): Promise<SupplierSummary[]> {
    return this.lookups.allSuppliers(organizationId);
  }
}

/** NIF e fuso da organização — financial-base. */
export class FinancialBaseOrganizationIdentityAdapter implements OrganizationIdentityReadPort {
  constructor(private readonly lookups: InvoiceLookupsPort) {}

  getNif(organizationId: OrganizationId): Promise<string | null> {
    return this.lookups.organizationNif(organizationId);
  }

  getTimezone(organizationId: OrganizationId): Promise<string> {
    return this.lookups.organizationTimezone(organizationId);
  }
}

/** Movimentos associados a uma fatura — bank-statements. */
export class BankStatementsInvoiceLinksAdapter implements InvoiceBankLinksReadPort {
  constructor(private readonly bank: InvoiceBankAccessPort) {}

  listForInvoice(organizationId: OrganizationId, invoiceId: string): Promise<InvoiceBankLink[]> {
    return this.bank.listLinksForInvoice(organizationId, invoiceId);
  }
}

/** Fatura apagada ou renumerada → ligações do banco — bank-statements (escrita feita pelo dono). */
export class BankStatementsReconciliationCleanupAdapter implements InvoiceReconciliationCleanupPort {
  constructor(private readonly bank: InvoiceBankAccessPort) {}

  removeLinksForInvoice(organizationId: OrganizationId, invoiceId: string): Promise<void> {
    return this.bank.removeLinksForInvoice(organizationId, invoiceId);
  }

  renumberLinksForInvoice(organizationId: OrganizationId, invoiceId: string, newLabel: string): Promise<void> {
    return this.bank.renumberLinksForInvoice(organizationId, invoiceId, newLabel);
  }
}

/** Razão de contas a pagar — payable-entries (contas) + bank-statements (valores ligados). */
export class OwnersPayablesLedgerAdapter implements PayablesLedgerReadPort {
  constructor(
    private readonly payables: PayableInvoiceSupportPort,
    private readonly bank: InvoiceBankAccessPort,
  ) {}

  listActivePayables(organizationId: OrganizationId): Promise<LedgerPayable[]> {
    return this.payables.listActivePayables(organizationId);
  }

  allocatedByEntity(organizationId: OrganizationId): Promise<{ invoice: Map<string, number>; payable: Map<string, number> }> {
    return this.bank.allocatedByEntity(organizationId);
  }
}

/** Sugestão de categoria pelas recorrências do fornecedor — payable-recurrences. */
export class PayableRecurrencesCategoryHintAdapter implements RecurrenceCategoryHintPort {
  constructor(private readonly hint: SupplierCategoryHintPort) {}

  forSupplier(organizationId: OrganizationId, supplierId: string): Promise<{ categoryId: string; recurrenceName: string } | null> {
    return this.hint.forSupplier(organizationId, supplierId);
  }
}
