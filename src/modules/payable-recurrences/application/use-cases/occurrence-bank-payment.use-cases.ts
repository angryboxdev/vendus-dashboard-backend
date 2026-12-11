import type { OccurrenceRepositoryPort } from "../../domain/ports/out/occurrence-repository.port.js";
import type { RecurrenceRepositoryPort } from "../../domain/ports/out/recurrence-repository.port.js";
import type { BankMovementLinkReadPort, LinkedBankMovement } from "../../domain/ports/out/bank-movement-link-read.port.js";
import type { RecurrenceOccurrence } from "../../domain/entities/recurrence-occurrence.js";
import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { Recurrence } from "../../domain/entities/recurrence.js";
import { OccurrenceGeneratorService } from "../../domain/services/occurrence-generator.service.js";
import type {
  ReopenOccurrenceFromBankCommand,
  ReopenOccurrenceFromBankPort,
  SettleOccurrenceFromBankCommand,
  SettleOccurrenceFromBankPort,
  SettleOccurrenceFromBankResult,
  SettleRecurrenceFromBankCommand,
  SettleRecurrenceFromBankPort,
  SettleRecurrenceFromBankResult,
  GetRecurrenceForBankRulePort,
  RecurrenceForBankRuleDTO, ListPayeeRecurrencesForBankPort, PayeeRecurrenceDTO } from "../../domain/ports/in/bank-payment.ports.js";

/** Marca no pagamento qual foi o movimento — é por ela que se sabe se o pode desfazer. */
export const bankPaymentNote = (movementId: string) => `Pago pela conciliação bancária [movimento ${movementId}]`;

const isBankPaymentNote = (notes: string | null) => notes?.startsWith("Pago pela conciliação bancária [movimento ") ?? false;

const sumCents = (movements: LinkedBankMovement[]) => movements.reduce((s, m) => s + Math.abs(m.amountCents), 0);

/**
 * O contrato pode ter deixado de exigir fatura (ou passado a exigir) depois de as ocorrências serem criadas:
 * uma ocorrência ainda em aberto segue o contrato antes de se decidir o pagamento (renda, 2026-12-11).
 */
async function followContract(
  recurrenceRepo: RecurrenceRepositoryPort | undefined,
  occurrenceRepo: OccurrenceRepositoryPort,
  organizationId: OrganizationId,
  occurrence: RecurrenceOccurrence,
  recurrence?: Recurrence | null,
): Promise<RecurrenceOccurrence> {
  const contract = recurrence ?? (recurrenceRepo ? await recurrenceRepo.findById(organizationId, occurrence.recurrenceId) : null);
  if (!contract) return occurrence;
  const synced = occurrence.syncRequireInvoice(contract.requireInvoice);
  if (synced !== occurrence) await occurrenceRepo.update(organizationId, synced);
  return synced;
}

/**
 * Mais um movimento numa ocorrência já paga pelo banco e sem fatura: soma-se ao real. O próprio movimento
 * ainda não está gravado como ligado (quem chama grava-o depois) — por isso conta à parte. `null` = não se aplica.
 */
async function addBankPayment(
  links: BankMovementLinkReadPort,
  occurrenceRepo: OccurrenceRepositoryPort,
  organizationId: OrganizationId,
  occurrence: RecurrenceOccurrence,
  movementId: string,
  amountCents: number | undefined,
): Promise<"added" | "already_counted" | null> {
  if (occurrence.status !== "paid" || occurrence.invoiceId !== null || !isBankPaymentNote(occurrence.paymentNotes)) return null;
  const linked = (await links.findByOccurrenceIds(organizationId, [occurrence.id])).get(occurrence.id) ?? [];
  if (occurrence.paymentNotes === bankPaymentNote(movementId) || linked.some((m) => m.id === movementId)) return "already_counted";
  if (amountCents === undefined) return "already_counted";
  // Base: o real já gravado (pagamentos desta versão) ou, nas pagas antes dela, a soma dos movimentos ligados.
  const base = occurrence.realAmountCents ?? sumCents(linked);
  await occurrenceRepo.update(organizationId, occurrence.setBankPaidAmount(base + Math.abs(amountCents)));
  return "added";
}

