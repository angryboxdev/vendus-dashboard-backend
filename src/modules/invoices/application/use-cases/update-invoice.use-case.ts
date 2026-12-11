import type {
  UpdateInvoicePort,
  UpdateInvoiceCommand,
  InvoiceDTO,
} from "../../domain/ports/in/invoice.ports.js";
import type { InvoiceRepositoryPort } from "../../domain/ports/out/invoice-repository.port.js";
import type { InvoiceLineRepositoryPort } from "../../domain/ports/out/invoice-line-repository.port.js";
import type { PayableEntryWritePort } from "../../domain/ports/out/payable-entry-write.port.js";
import type { InvoiceReconciliationCleanupPort } from "../../domain/ports/out/invoice-reconciliation-cleanup.port.js";
import type { InvoiceStockReviewStatusReadPort } from "../../domain/ports/out/invoice-stock-review-status-read.port.js";
import type { InvoiceStockReviewDraftDeletePort } from "../../domain/ports/out/invoice-stock-review-draft-delete.port.js";
import { InvoiceNotFoundError, DuplicateInvoiceError, InvoicePayableSettledError, InvoiceVersionConflictError, AllocationsNotReconciledError } from "../../domain/errors.js";
import type { InvoiceAllocationRepositoryPort } from "../../domain/ports/out/invoice-allocation-repository.port.js";
import type { InvoiceAuditPort } from "../../domain/ports/out/invoice-audit.port.js";
import { auditSnapshot } from "./shared-audit.js";
import type { UpdateInvoiceData } from "../../domain/entities/invoice.js";
import { toInvoiceDTO } from "./shared.js";
import { guardAgainstBlockingStockReview } from "./shared-stock-review-guard.js";
import { claimFiscalIdentity } from "./shared-fiscal-identity.js";
import type { FiscalIdentityPort } from "../../domain/ports/out/fiscal-identity.port.js";
import type { SupplierLookupPort } from "../../domain/ports/out/supplier-lookup.port.js";

export class UpdateInvoiceUseCase implements UpdateInvoicePort {
  constructor(
    private readonly invoiceRepo: InvoiceRepositoryPort,
    private readonly lineRepo: InvoiceLineRepositoryPort,
    private readonly payableWrite: PayableEntryWritePort,
    private readonly reconciliationCleanup: InvoiceReconciliationCleanupPort,
    private readonly stockReviewStatusRead: InvoiceStockReviewStatusReadPort,
    private readonly stockReviewDraftDelete: InvoiceStockReviewDraftDeletePort,
    private readonly fiscal: FiscalIdentityPort,
    private readonly supplierLookup: SupplierLookupPort,
    private readonly audit: InvoiceAuditPort,
    private readonly allocationRepo: InvoiceAllocationRepositoryPort,
  ) {}

