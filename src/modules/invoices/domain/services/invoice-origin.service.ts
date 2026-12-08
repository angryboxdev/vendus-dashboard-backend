import type { Invoice } from "../entities/invoice.js";
import { parseAtQr } from "./reading/fiscal-qr.js";
import { qrVatRows } from "./reading/qr-rates.js";

/**
 * Como a fatura entrou e como foi lida (fase 2, B4). Função pura sobre o que já está guardado: nada
 * é inventado — sem registo, «unknown».
 */

export type OriginChannel = "email" | "photo" | "upload" | "manual";
export type ReadingSourceView = "qr_at" | "layout" | "ai" | "unknown";

export interface QrVatView {
  /** Taxa em % (0 = isento/não sujeito); null quando o QR não permite saber a taxa com certeza. */
  rate: number | null;
  baseCents: number;
  vatCents: number;
}

export interface InvoiceReadingView {
  source: ReadingSourceView;
  /** Base e IVA por taxa tal como no QR da AT (só quando há QR guardado). */
  qrVat: QrVatView[] | null;
}

export function originChannel(inv: Pick<Invoice, "intakeSource" | "source">): OriginChannel {
  if (inv.intakeSource === "email") return "email";
  if (inv.source === "image_import") return "photo";
  if (inv.source === "pdf_import") return "upload";
  return "manual";
}

/** Ordem dos campos do QR (A…H, I1…I8, J…, K…, L…S): o leitor exige começar por A, B, C. */
const qrKeyOrder = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });

export function readingView(inv: Pick<Invoice, "readingSource" | "fiscalQrFields" | "source">): InvoiceReadingView {
  const fields = inv.fiscalQrFields;
  let qrVat: QrVatView[] | null = null;
  if (fields && Object.keys(fields).length > 0) {
    const text = Object.keys(fields).sort(qrKeyOrder).map((k) => `${k}:${fields[k]}`).join("*");
    const parsed = parseAtQr(text);
    if (parsed.ok) {
      qrVat = qrVatRows(parsed.qr).map((r) => ({ rate: r.rate === "?" ? null : Number(r.rate), baseCents: r.baseCents, vatCents: r.vatCents }));
    }
  }
  const source: ReadingSourceView =
    inv.readingSource === "ai" ? "ai" : inv.readingSource === "deterministic" ? (qrVat ? "qr_at" : "layout") : "unknown";
  return { source, qrVat };
}
