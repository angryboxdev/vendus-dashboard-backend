import { InvoiceLine } from "../../domain/entities/invoice-line.js";
import type {
  ConfirmImportedInvoicePort,
  ConfirmImportedInvoiceCommand,
  NewSupplierCommand,
  InvoiceDTO,
} from "../../domain/ports/in/invoice.ports.js";
import type { InvoiceRepositoryPort } from "../../domain/ports/out/invoice-repository.port.js";
import type { InvoiceLineRepositoryPort } from "../../domain/ports/out/invoice-line-repository.port.js";
import type { PayableEntryWritePort } from "../../domain/ports/out/payable-entry-write.port.js";
import type { SupplierCreatePort } from "../../domain/ports/out/supplier-create.port.js";
import type { SupplierHintPort } from "../../domain/ports/out/supplier-hint.port.js";
import type { StockDecisionNotifyPort } from "../../domain/ports/out/stock-decision-notify.port.js";
import { normalizeSupplierName } from "../../domain/utils/supplier-name.js";
import { normalizeNif } from "../../domain/utils/nif.js";
import { InvoiceNotFoundError, DuplicateInvoiceError, InvoiceVersionConflictError } from "../../domain/errors.js";
import type { InvoiceAuditPort } from "../../domain/ports/out/invoice-audit.port.js";
import { auditSnapshot } from "./shared-audit.js";
import { toInvoiceDTO } from "./shared.js";
import { claimFiscalIdentity } from "./shared-fiscal-identity.js";
import type { FiscalIdentityPort } from "../../domain/ports/out/fiscal-identity.port.js";
import type { SupplierLookupPort } from "../../domain/ports/out/supplier-lookup.port.js";
import type { InvoiceAmountsWritePort } from "../../domain/ports/out/invoice-amounts-write.port.js";
import { reconcileForFinalize, storedLineCommand, withStoredReadingTexts } from "./shared-amounts.js";
import { keepLinesUnderStockReview, releaseStockReviewWhenSkipped, type StockLockedLinesDeps } from "./shared-stock-locked-lines.js";
import type { FillSupplierLogosPort } from "../../domain/ports/in/supplier-logo.ports.js";
import type { StockRoutingPort } from "../../domain/ports/out/stock-routing.port.js";
import { resolveStockRouting } from "./shared-stock-routing.js";
import type { CostCenterCategoryReaderPort } from "../../domain/ports/out/cost-center-category-reader.port.js";
import type { InvoiceAllocationRepositoryPort } from "../../domain/ports/out/invoice-allocation-repository.port.js";
import type { InvoiceAllocation } from "../../domain/entities/invoice-allocation.js";
import { buildAllocations, toLineDetailMode } from "./shared-financial-mode.js";

export class ConfirmImportedInvoiceUseCase implements ConfirmImportedInvoicePort {
  constructor(
    private readonly invoiceRepo: InvoiceRepositoryPort,
    private readonly lineRepo: InvoiceLineRepositoryPort,
    private readonly payableWrite: PayableEntryWritePort,
    private readonly supplierCreate: SupplierCreatePort,
    private readonly supplierHint: SupplierHintPort,
    private readonly stockDecisionNotify: StockDecisionNotifyPort,
    private readonly fiscal: FiscalIdentityPort,
    private readonly supplierLookup: SupplierLookupPort,
    private readonly amountsWrite: InvoiceAmountsWritePort,
    private readonly audit: InvoiceAuditPort,
    private readonly stockRouting: StockRoutingPort,
    private readonly categoryReader: CostCenterCategoryReaderPort,
    private readonly allocationRepo: InvoiceAllocationRepositoryPort,
    /** F3c: linhas já em Compras por rever (opcional nos testes antigos). */
    private readonly stockLines?: StockLockedLinesDeps,
    /** Logótipo do fornecedor a partir desta fatura, se ainda não tiver (opcional nos testes antigos). */
    private readonly supplierLogos?: Pick<FillSupplierLogosPort, "fillForSupplier">,
  ) {}

