import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { CreateRecurrenceUseCase } from "../../application/use-cases/create-recurrence.use-case.js";
import { GenerateOccurrenceUseCase } from "../../application/use-cases/generate-occurrence.use-case.js";
import { UpdateRecurrenceUseCase } from "../../application/use-cases/update-recurrence.use-case.js";
import {
  ReopenOccurrenceFromBankUseCase,
  SettleOccurrenceFromBankUseCase,
  SettleRecurrenceFromBankUseCase,
  bankPaymentNote,
} from "../../application/use-cases/occurrence-bank-payment.use-cases.js";
import { FakeRecurrenceRepository } from "../fakes/fake-recurrence-repository.js";
import { FakeEmployeeDirectoryRead } from "../fakes/fake-employee-directory-read.js";
import { FakeOccurrenceRepository } from "../fakes/fake-occurrence-repository.js";
import { FakeBankMovementLinkReadAdapter } from "../fakes/fake-bank-movement-link-read.js";

// Dados fictícios.
const organizationId = mintOrganizationId("org-a");

async function setup(opts: { requireInvoice?: boolean; estimated?: number } = {}) {
  const recurrenceRepo = new FakeRecurrenceRepository();
  const occurrenceRepo = new FakeOccurrenceRepository();
  const links = new FakeBankMovementLinkReadAdapter();
  const rec = await new CreateRecurrenceUseCase(recurrenceRepo, new FakeEmployeeDirectoryRead()).execute({
    organizationId,
    name: "Salário — Colaborador Exemplo",
    supplierName: "Colaborador Exemplo",
    type: opts.requireInvoice ? "variable_contract" : "fixed_contract",
    estimatedAmountCents: opts.estimated ?? 135_000,
    dayOfMonth: 1,
    startDate: "2026-01-01",
    paymentMethod: "transfer",
    ...(opts.requireInvoice && { requireInvoice: true }),
  } as Parameters<CreateRecurrenceUseCase["execute"]>[0]);
  const occ = await new GenerateOccurrenceUseCase(recurrenceRepo, occurrenceRepo).execute({ organizationId, recurrenceId: rec.id, year: 2026, month: 12 });
  const settle = new SettleOccurrenceFromBankUseCase(occurrenceRepo, links, recurrenceRepo);
  const reopen = new ReopenOccurrenceFromBankUseCase(occurrenceRepo, links);
  const pay = (movementId: string, amountCents: number, paidAt = "2026-12-01") =>
    settle.execute({ organizationId, occurrenceId: occ.id, movementId, paidAt, bankAccountId: "acc-1", amountCents });
  /** O movimento fica gravado como ligado (o que o módulo do banco faz a seguir ao pagamento). */
  const saveLink = (movementId: string, amountCents: number) =>
    links.seedLink(organizationId, occ.id, { id: movementId, bookingDate: "2026-12-01", amountCents, description: "TRF P/ COLABORADOR EXEMPLO" });
  const read = async () => (await occurrenceRepo.findById(organizationId, occ.id))!;
  return { recurrenceRepo, occurrenceRepo, links, rec, occ, settle, reopen, pay, saveLink, read };
}

describe("Valor real de uma ocorrência paga pelo banco (sem fatura)", () => {
  it("o valor do movimento passa a ser o real (1 400 € pagos, 1 350 € previstos)", async () => {
    const s = await setup();
    expect(await s.pay("mov-1", 140_000)).toBe("paid");
    const o = await s.read();
    expect(o.status).toBe("paid");
    expect(o.realAmountCents).toBe(140_000);
    expect(o.estimatedAmountCents).toBe(135_000);
    expect(o.effectiveAmountCents).toBe(140_000);
  });

  it("dois pagamentos para a mesma ocorrência somam-se (340,26 € + 210 €)", async () => {
    const s = await setup({ estimated: 45_000 });
    await s.pay("mov-1", 34_026);
    s.saveLink("mov-1", 34_026);
    expect(await s.pay("mov-2", 21_000, "2026-12-09")).toBe("paid");
    const o = await s.read();
    expect(o.status).toBe("paid");
    expect(o.realAmountCents).toBe(55_026);
    expect(o.paymentNotes).toBe(bankPaymentNote("mov-1"));
    // O mesmo movimento outra vez não conta duas vezes.
    s.saveLink("mov-2", 21_000);
    expect(await s.pay("mov-2", 21_000, "2026-12-09")).toBe("already_paid");
    expect((await s.read()).realAmountCents).toBe(55_026);
  });

  it("paga pelo banco antes desta versão (real vazio): o 2.º movimento soma-se aos já ligados", async () => {
    const s = await setup({ estimated: 45_000 });
    const legacy = (await s.read()).markPaid(new Date("2026-12-01T00:00:00.000Z"), "transfer", "acc-1", bankPaymentNote("mov-1"));
    await s.occurrenceRepo.update(organizationId, legacy);
    s.saveLink("mov-1", 34_026);
    expect((await s.read()).realAmountCents).toBeNull();
    expect(await s.pay("mov-2", 21_000)).toBe("paid");
    expect((await s.read()).realAmountCents).toBe(55_026);
  });

  it("desligar um dos movimentos: fica paga com o real dos que restam; desligar o último volta ao previsto", async () => {
    const s = await setup({ estimated: 45_000 });
    await s.pay("mov-1", 34_026);
    s.saveLink("mov-1", 34_026);
    await s.pay("mov-2", 21_000);
    s.saveLink("mov-2", 21_000);

    // Desliga o que deu nome ao pagamento: a nota passa para o que fica.
    expect(await s.reopen.execute({ organizationId, occurrenceId: s.occ.id, movementId: "mov-1" })).toBe(true);
    let o = await s.read();
    expect(o.status).toBe("paid");
    expect(o.realAmountCents).toBe(21_000);
    expect(o.paymentNotes).toBe(bankPaymentNote("mov-2"));

    // Agora só resta o mov-2 (o mov-1 já não está ligado no banco).
    const fresh = new FakeBankMovementLinkReadAdapter();
    fresh.seedLink(organizationId, s.occ.id, { id: "mov-2", bookingDate: "2026-12-09", amountCents: 21_000, description: "TRF" });
    const reopen = new ReopenOccurrenceFromBankUseCase(s.occurrenceRepo, fresh);
    expect(await reopen.execute({ organizationId, occurrenceId: s.occ.id, movementId: "mov-2" })).toBe(true);
    o = await s.read();
    expect(o.status).toBe("forecast");
    expect(o.realAmountCents).toBeNull();
    expect(o.effectiveAmountCents).toBe(45_000);
  });

  it("com fatura, o real continua a ser o da fatura (o movimento concilia-se com a fatura)", async () => {
    const s = await setup();
    await s.occurrenceRepo.update(organizationId, (await s.read()).linkInvoice("inv-1", 31_002));
    expect(await s.pay("mov-1", 140_000)).toBe("invoice_required");
    expect((await s.read()).realAmountCents).toBe(31_002);
  });
});

