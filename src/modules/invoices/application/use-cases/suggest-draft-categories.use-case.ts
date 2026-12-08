import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { AiExtractionResult } from "../../domain/entities/ai-extraction-result.js";
import { InvoiceNotFoundError } from "../../domain/errors.js";
import type { InvoiceLineRepositoryPort } from "../../domain/ports/out/invoice-line-repository.port.js";
import type { InvoiceRepositoryPort } from "../../domain/ports/out/invoice-repository.port.js";
import type { SupplierLookupPort } from "../../domain/ports/out/supplier-lookup.port.js";
import type { LineCategorySuggester } from "./shared-line-categories.js";

const DRAFT = new Set(["draft_ai", "pending_review"]);
/** Depósito/caução/vasilhame pela descrição (linhas antigas não guardam o tipo lido do documento). */
const DEPOSIT = /^\s*(dep[oó]sito|cau[cç][aã]o|vasilhame|tara)\b/i;

export interface DraftCategorySuggestion {
  lineId: string;
  categoryId: string;
  source: string | null;
}

/**
 * Sugerir categorias num rascunho (pedido do utilizador, 2026-12-06: «faz sentido eu revisar apenas»).
 * Preenche SÓ as linhas sem categoria, com a mesma sugestão da importação (histórico do fornecedor,
 * palavras-chave, IA e, por fim, a categoria habitual do fornecedor). Nunca muda uma categoria já
 * escolhida; linhas em conflito no histórico ficam por decidir. Serve os rascunhos antigos, que
 * entraram antes de a importação sugerir, e o ecrã chama-o ao abrir a revisão.
 */
export class SuggestDraftCategoriesUseCase {
  constructor(
    private readonly invoices: Pick<InvoiceRepositoryPort, "findById">,
    private readonly lines: Pick<InvoiceLineRepositoryPort, "findByInvoiceId" | "updateLine">,
    private readonly suppliers: Pick<SupplierLookupPort, "findById">,
    private readonly suggester: Pick<LineCategorySuggester, "suggest">,
  ) {}

  async execute(organizationId: OrganizationId, invoiceId: string): Promise<{ suggestions: DraftCategorySuggestion[] }> {
    const inv = await this.invoices.findById(organizationId, invoiceId);
    if (!inv) throw new InvoiceNotFoundError(invoiceId);
    if (!DRAFT.has(inv.status)) return { suggestions: [] };
    const all = await this.lines.findByInvoiceId(organizationId, invoiceId);
    // Linhas sem categoria e com descrição (uma linha acrescentada para acertar o total tem de ser descrita pelo utilizador).
    const targets = all.filter((l) => l.costCenterCategoryId === null && l.description.trim() !== "");
    if (!targets.length) return { suggestions: [] };
    const supplier = inv.supplierId ? await this.suppliers.findById(organizationId, inv.supplierId).catch(() => null) : null;
    const extraction = { lines: targets.map((l) => ({ description: l.description, meta: { kind: DEPOSIT.test(l.description) ? "deposit" : "product", supplierCode: null } })) } as unknown as AiExtractionResult;
    const classifications = await this.suggester.suggest(organizationId, supplier, extraction).catch(() => []);
    const suggestions: DraftCategorySuggestion[] = [];
    for (const c of classifications) {
      const line = targets[c.index];
      if (!line || !c.categoryId || c.conflict) continue;
      await this.lines.updateLine(organizationId, line.classify({ costCenterCategoryId: c.categoryId }));
      suggestions.push({ lineId: line.id, categoryId: c.categoryId, source: c.source ?? null });
    }
    return { suggestions };
  }
}