  async execute(command: UpdateInvoiceCommand): Promise<InvoiceDTO> {
    const existing = await this.invoiceRepo.findById(command.organizationId, command.id);
    if (!existing) throw new InvoiceNotFoundError(command.id);
    if (command.expectedVersion !== undefined && command.expectedVersion !== existing.version) {
      throw new InvoiceVersionConflictError(existing.id, existing.version);
    }

    // Validar duplicado se o número da fatura for alterado
    if (command.invoiceNumber !== undefined && command.invoiceNumber !== existing.invoiceNumber) {
      const nif = existing.supplierNifSnapshot;
      if (nif) {
        const dup = await this.invoiceRepo.findDuplicateByNif(command.organizationId, command.invoiceNumber, nif, command.id);
        if (dup) throw new DuplicateInvoiceError(command.invoiceNumber, existing.supplierName);
      } else if (existing.supplierId) {
        const dup = await this.invoiceRepo.findDuplicate(command.organizationId, command.invoiceNumber, existing.supplierId, command.id);
        if (dup) throw new DuplicateInvoiceError(command.invoiceNumber, existing.supplierName);
      }
    }

    // Módulo Stock (Compra por rever, D10) — mudar o impacto em stock pode
    // tornar órfã uma revisão já criada para esta fatura; ver
    // `shared-stock-review-guard`. Só corre quando o valor realmente muda —
    // reenviar o mesmo override nunca deve pedir confirmação.
    if (command.stockReviewOverride !== undefined && command.stockReviewOverride !== existing.stockReviewOverride) {
      await guardAgainstBlockingStockReview({
        organizationId: command.organizationId,
        invoiceId: command.id,
        // «Não entra no stock» escolhido agora é a própria confirmação (a compra por aplicar sai do Stock).
        confirmRemoveStockReview: command.confirmRemoveStockReview || command.stockReviewOverride === "force_skip",
        actor: command.actor ?? "system",
        statusRead: this.stockReviewStatusRead,
        draftDelete: this.stockReviewDraftDelete,
      });
    }

    const data: UpdateInvoiceData = {};
    if (command.supplierId !== undefined) data.supplierId = command.supplierId;
    if (command.supplierName !== undefined) data.supplierName = command.supplierName;
    if (command.supplierNifSnapshot !== undefined) data.supplierNifSnapshot = command.supplierNifSnapshot;
    if (command.invoiceNumber !== undefined) data.invoiceNumber = command.invoiceNumber;
    if (command.invoiceDate !== undefined) data.invoiceDate = new Date(command.invoiceDate);
    if (command.dueDate !== undefined) data.dueDate = command.dueDate ? new Date(command.dueDate) : null;
    if (command.isDirectDebit !== undefined) data.isDirectDebit = command.isDirectDebit;
    if (command.directDebitDate !== undefined) data.directDebitDate = command.directDebitDate ? new Date(command.directDebitDate) : null;
    if (command.subtotalWithoutVat !== undefined) data.subtotalWithoutVat = command.subtotalWithoutVat;
    if (command.totalVat !== undefined) data.totalVat = command.totalVat;
    if (command.totalWithVat !== undefined) data.totalWithVat = command.totalWithVat;
    // Bug corrigido: o tipo de documento chegava no comando mas nunca era aplicado.
    if (command.documentType !== undefined) data.documentType = command.documentType;
    if (command.notes !== undefined) data.notes = command.notes;
    if (command.attachmentUrl !== undefined) data.attachmentUrl = command.attachmentUrl;
    if (command.costCenterGroupId !== undefined) data.costCenterGroupId = command.costCenterGroupId;
    if (command.costCenterCategoryId !== undefined) data.costCenterCategoryId = command.costCenterCategoryId;
    if (command.financialType !== undefined) data.financialType = command.financialType;
    if (command.affectsDre !== undefined) data.affectsDre = command.affectsDre;
    if (command.affectsCashflow !== undefined) data.affectsCashflow = command.affectsCashflow;
    if (command.affectsProfitability !== undefined) data.affectsProfitability = command.affectsProfitability;
    if (command.currency !== undefined) data.currency = command.currency;
    // Bug corrigido: estes dois campos chegavam no comando mas nunca eram
    // aplicados a `data` — mudar "Impacto no stock" numa fatura já
    // finalizada não tinha nenhum efeito (ver README, Design decisions).
    if (command.stockReviewOverride !== undefined) data.stockReviewOverride = command.stockReviewOverride;
    if (command.stockReviewOverrideReason !== undefined) data.stockReviewOverrideReason = command.stockReviewOverrideReason;

    let updated = existing.update(data);
    if (existing.lineDetailMode === "by_values" && updated.subtotalWithoutVat !== existing.subtotalWithoutVat) {
      const allocated = (await this.allocationRepo.findByInvoiceId(command.organizationId, existing.id)).reduce((s, a) => s + a.netCents, 0);
      const remainingCents = Math.abs(updated.subtotalWithoutVat) - allocated;
      if (remainingCents !== 0) {
        throw new AllocationsNotReconciledError("a base líquida mudou — reveja a repartição «Por valores» antes de gravar", { remainingCents, issues: [{ code: "not_distributed" }] });
      }
    }
    // Corrigir a identidade (número, NIF, fornecedor, tipo) de uma fatura já finalizada passa pela identidade
    // fiscal partilhada: a nova chave não pode pertencer a outro documento (task v1.2 §1.2).
    const finalized = existing.status !== "draft_ai" && existing.status !== "pending_review";
    const identityChanged =
      updated.invoiceNumber !== existing.invoiceNumber || updated.supplierNifSnapshot !== existing.supplierNifSnapshot || updated.supplierId !== existing.supplierId || updated.documentType !== existing.documentType;
    if (finalized && identityChanged && !updated.obligation) {
      const fiscal = await claimFiscalIdentity(this.fiscal, this.supplierLookup, command.organizationId, command.actor ?? "sistema", updated, { notADuplicate: command.notADuplicate === true });
      if (fiscal.linkedToStock && updated.stockReviewOverride !== "force_skip") updated = updated.update({ stockReviewOverride: "force_skip", stockReviewOverrideReason: "Documento já movimentado no Stock (importação feita no Stock) — sem nova revisão." });
    }
    // Uma obrigação por documento (task v1.2 §1.2): total/vencimento acompanham a conta a pagar em aberto;
    // já paga → recusa (corrigir por NC/ajuste), para não ficar dívida desalinhada em silêncio.
    const amountChanged = updated.totalWithVat !== existing.totalWithVat;
    const dueChanged = (updated.dueDate?.getTime() ?? null) !== (existing.dueDate?.getTime() ?? null);
    let syncPayable = false;
    if (finalized && (amountChanged || dueChanged)) {
      const state = await this.payableWrite.activeStatusOf(command.organizationId, existing.id);
      if (state === "settled" && amountChanged) throw new InvoicePayableSettledError(existing.id);
      syncPayable = state === "open";
    }

    // Bloqueio otimista atómico: só uma escrita concorrente passa.
    const version = await this.invoiceRepo.claimVersion(command.organizationId, existing.id, command.expectedVersion ?? null);
    if (version === null) throw new InvoiceVersionConflictError(existing.id, null);
    updated = updated.withVersion(version);
    await this.invoiceRepo.update(command.organizationId, updated);
    await this.audit.record(command.organizationId, { invoiceId: existing.id, action: "update", actor: command.actor ?? "sistema", origin: "manual", reason: command.reason?.trim() || null, before: auditSnapshot(existing), after: auditSnapshot(updated) });
    if (syncPayable) await this.payableWrite.syncOpenForInvoice(command.organizationId, updated.id, { amount: updated.totalWithVat, dueDate: updated.dueDate });

    // Propagar costCenterCategoryId às linhas quando o campo é enviado — só em «Única», onde a categoria
    // da fatura é a das linhas. Em «Por artigo»/«Por valores» cada linha tem a sua: o `null` que o editor
    // envia na fatura apagava a classificação de todas as linhas (FT 61707).
    if (command.costCenterCategoryId !== undefined && updated.lineDetailMode === "simple") {
      await this.lineRepo.updateCostCenterCategoryForInvoice(command.organizationId, updated.id, updated.costCenterCategoryId);
    }

    // Propagar novo número às tabelas denormalizadas (payable_entries e bank_movement_entity_links)
    if (command.invoiceNumber !== undefined && command.invoiceNumber !== existing.invoiceNumber) {
      await this.payableWrite.renumberByInvoiceId(command.organizationId, updated.id, updated.invoiceNumber);
      await this.reconciliationCleanup.renumberLinksForInvoice(
        command.organizationId,
        updated.id,
        `${updated.supplierName} — ${updated.invoiceNumber}`,
      );
    }

    return toInvoiceDTO(updated);
  }
}