export class SettleOccurrenceFromBankUseCase implements SettleOccurrenceFromBankPort {
  constructor(
    private readonly occurrenceRepo: OccurrenceRepositoryPort,
    private readonly bankMovementLinkRead?: BankMovementLinkReadPort,
    private readonly recurrenceRepo?: RecurrenceRepositoryPort,
  ) {}

  async execute(command: SettleOccurrenceFromBankCommand): Promise<SettleOccurrenceFromBankResult> {
    const found = await this.occurrenceRepo.findById(command.organizationId, command.occurrenceId);
    if (!found || found.status === "cancelled") return "skipped";
    if (found.status === "paid") {
      if (!this.bankMovementLinkRead) return "already_paid";
      const added = await addBankPayment(this.bankMovementLinkRead, this.occurrenceRepo, command.organizationId, found, command.movementId, command.amountCents);
      return added === "added" ? "paid" : "already_paid";
    }
    const occurrence = await followContract(this.recurrenceRepo, this.occurrenceRepo, command.organizationId, found);
    // Com fatura: o movimento concilia-se com a fatura, que paga a ocorrência em cadeia. À espera dela
    // (exige fatura, ainda sem ela): fica paga com o aviso «falta a fatura» (ADR-0047, adenda).
    if (occurrence.invoiceId !== null) return "invoice_required";
    const paid = occurrence.markPaid(
      new Date(`${command.paidAt}T00:00:00.000Z`),
      "transfer",
      command.bankAccountId,
      bankPaymentNote(command.movementId),
      command.amountCents !== undefined ? Math.abs(command.amountCents) : undefined,
    );
    await this.occurrenceRepo.update(command.organizationId, paid);
    return "paid";
  }
}

export class ReopenOccurrenceFromBankUseCase implements ReopenOccurrenceFromBankPort {
  constructor(
    private readonly occurrenceRepo: OccurrenceRepositoryPort,
    private readonly bankMovementLinkRead?: BankMovementLinkReadPort,
  ) {}

  async execute(command: ReopenOccurrenceFromBankCommand): Promise<boolean> {
    const occurrence = await this.occurrenceRepo.findById(command.organizationId, command.occurrenceId);
    if (!occurrence || occurrence.status !== "paid" || !isBankPaymentNote(occurrence.paymentNotes)) return false;
    // Outros movimentos continuam a pagá-la: fica paga, com o real = soma deles.
    const others = this.bankMovementLinkRead
      ? ((await this.bankMovementLinkRead.findByOccurrenceIds(command.organizationId, [occurrence.id])).get(occurrence.id) ?? []).filter((m) => m.id !== command.movementId)
      : [];
    if (others.length > 0) {
      const ownNote = occurrence.paymentNotes === bankPaymentNote(command.movementId);
      await this.occurrenceRepo.update(command.organizationId, occurrence.setBankPaidAmount(sumCents(others), ownNote ? bankPaymentNote(others[0]!.id) : undefined));
      return true;
    }
    if (occurrence.paymentNotes !== bankPaymentNote(command.movementId)) return false;
    await this.occurrenceRepo.update(command.organizationId, occurrence.reopenPayment());
    return true;
  }
}

function shiftPeriod(year: number, month: number, delta: number): { year: number; month: number } {
  const i = year * 12 + (month - 1) + delta;
  return { year: Math.floor(i / 12), month: (i % 12) + 1 };
}

export class SettleRecurrenceFromBankUseCase implements SettleRecurrenceFromBankPort {
  private readonly generator = new OccurrenceGeneratorService();

  constructor(
    private readonly recurrenceRepo: RecurrenceRepositoryPort,
    private readonly occurrenceRepo: OccurrenceRepositoryPort,
    private readonly bankMovementLinkRead: BankMovementLinkReadPort,
  ) {}

