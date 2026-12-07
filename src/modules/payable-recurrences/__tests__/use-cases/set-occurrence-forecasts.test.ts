import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { CreateRecurrenceUseCase } from "../../application/use-cases/create-recurrence.use-case.js";
import { SettleRecurrenceFromBankUseCase } from "../../application/use-cases/occurrence-bank-payment.use-cases.js";
import { SetOccurrenceForecastsUseCase } from "../../application/use-cases/set-occurrence-forecasts.use-case.js";
import { FakeRecurrenceRepository } from "../fakes/fake-recurrence-repository.js";
import { FakeEmployeeDirectoryRead } from "../fakes/fake-employee-directory-read.js";
import { FakeOccurrenceRepository } from "../fakes/fake-occurrence-repository.js";
import { FakeBankMovementLinkReadAdapter } from "../fakes/fake-bank-movement-link-read.js";

// Dados fictícios: prestação de um empréstimo que muda de valor (carência → amortização).
const organizationId = mintOrganizationId("org-a");

async function setup() {
  const recurrenceRepo = new FakeRecurrenceRepository();
  const occurrenceRepo = new FakeOccurrenceRepository();
  const rec = await new CreateRecurrenceUseCase(recurrenceRepo, new FakeEmployeeDirectoryRead()).execute({
    organizationId, name: "Prestação — Banco Exemplo", supplierName: "Banco Exemplo", type: "fixed_contract",
    estimatedAmountCents: 28_902, dayOfMonth: 22, startDate: "2026-07-01", paymentMethod: "direct_debit",
  });
  const forecasts = new SetOccurrenceForecastsUseCase(recurrenceRepo, occurrenceRepo);
  return { recurrenceRepo, occurrenceRepo, rec, forecasts };
}

describe("Previsto mês a mês vindo do plano de um empréstimo", () => {
  it("cria as ocorrências em falta com o valor de cada mês e atualiza o previsto da recorrência", async () => {
    const { recurrenceRepo, occurrenceRepo, rec, forecasts } = await setup();
    await forecasts.execute({
      organizationId, recurrenceId: rec.id, recurrenceEstimateCents: 149_272,
      forecasts: [{ period: "2026-12", dueDate: "2026-12-22", amountCents: 28_902 }, { period: "2027-01", dueDate: "2027-01-22", amountCents: 149_272 }],
    });
    const occ = await occurrenceRepo.findAll(organizationId, { recurrenceId: rec.id });
    expect(occ.map((o) => [o.period, o.estimatedAmountCents, o.status])).toEqual([["2026-12", 28_902, "forecast"], ["2027-01", 149_272, "forecast"]]);
    expect((await recurrenceRepo.findById(organizationId, rec.id))!.estimatedAmountCents).toBe(149_272);
  });

  it("atualiza só as que estão em previsão: uma ocorrência já paga pelo banco não muda", async () => {
    const { occurrenceRepo, rec, forecasts, recurrenceRepo } = await setup();
    await new SettleRecurrenceFromBankUseCase(recurrenceRepo, occurrenceRepo, new FakeBankMovementLinkReadAdapter()).execute({ organizationId, recurrenceId: rec.id, movementId: "m-nov", paidAt: "2026-11-23", bankAccountId: "acc" });
    await forecasts.execute({ organizationId, recurrenceId: rec.id, forecasts: [{ period: "2026-11", dueDate: "2026-11-23", amountCents: 99_999 }] });
    const [nov] = await occurrenceRepo.findAll(organizationId, { recurrenceId: rec.id, period: "2026-11" });
    expect(nov).toMatchObject({ status: "paid", estimatedAmountCents: 28_902 });
  });

  it("depois do horizonte só atualiza as ocorrências que já existem (não cria)", async () => {
    const { occurrenceRepo, rec, forecasts } = await setup();
    await forecasts.execute({ organizationId, recurrenceId: rec.id, forecasts: [{ period: "2027-03", dueDate: "2027-03-22", amountCents: 28_902 }] });
    await forecasts.execute({
      organizationId, recurrenceId: rec.id, createUntilPeriod: "2027-02",
      forecasts: [{ period: "2027-03", dueDate: "2027-03-22", amountCents: 148_427 }, { period: "2027-04", dueDate: "2027-04-22", amountCents: 148_004 }],
    });
    const occ = await occurrenceRepo.findAll(organizationId, { recurrenceId: rec.id });
    expect(occ.map((o) => [o.period, o.estimatedAmountCents])).toEqual([["2027-03", 148_427]]);
  });

  it("previsto que mudou numa ocorrência em previsão → atualizado", async () => {
    const { occurrenceRepo, rec, forecasts } = await setup();
    await forecasts.execute({ organizationId, recurrenceId: rec.id, forecasts: [{ period: "2027-02", dueDate: "2027-02-22", amountCents: 148_850 }] });
    await forecasts.execute({ organizationId, recurrenceId: rec.id, forecasts: [{ period: "2027-02", dueDate: "2027-02-22", amountCents: 147_000 }] });
    const [feb] = await occurrenceRepo.findAll(organizationId, { recurrenceId: rec.id, period: "2027-02" });
    expect(feb!.estimatedAmountCents).toBe(147_000);
  });
});
