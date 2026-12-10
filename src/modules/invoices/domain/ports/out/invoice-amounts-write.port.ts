import type { OrganizationId } from "../../../../../kernel/organization-id.js";
import type { LineReadingMeta } from "../../entities/ai-extraction-result.js";

/** Valores normalizados de uma linha (motor único) e os textos originais extraídos. */
export interface LineAmountsRecord {
  lineId: string;
  quantityText: string | null;
  unitPriceText: string | null;
  grossCents: number;
  discountKind: "pct" | "amount" | null;
  discountValue: number | null;
  discountCents: number;
  globalDiscountCents: number;
  netCents: number;
  /** E3: só presentes nas linhas vindas do pedido (ausentes = não mexer no que está gravado). */
  supplierItemCode?: string | null;
  readingMeta?: LineReadingMeta | null;
}

/** Valores do documento: bruto, descontos, quadro de IVA por taxa e diferença para a fatura. */
export interface InvoiceAmountsRecord {
  grossCents: number | null;
  discountCents: number | null;
  globalDiscountKind: "pct" | "amount" | null;
  globalDiscountValue: number | null;
  footerDiscountCents: number | null;
  adjustmentsCents: number;
  roundingAdjustmentCents: number;
  roundingAdjustmentReason: string | null;
  vatSummary: { rate: string; baseCents: number; vatCents: number }[] | null;
  differenceCents: number | null;
  /** Preenchido só quando reconciliado ao cêntimo e finalizado. */
  validatedAt: Date | null;
  lines: LineAmountsRecord[];
}

/**
 * Output port: grava as colunas de valores (task v1.2 §1.3) — separado do
 * repositório da fatura para não mexer no mapeamento legado das entidades.
 */
export interface InvoiceAmountsWritePort {
  save(organizationId: OrganizationId, invoiceId: string, record: InvoiceAmountsRecord): Promise<void>;
  /** Valores gravados (descontos, textos originais, ajustes) — para reabrir um rascunho sem perder nada. */
  read(organizationId: OrganizationId, invoiceId: string): Promise<StoredAmountsView | null>;
}

export interface StoredAmountsView {
  globalDiscountKind: "pct" | "amount" | null;
  globalDiscountValue: number | null;
  footerDiscountCents: number | null;
  adjustmentsCents: number;
  roundingAdjustmentCents: number;
  roundingAdjustmentReason: string | null;
  differenceCents: number | null;
  /** `grossCents`: bruto gravado da linha (resolve a quantidade pelo texto, ex.: «0,0000» gravada como 1). */
  lines: { lineId: string; quantityText: string | null; unitPriceText: string | null; grossCents?: number | null; discountKind: "pct" | "amount" | null; discountValue: number | null }[];
}
