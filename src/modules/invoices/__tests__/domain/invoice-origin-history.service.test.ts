import { Invoice } from "../../domain/entities/invoice.js";
import type { InvoiceAuditRecord } from "../../domain/ports/out/invoice-audit.port.js";
import { buildInvoiceHistory } from "../../domain/services/invoice-history.service.js";
import { originChannel, readingView } from "../../domain/services/invoice-origin.service.js";
import { splitAtQrFields } from "../../domain/services/reading/fiscal-qr.js";

const QR = "A:599999993*B:999999990*C:PT*D:FT*E:N*F:20261022*G:FT CPF/9999*H:ABCD-9*I1:PT*I3:100.00*I4:6.00*I7:190.00*I8:43.70*N:49.70*O:339.70*Q:ab12*R:192";

const base = () => Invoice.create({ supplierName: "Fornecedor", invoiceNumber: "FT 1", invoiceDate: new Date("2026-10-22"), subtotalWithoutVat: 29_000, totalVat: 4_970, totalWithVat: 33_970 });
const withProps = (extra: Record<string, unknown>) => Invoice.reconstitute({ ...(base() as unknown as { toProps(): object })["toProps"](), ...extra } as never);

describe("readingView / originChannel (fase 2, B4)", () => {
  it("QR guardado → «QR da AT» com o IVA por taxa; sem QR → modelo; IA; sem registo", () => {
    const qr = readingView({ readingSource: "deterministic", fiscalQrFields: splitAtQrFields(QR), source: "pdf_import" });
    expect(qr.source).toBe("qr_at");
    expect(qr.qrVat).toEqual([
      { rate: 6, baseCents: 10_000, vatCents: 600 },
      { rate: 23, baseCents: 19_000, vatCents: 4_370 },
    ]);
    expect(readingView({ readingSource: "deterministic", fiscalQrFields: null, source: "pdf_import" })).toEqual({ source: "layout", qrVat: null });
    expect(readingView({ readingSource: "ai", fiscalQrFields: null, source: "pdf_import" }).source).toBe("ai");
    expect(readingView({ readingSource: null, fiscalQrFields: null, source: "manual" })).toEqual({ source: "unknown", qrVat: null });
  });

  it("canal: email > fotografia > carregada > à mão", () => {
    expect(originChannel({ intakeSource: "email", source: "pdf_import" })).toBe("email");
    expect(originChannel({ intakeSource: null, source: "image_import" })).toBe("photo");
    expect(originChannel({ intakeSource: null, source: "pdf_import" })).toBe("upload");
    expect(originChannel({ intakeSource: null, source: "manual" })).toBe("manual");
  });
});

describe("buildInvoiceHistory (fase 2, B5)", () => {
  const audit = (action: InvoiceAuditRecord["action"], at: string, extra: Partial<InvoiceAuditRecord> = {}): InvoiceAuditRecord => ({ invoiceId: "x", action, actor: "ana@exemplo.pt", origin: "manual", reason: null, before: null, after: null, at, ...extra });

  it("com auditoria: lançada, alterada, pagamento parcial e movimento do banco, por ordem", () => {
    const inv = base();
    const h = buildInvoiceHistory(
      inv,
      [
        audit("create", "2026-10-23T09:00:00.000Z"),
        audit("payment", "2026-11-02T10:00:00.000Z", { after: { amountCents: 10_000, partial: true, channel: "off_bank", paidAt: "2026-11-02" } }),
        audit("update", "2026-10-24T09:00:00.000Z", { reason: "vencimento corrigido" }),
      ],
      [{ movementId: "m1", linkedAt: "2026-11-20T08:00:00.000Z", bookingDate: "2026-11-19", description: "TRF FORNECEDOR", amountCents: 23_970 }],
    );
    expect(h.map((e) => [e.kind, e.label, e.by, e.reconstructed])).toEqual([
      ["created", "Lançada à mão", "ana@exemplo.pt", false],
      ["updated", "Alterada: vencimento corrigido", "ana@exemplo.pt", false],
      ["payment", "Pagamento parcial de 100,00 € registado (fora do banco) a 02/11/2026", "ana@exemplo.pt", false],
      ["bank", "Movimento do banco associado: TRF FORNECEDOR (19/11/2026, 239,70 €)", null, false],
    ]);
  });

  it("fatura antiga sem auditoria: entrada e pagamento reconstruídos pela própria fatura, sem autor", () => {
    const inv = withProps({ intakeSource: "email", source: "pdf_import", createdAt: new Date("2026-10-23T09:00:00.000Z") }).markPaid(new Date("2026-10-30"), null, "bank_transfer");
    const h = buildInvoiceHistory(inv, [], []);
    expect(h.map((e) => [e.kind, e.label, e.by, e.reconstructed])).toEqual([
      ["received", "Recebida por email", null, true],
      ["payment", "Marcada como paga", null, true],
    ]);
  });
});