  async execute(command: ConfirmImportedInvoiceCommand): Promise<InvoiceDTO> {
    const existing = await this.invoiceRepo.findById(command.organizationId, command.id);
    if (!existing) throw new InvoiceNotFoundError(command.id);
    if (command.expectedVersion !== undefined && command.expectedVersion !== existing.version) {
      throw new InvoiceVersionConflictError(existing.id, existing.version);
    }

    if (existing.status !== "draft_ai" && existing.status !== "pending_review") {
      throw new Error(
        `Cannot confirm invoice with status "${existing.status}". Expected draft_ai or pending_review.`,
      );
    }

    // Fornecedor novo (tem precedência sobre supplierId). Um NIF = um fornecedor: se já existe um com o
    // mesmo NIF, usa-se esse. Senão, só é criado depois de todas as verificações (duplicado, identidade
    // fiscal, valores) — uma confirmação recusada nunca deixa um fornecedor órfão.
    let resolvedSupplierId = command.supplierId;
    let resolvedSupplierName = command.supplierName;
    let pendingNewSupplier: NewSupplierCommand | null = null;
    if (command.newSupplier) {
      const nif = command.newSupplier.nif ? normalizeNif(command.newSupplier.nif) : "";
      const sameNif = nif ? await this.supplierLookup.findByNif(command.organizationId, nif.toUpperCase()) : null;
      if (sameNif) {
        resolvedSupplierId = sameNif.id;
        resolvedSupplierName = resolvedSupplierName ?? sameNif.name;
      } else {
        pendingNewSupplier = command.newSupplier;
        resolvedSupplierId = undefined;
        resolvedSupplierName = resolvedSupplierName ?? command.newSupplier.name;
      }
    }

    // Apply user corrections and transition to pending
    const confirmData: Parameters<typeof existing.confirmImport>[0] = {};
    if (resolvedSupplierId !== undefined) confirmData.supplierId = resolvedSupplierId;
    if (pendingNewSupplier) confirmData.supplierId = null; // o fornecedor sugerido pela leitura deixa de valer
    if (resolvedSupplierName !== undefined) confirmData.supplierName = resolvedSupplierName;
    if (command.supplierNifSnapshot !== undefined) confirmData.supplierNifSnapshot = command.supplierNifSnapshot;
    // Fornecedor ainda por criar: o NIF dele é o do documento (verificações de duplicado e identidade fiscal).
    if (pendingNewSupplier?.nif && !confirmData.supplierNifSnapshot && !existing.supplierNifSnapshot) confirmData.supplierNifSnapshot = pendingNewSupplier.nif;
    if (command.invoiceNumber !== undefined) confirmData.invoiceNumber = command.invoiceNumber;
    if (command.invoiceDate !== undefined) confirmData.invoiceDate = new Date(command.invoiceDate);
    if (command.dueDate !== undefined) confirmData.dueDate = command.dueDate ? new Date(command.dueDate) : null;
    if (command.isDirectDebit !== undefined) confirmData.isDirectDebit = command.isDirectDebit;
    if (command.directDebitDate !== undefined) confirmData.directDebitDate = command.directDebitDate ? new Date(command.directDebitDate) : null;
    if (command.subtotalWithoutVat !== undefined) confirmData.subtotalWithoutVat = command.subtotalWithoutVat;
    if (command.totalVat !== undefined) confirmData.totalVat = command.totalVat;
    if (command.totalWithVat !== undefined) confirmData.totalWithVat = command.totalWithVat;
    if (command.documentType !== undefined) confirmData.documentType = command.documentType;
    if (command.notes !== undefined) confirmData.notes = command.notes;
    if (command.costCenterGroupId !== undefined) confirmData.costCenterGroupId = command.costCenterGroupId;
    if (command.costCenterCategoryId !== undefined) confirmData.costCenterCategoryId = command.costCenterCategoryId;
    if (command.financialType !== undefined) confirmData.financialType = command.financialType;
    if (command.affectsDre !== undefined) confirmData.affectsDre = command.affectsDre;
    if (command.affectsCashflow !== undefined) confirmData.affectsCashflow = command.affectsCashflow;
    if (command.affectsProfitability !== undefined) confirmData.affectsProfitability = command.affectsProfitability;
    if (command.currency !== undefined) confirmData.currency = command.currency;
    if (command.stockReviewOverride !== undefined) confirmData.stockReviewOverride = command.stockReviewOverride;
    if (command.stockReviewOverrideReason !== undefined) confirmData.stockReviewOverrideReason = command.stockReviewOverrideReason;

    let confirmed = existing.confirmImport(confirmData);
    if (command.markAsPaid) {
      const paidAt = command.paidAt ? new Date(command.paidAt) : (confirmed.invoiceDate ?? new Date());
      confirmed = confirmed.markPaid(paidAt);
    }

    // F3c: linhas já em Compras por rever ficam (só a classificação muda); mudá-las exige confirmação.
    const storedBefore = await this.lineRepo.findByInvoiceId(command.organizationId, confirmed.id);
    // «Não entra no stock» escolhido agora: retira a compra ainda por aplicar das Compras por rever.
    await releaseStockReviewWhenSkipped(this.stockLines, { organizationId: command.organizationId, invoiceId: confirmed.id, override: command.stockReviewOverride, actor: command.actor ?? "sistema" });
    const kept = await keepLinesUnderStockReview(this.stockLines, {
      organizationId: command.organizationId,
      invoiceId: confirmed.id,
      storedLines: storedBefore,
      lineCommands: command.lines,
      confirmRemoveStockReview: command.confirmRemoveStockReview || command.stockReviewOverride === "force_skip",
      actor: command.actor ?? "sistema",
    });
    const requestLines = kept ? undefined : command.lines;

    // Textos lidos do documento (preço com todas as casas, quantidade, desconto): as linhas reenviadas
    // sem eles herdam-nos da linha gravada igual; as gravadas sem pedido recalculam-se com eles.
    const storedAmounts = storedBefore.length ? await this.amountsWrite.read(command.organizationId, confirmed.id).catch(() => null) : null;

    // Linhas confirmadas (novas) + as que o rascunho já tinha.
    const lineCommands = withStoredReadingTexts(requestLines ?? [], storedBefore, storedAmounts);
    const newLines: InvoiceLine[] = lineCommands.map((lc) => {
      const lineProps: Parameters<typeof InvoiceLine.create>[0] = {
        invoiceId: confirmed.id,
        description: lc.description,
        quantity: lc.quantity,
        unitCostWithoutVat: lc.unitCostWithoutVat,
        vatRate: lc.vatRate,
        vatAmount: lc.vatAmount,
        totalWithVat: lc.totalWithVat,
      };
      if (lc.type !== undefined) lineProps.type = lc.type;
      if (lc.costCenterCategoryId !== undefined) lineProps.costCenterCategoryId = lc.costCenterCategoryId;
      if (lc.unit !== undefined) lineProps.unit = lc.unit;
      if (lc.affectsDre !== undefined) lineProps.affectsDre = lc.affectsDre;
      if (lc.affectsCashflow !== undefined) lineProps.affectsCashflow = lc.affectsCashflow;
      if (lc.affectsProfitability !== undefined) lineProps.affectsProfitability = lc.affectsProfitability;
      if (lc.locationId !== undefined) lineProps.locationId = lc.locationId;
      return InvoiceLine.create(lineProps);
    });
    // Linhas do rascunho («Guardar rascunho», F2): as enviadas no pedido substituem-nas; sem `lines` mantêm-se.
    const draftLines = kept ?? (await this.lineRepo.findByInvoiceId(command.organizationId, confirmed.id));
    const replaceStored = requestLines !== undefined && draftLines.length > 0;
    const storedLines = requestLines !== undefined ? [] : draftLines;

    // Motor único de valores (task v1.2 §1.3): o servidor recalcula; não reconcilia ao cêntimo → não
    // finaliza (o rascunho fica como estava, nada foi gravado ainda).
    const amounts = reconcileForFinalize(
      confirmed,
      // Linhas mantidas pela revisão de Stock: os valores do pedido (descontos, textos) servem para as recalcular.
      [...storedLines.map((line, i) => ({ line, cmd: kept ? command.lines?.[i] : storedLineCommand(line, storedAmounts) })), ...newLines.map((line, i) => ({ line, cmd: lineCommands[i] }))],
      command.amounts,
    );
    confirmed = amounts.invoice;
    const reconciledStored = amounts.lines.slice(0, storedLines.length);
    const lines = amounts.lines.slice(storedLines.length);

    // Modo financeiro (F2 §2.2). As linhas reais ficam guardadas em qualquer modo; «Por valores» exige
    // repartições que somem a base líquida ao cêntimo (não são artigos; o IVA fica no quadro por taxa).
    const mode = toLineDetailMode(command.financialMode) ?? (lineCommands.length > 0 ? "detailed" : existing.lineDetailMode);
    let allocations: InvoiceAllocation[] = [];
    if (mode === "by_values") {
      allocations = (await buildAllocations(this.categoryReader, command.organizationId, confirmed.id, command.allocations ?? [], Math.abs(confirmed.subtotalWithoutVat), true)).allocations;
      confirmed = confirmed.update({ costCenterGroupId: null, costCenterCategoryId: null });
    }
    confirmed = confirmed.setLineDetailMode(mode);

    // Duplicate check — hard block, exclude this invoice itself. Prefer the
    // resolved supplierId (reliable regardless of NIF extraction); fall back
    // to the supplier NIF snapshot when no supplier is linked yet.
    if (confirmed.invoiceNumber) {
      const duplicate = confirmed.supplierId
        ? await this.invoiceRepo.findDuplicate(command.organizationId, confirmed.invoiceNumber, confirmed.supplierId, confirmed.id)
        : confirmed.supplierNifSnapshot
          ? await this.invoiceRepo.findDuplicateByNif(command.organizationId, confirmed.invoiceNumber, confirmed.supplierNifSnapshot, confirmed.id)
          : null;
      if (duplicate) throw new DuplicateInvoiceError(confirmed.invoiceNumber, confirmed.supplierName);
    }

    // Identidade fiscal partilhada (task v1.2 §1.2): reserva antes de finalizar.
    // Já movimentado no Stock → completa o mesmo documento sem nova revisão de stock.
    // Obrigações (Finanças/Segurança Social, E3b-2) não são documentos de compra: sem identidade fiscal de
    // faturas nem Stock (os duplicados são controlados ao criar o rascunho, pela referência e valor).
    const fiscal = confirmed.obligation
      ? { linkedToStock: false }
      : await claimFiscalIdentity(this.fiscal, this.supplierLookup, command.organizationId, command.actor ?? "sistema", confirmed, {
          notADuplicate: command.notADuplicate === true,
          ...(command.completeStockIdentityId && { completeStockIdentityId: command.completeStockIdentityId }),
        });
    if (fiscal.linkedToStock && confirmed.stockReviewOverride !== "force_skip") {
      confirmed = confirmed.update({ stockReviewOverride: "force_skip", stockReviewOverrideReason: "Documento já movimentado no Stock (importação feita no Stock) — sem nova revisão." });
    }

    // «Enviar para Stock» (F2 §2.1): decisão explícita ou predefinição aplicada; «Decidir» sem escolha → recusa.
    if (!confirmed.obligation) confirmed = (await resolveStockRouting(this.stockRouting, this.supplierLookup, command.organizationId, confirmed, [...reconciledStored, ...lines])).invoice;

    // Todas as verificações passaram: agora sim, cria o fornecedor novo e liga-o à fatura.
    if (pendingNewSupplier) {
      const created = await this.supplierCreate.create(command.organizationId, pendingNewSupplier);
      resolvedSupplierId = created.id;
      confirmed = confirmed.update({ supplierId: created.id, supplierName: command.supplierName ?? created.name });
    }

    // Bloqueio otimista atómico: dois cliques/sessões a confirmar o mesmo rascunho → só um passa.
    const version = await this.invoiceRepo.claimVersion(command.organizationId, existing.id, command.expectedVersion ?? existing.version);
    if (version === null) throw new InvoiceVersionConflictError(existing.id, null);
    confirmed = confirmed.withVersion(version);
    await this.invoiceRepo.update(command.organizationId, confirmed);

    // Guardar hint nome→fornecedor para importações futuras.
    // Usa o nome extraído pela IA (pre-confirm) para que nomes ligeiramente
    // diferentes do mesmo fornecedor sejam reconhecidos automaticamente.
    if (resolvedSupplierId && existing.supplierName) {
      const normalizedName = normalizeSupplierName(existing.supplierName);
      if (normalizedName.length > 0) {
        await this.supplierHint.save(command.organizationId, normalizedName, resolvedSupplierId);
      }
    }

    // Linhas (valores já recalculados pelo motor) e repartições «Por valores».
    if (replaceStored) await this.lineRepo.deleteByInvoiceId(command.organizationId, confirmed.id);
    if (lines.length > 0) {
      await this.lineRepo.saveAll(command.organizationId, lines);
    }
    for (const l of reconciledStored) await this.lineRepo.updateLine(command.organizationId, l);
    await this.amountsWrite.save(command.organizationId, confirmed.id, amounts.record);
    if (mode === "by_values" || command.allocations !== undefined) {
      await this.allocationRepo.replaceForInvoice(command.organizationId, confirmed.id, allocations);
    }
    const finalInvoice = confirmed;
    const allLines = [...reconciledStored, ...lines];

    // Propagar costCenterCategoryId da fatura para todas as linhas existentes
    if (finalInvoice.costCenterCategoryId !== null) {
      await this.lineRepo.updateCostCenterCategoryForInvoice(
        command.organizationId,
        finalInvoice.id,
        finalInvoice.costCenterCategoryId,
      );
    }

    // Create payable entry if explicitly requested and due date is set — nunca
    // para notas de crédito (não fazem sentido como "conta a pagar", e
    // PayableEntry.amount exige > 0, o que rebentaria com o total negativo).
    if (command.saveAsPayable && finalInvoice.dueDate && finalInvoice.documentType !== "credit_note") {
      await this.payableWrite.createForInvoice(command.organizationId, {
        invoiceId: finalInvoice.id,
        supplierId: finalInvoice.supplierId,
        supplierName: finalInvoice.supplierName,
        invoiceNumber: finalInvoice.invoiceNumber,
        dueDate: finalInvoice.dueDate,
        amount: finalInvoice.totalWithVat,
      });
      // Confirmada já paga: a conta a pagar nasce paga (antes ficava por pagar ao lado de uma fatura paga).
      if (finalInvoice.status === "paid" && finalInvoice.paidAt) {
        await this.payableWrite.markPaidByInvoiceId(command.organizationId, finalInvoice.id, finalInvoice.paidAt);
      }
    }

    const supplierCodes = new Map(amounts.record.lines.map((r) => [r.lineId, r.supplierItemCode ?? null] as const));
    try {
      await this.stockDecisionNotify.notifyInvoiceFinalized(command.organizationId, {
        invoiceId: finalInvoice.id,
        invoiceNumber: finalInvoice.invoiceNumber,
        invoiceDate: finalInvoice.invoiceDate.toISOString().slice(0, 10),
        supplierId: finalInvoice.supplierId,
        supplierName: finalInvoice.supplierName,
        supplierNif: finalInvoice.supplierNifSnapshot,
        override: finalInvoice.stockReviewOverride,
        overrideReason: finalInvoice.stockReviewOverrideReason,
        subtotalWithoutVat: finalInvoice.subtotalWithoutVat,
        totalVat: finalInvoice.totalVat,
        totalWithVat: finalInvoice.totalWithVat,
        // Todas as linhas reais seguem para o Stock, em qualquer modo financeiro (F2 §2.2).
        lines: allLines.map((l) => ({
          id: l.id,
          description: l.description,
          quantity: l.quantity,
          unit: l.unit,
          unitCostWithoutVat: l.unitCostWithoutVat,
          totalWithVat: l.totalWithVat,
          vatAmount: l.vatAmount,
          supplierItemCode: supplierCodes.get(l.id) ?? null,
          costCenterCategoryId: l.costCenterCategoryId ?? finalInvoice.costCenterCategoryId,
          locationId: l.locationId,
        })),
        actor: null,
      });
    } catch (e) {
      console.error("[invoices] falha ao notificar stock-purchase-review (ignorada, sweep fará retry):", e);
    }

    // Logótipo do fornecedor (só se ainda não tiver): em segundo plano — ler o PDF não atrasa nem falha a confirmação.
    if (this.supplierLogos && finalInvoice.supplierId && finalInvoice.attachmentUrl) {
      void this.supplierLogos.fillForSupplier(command.organizationId, finalInvoice.supplierId, finalInvoice.id).catch((e) => {
        console.error("[invoices] logótipo do fornecedor não gravado (ignorado):", e);
      });
    }

    await this.audit.record(command.organizationId, { invoiceId: finalInvoice.id, action: "confirm", actor: command.actor ?? "sistema", origin: "import", reason: null, before: auditSnapshot(existing), after: auditSnapshot(finalInvoice) });

    return toInvoiceDTO(finalInvoice, allLines, undefined, false, allocations);
  }
}