  async execute(command: SettleRecurrenceFromBankCommand): Promise<SettleRecurrenceFromBankResult> {
    const { organizationId } = command;
    const recurrence = await this.recurrenceRepo.findById(organizationId, command.recurrenceId);
    if (!recurrence) return { result: "not_applicable", reason: "not_found" };

    const [y, m] = command.paidAt.split("-").map(Number) as [number, number];
    const target = shiftPeriod(y, m, recurrence.paymentPeriodOffset);
    const found = await this.findOrGenerate(recurrence, target.year, target.month, organizationId);
    if (!found) return { result: "not_applicable", reason: "no_occurrence" };
    const occurrence = await followContract(undefined, this.occurrenceRepo, organizationId, found, recurrence);
    if (occurrence.invoiceId !== null) return { result: "not_applicable", reason: "invoice_required" };

    if (occurrence.status === "forecast" || occurrence.status === "awaiting_invoice") {
      const paid = occurrence.markPaid(
        new Date(`${command.paidAt}T00:00:00.000Z`),
        "transfer",
        command.bankAccountId,
        bankPaymentNote(command.movementId),
        command.amountCents !== undefined ? Math.abs(command.amountCents) : undefined,
      );
      await this.occurrenceRepo.update(organizationId, paid);
      return { result: "paid", occurrenceId: occurrence.id, period: occurrence.period };
    }
    if (occurrence.status === "paid" && isBankPaymentNote(occurrence.paymentNotes)) {
      // Já paga pelo banco: mais um pagamento do mesmo mês (salário pago em duas vezes) soma-se ao real.
      const added = await addBankPayment(this.bankMovementLinkRead, this.occurrenceRepo, organizationId, occurrence, command.movementId, command.amountCents);
      if (added === "added") return { result: "paid", occurrenceId: occurrence.id, period: occurrence.period };
      if (added === "already_counted") return { result: "linked", occurrenceId: occurrence.id, period: occurrence.period };
    }
    // Paga à mão (histórico) e ainda sem movimento: o movimento passa a ser o comprovativo, sem mexer no pagamento.
    if (occurrence.status === "paid" && !isBankPaymentNote(occurrence.paymentNotes)) {
      const links = await this.bankMovementLinkRead.findByOccurrenceIds(organizationId, [occurrence.id]);
      if (!links.has(occurrence.id)) return { result: "linked", occurrenceId: occurrence.id, period: occurrence.period };
    }
    return { result: "not_applicable", reason: "not_open" };
  }

  private async findOrGenerate(recurrence: Recurrence, year: number, month: number, organizationId: SettleRecurrenceFromBankCommand["organizationId"]) {
    const period = this.generator.toPeriod(year, month);
    const existing = await this.occurrenceRepo.findByRecurrenceAndPeriod(organizationId, recurrence.id, period);
    if (existing) return existing;
    const generated = this.generator.generateForMonth(recurrence, year, month);
    if (!generated) return null;
    try {
      await this.occurrenceRepo.save(organizationId, generated);
      return generated;
    } catch (e) {
      // Gerada ao mesmo tempo por outro pedido (única por recorrência e mês): usa essa.
      const raced = await this.occurrenceRepo.findByRecurrenceAndPeriod(organizationId, recurrence.id, period);
      if (raced) return raced;
      throw e;
    }
  }
}

export class ListPayeeRecurrencesForBankUseCase implements ListPayeeRecurrencesForBankPort {
  constructor(private readonly recurrenceRepo: RecurrenceRepositoryPort) {}

  async execute(command: { organizationId: SettleRecurrenceFromBankCommand["organizationId"] }): Promise<PayeeRecurrenceDTO[]> {
    const active = await this.recurrenceRepo.findAll(command.organizationId, { status: "active" });
    return active.filter((r) => !r.requireInvoice && r.supplierName.trim() !== "").map((r) => ({ id: r.id, payeeName: r.supplierName }));
  }
}

export class GetRecurrenceForBankRuleUseCase implements GetRecurrenceForBankRulePort {
  constructor(private readonly recurrenceRepo: RecurrenceRepositoryPort) {}

  async execute(command: { organizationId: SettleRecurrenceFromBankCommand["organizationId"]; recurrenceId: string }): Promise<RecurrenceForBankRuleDTO | null> {
    const r = await this.recurrenceRepo.findById(command.organizationId, command.recurrenceId);
    if (!r) return null;
    return { id: r.id, name: r.name, status: r.status, requireInvoice: r.requireInvoice, paymentPeriodOffset: r.paymentPeriodOffset };
  }
}
