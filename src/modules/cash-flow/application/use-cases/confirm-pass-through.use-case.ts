import { InvalidPassThroughError } from "../../domain/errors.js";
import type { ConfirmPassThroughCommand, ConfirmPassThroughPort, GetCashFlowToClassifyPort } from "../../domain/ports/in/cash-flow-to-classify.port.js";
import type { MovementJustifyPort, PassThroughCategoryPort } from "../../domain/ports/out/pass-through-classify.port.js";

const eur = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");
const dmy = (iso: string) => iso.split("-").reverse().join("/");

/**
 * Confirmar uma passagem (2026-12-08): só um par que o próprio relatório sugere (mesmo valor, por
 * classificar, até 7 dias). Os dois movimentos ficam justificados na categoria «Passagens», com uma nota
 * que aponta para o outro, e deixam de contar no operacional e no real.
 */
export class ConfirmPassThroughUseCase implements ConfirmPassThroughPort {
  constructor(
    private readonly toClassify: GetCashFlowToClassifyPort,
    private readonly category: PassThroughCategoryPort,
    private readonly movements: MovementJustifyPort,
  ) {}

  async execute(command: ConfirmPassThroughCommand): Promise<void> {
    const { organizationId, year, month, creditId, debitId } = command;
    const { passThroughCandidates } = await this.toClassify.toClassify({ organizationId, year, month });
    const pair = passThroughCandidates.find((c) => c.creditId === creditId && c.debitId === debitId);
    if (!pair) throw new InvalidPassThroughError("Esta entrada e esta saída já não aparecem como passagem provável (foram classificadas ou mudaram).");
    const cat = await this.category.ensure(organizationId);
    const value = eur(pair.amountCents);
    await this.movements.justify(organizationId, creditId, { ...cat, notes: `Passagem: saiu ${value} € a ${dmy(pair.debitDate)} (${pair.debitLabel})` });
    await this.movements.justify(organizationId, debitId, { ...cat, notes: `Passagem: entrou ${value} € a ${dmy(pair.creditDate)} (${pair.creditLabel})` });
  }
}
