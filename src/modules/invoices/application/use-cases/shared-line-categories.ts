import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { AiExtractionResult } from "../../domain/entities/ai-extraction-result.js";
import type { ClassifyInvoiceLinesPort } from "../../domain/ports/in/classify-invoice-lines.port.js";
import type { RecurrenceCategoryHintPort } from "../../domain/ports/out/recurrence-category-hint.port.js";
import type { SupplierSummary } from "../../domain/ports/out/supplier-lookup.port.js";
import type { LineClassification } from "../../domain/services/classification/line-classifier.js";

/** Linhas criadas a partir do QR fiscal (`qrRateLines`). */
const QR_LINE = /\(QR fiscal\)$/;

/**
 * Categoria sugerida por linha (E3): regras, histórico e IA (`classifyLines`) e, para as linhas que
 * ficam sem nada, a categoria por defeito do fornecedor ou a das suas recorrências. A mesma peça
 * serve a importação e «Ler linhas» (2026-12-06): as linhas lidas depois chegam já classificadas.
 * Nunca faz falhar quem a chama.
 */
export class LineCategorySuggester {
  constructor(
    private readonly classifyLines: ClassifyInvoiceLinesPort | null,
    private readonly recurrenceCategoryHint: RecurrenceCategoryHintPort | null,
  ) {}

  async suggest(
    organizationId: OrganizationId,
    supplier: SupplierSummary | null,
    extraction: AiExtractionResult,
    opts: {
      /** Lida só pelo QR: as linhas são as bases por taxa, nada para classificar — só o recurso. */
      qrOnly?: boolean;
      /** Fornecedores das outras faturas do mesmo documento de pagamento (categoria de recurso). */
      documentSupplierIds?: string[];
    } = {},
  ): Promise<LineClassification[]> {
    const classified = opts.qrOnly ? [] : await this.classify(organizationId, supplier?.id ?? null, extraction);
    return this.withCategoryFallback(organizationId, supplier, extraction, classified, opts.documentSupplierIds ?? []);
  }

  private async classify(organizationId: OrganizationId, supplierId: string | null, extraction: AiExtractionResult): Promise<LineClassification[]> {
    if (!this.classifyLines || extraction.lines.length === 0) return [];
    try {
      const lines = extraction.lines.map((l, index) => ({ index, kind: l.meta?.kind ?? ("product" as const), supplierCode: l.meta?.supplierCode ?? null, description: l.description }));
      return (await this.classifyLines.execute(organizationId, { supplierId, lines })).classifications;
    } catch {
      return [];
    }
  }

  /**
   * Linhas que nenhuma regra/histórico/IA classificou (ex.: linhas lidas do QR fiscal, sem descrição
   * útil): categoria por defeito do fornecedor ou, sem ela, a sub-categoria das recorrências deste
   * fornecedor. Linhas em conflito ficam para rever.
   */
  private async withCategoryFallback(
    organizationId: OrganizationId,
    supplier: SupplierSummary | null,
    extraction: AiExtractionResult,
    classifications: LineClassification[],
    documentSupplierIds: string[],
  ): Promise<LineClassification[]> {
    // Sem fornecedor reconhecido só vale a recorrência do mesmo documento de pagamento (ex.: resíduos de
    // um emitente ainda por criar no cadastro, no documento das águas).
    if ((!supplier && !documentSupplierIds.length) || !extraction.lines.length) return classifications;

    let fallback: { categoryId: string; source: "supplier_default" | "recurrence"; evidence: string } | null = null;
    if (supplier?.defaultCostCenterCategoryId) {
      fallback = { categoryId: supplier.defaultCostCenterCategoryId, source: "supplier_default", evidence: `Categoria por defeito do fornecedor ${supplier.name}.` };
    } else if (this.recurrenceCategoryHint) {
      const ids = supplier ? [supplier.id, ...documentSupplierIds.filter((id) => id !== supplier.id)] : documentSupplierIds;
      for (const supplierId of ids) {
        const hint = await this.recurrenceCategoryHint.forSupplier(organizationId, supplierId).catch(() => null);
        if (!hint) continue;
        const why = supplierId === supplier?.id ? "deste fornecedor" : "do mesmo documento de pagamento";
        fallback = { categoryId: hint.categoryId, source: "recurrence", evidence: `Categoria da recorrência «${hint.recurrenceName}» ${why}.` };
        break;
      }
    }
    if (!fallback) return classifications;

    const unresolved = extraction.lines
      .map((l, index) => ({ l, index }))
      .filter(({ l, index }) => {
        const c = classifications.find((x) => x.index === index);
        if (!c) return true;
        // A recorrência do fornecedor (serviço único — água, luz…) é escolha do utilizador para este
        // fornecedor: vale mais do que palavras-chave genéricas («água» → Bebidas, pensada para garrafas)
        // e do que a IA. Nas linhas do QR (sem descrição útil) também a categoria do fornecedor vale mais
        // do que a IA. O histórico (linhas já confirmadas deste fornecedor) vale sempre mais.
        if (fallback!.source === "recurrence" && (c.source === "ai" || c.source === "keyword")) return true;
        if (c.source === "ai" && QR_LINE.test(l.description)) return true;
        return c.categoryId === null && !c.conflict;
      })
      .map(({ index }) => index);
    if (!unresolved.length) return classifications;
    const filled = unresolved.map((index) => ({ index, ...fallback! }));
    return [...classifications.filter((c) => !unresolved.includes(c.index)), ...filled];
  }
}