describe("«Exige fatura» segue o contrato (renda)", () => {
  it("contrato deixou de exigir fatura mas a ocorrência foi criada antes: o banco já a consegue pagar", async () => {
    const s = await setup({ requireInvoice: true, estimated: 293_399 });
    expect((await s.read()).status).toBe("awaiting_invoice");
    const contract = (await s.recurrenceRepo.findById(organizationId, s.rec.id))!;
    await s.recurrenceRepo.update(organizationId, contract.update({ requireInvoice: false }));
    expect(await s.pay("mov-1", 293_399, "2026-12-03")).toBe("paid");
    const o = await s.read();
    expect(o.status).toBe("paid");
    expect(o.requireInvoice).toBe(false);
    expect(o.realAmountCents).toBe(293_399);
  });

  it("mudar «exige fatura» no contrato passa para as ocorrências em aberto; pagas e com fatura ficam", async () => {
    const s = await setup({ requireInvoice: true });
    const gen = new GenerateOccurrenceUseCase(s.recurrenceRepo, s.occurrenceRepo);
    const nov = await gen.execute({ organizationId, recurrenceId: s.rec.id, year: 2026, month: 11 });
    const oct = await gen.execute({ organizationId, recurrenceId: s.rec.id, year: 2026, month: 10 });
    await s.occurrenceRepo.update(organizationId, (await s.occurrenceRepo.findById(organizationId, oct.id))!.linkInvoice("inv-1", 10_000));
    await s.occurrenceRepo.update(organizationId, (await s.occurrenceRepo.findById(organizationId, nov.id))!.linkInvoice("inv-2", 20_000).markPaid(new Date("2026-11-30T00:00:00.000Z")));

    await new UpdateRecurrenceUseCase(s.recurrenceRepo, new FakeEmployeeDirectoryRead(), s.occurrenceRepo).execute({ organizationId, id: s.rec.id, requireInvoice: false });

    expect((await s.read()).status).toBe("forecast");
    expect((await s.read()).requireInvoice).toBe(false);
    expect((await s.occurrenceRepo.findById(organizationId, oct.id))!.status).toBe("invoice_linked");
    expect((await s.occurrenceRepo.findById(organizationId, nov.id))!.status).toBe("paid");
  });
});

describe("Movimentos recorrentes (regras): vários pagamentos no mesmo mês", () => {
  it("salário pago em duas vezes: os dois ligam-se à ocorrência do mês e o real é a soma", async () => {
    const s = await setup({ estimated: 45_000 });
    const settle = new SettleRecurrenceFromBankUseCase(s.recurrenceRepo, s.occurrenceRepo, s.links);
    const pay = (movementId: string, amountCents: number, paidAt: string) =>
      settle.execute({ organizationId, recurrenceId: s.rec.id, movementId, paidAt, bankAccountId: "acc-1", amountCents });
    expect(await pay("mov-1", 34_026, "2026-12-01")).toMatchObject({ result: "paid", period: "2026-12" });
    // Na mesma importação o mov-1 ainda não está gravado como ligado: conta pelo real já gravado.
    expect(await pay("mov-2", 21_000, "2026-12-09")).toMatchObject({ result: "paid", period: "2026-12" });
    expect((await s.read()).realAmountCents).toBe(55_026);
  });
});
