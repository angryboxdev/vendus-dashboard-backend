import { describe, it, expect } from "@jest/globals";
import { bankConfirmationState, confirmationWindow } from "../../domain/services/bank-confirmation-status.service.js";

const period = (start: string, end: string) => ({ start: new Date(`${start}T00:00:00Z`), end: new Date(`${end}T00:00:00Z`) });

describe("bankConfirmationState", () => {
  it("janela: do dia do pagamento a 5 dias depois", () => {
    expect(confirmationWindow("2026-12-29")).toEqual({ from: "2026-12-29", to: "2027-01-03" });
  });

  it("movimento compatível → movement_found, mesmo sem extrato a cobrir", () => {
    expect(bankConfirmationState({ paidAt: "2026-12-05", hasCompatibleMovement: true, accounts: [] })).toBe("movement_found");
  });

  it("extrato cobre o pagamento e os 5 dias seguintes, sem movimento → no_movement_in_statement", () => {
    const accounts = [{ periods: [period("2026-12-01", "2026-12-31")], movementDays: [] }];
    expect(bankConfirmationState({ paidAt: "2026-12-05", hasCompatibleMovement: false, accounts })).toBe("no_movement_in_statement");
  });

  it("extrato acaba antes dos 5 dias → ainda à espera (nunca por prazo fixo)", () => {
    const accounts = [{ periods: [period("2026-12-01", "2026-12-08")], movementDays: [] }];
    expect(bankConfirmationState({ paidAt: "2026-12-05", hasCompatibleMovement: false, accounts })).toBe("waiting_statement");
  });

  it("várias contas possíveis: só avisa quando TODAS cobrem a janela; sem contas, espera", () => {
    const full = { periods: [period("2026-12-01", "2026-12-31")], movementDays: [] };
    const none = { periods: [], movementDays: [] };
    expect(bankConfirmationState({ paidAt: "2026-12-05", hasCompatibleMovement: false, accounts: [full, none] })).toBe("waiting_statement");
    expect(bankConfirmationState({ paidAt: "2026-12-05", hasCompatibleMovement: false, accounts: [] })).toBe("waiting_statement");
  });
});
