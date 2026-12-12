import { describe, expect, it } from "@jest/globals";
import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import {
  BankStatementsInvoiceAllocatedAmountAdapter,
  BankStatementsMovementLinkReadAdapter,
} from "../../adapters/out/owner-reads.adapters.js";
import type { RecurrenceBankReadPort } from "../../../bank-statements/domain/ports/in/recurrence-read.port.js";

// Dados fictícios.
const org = mintOrganizationId("00000000-0000-4000-8000-000000000003");

describe("Recorrências leem o banco pelo módulo bank-statements (F6b-5)", () => {
  const calls: string[] = [];
  const bank: RecurrenceBankReadPort = {
    async movementsByOccurrence(o, ids) {
      calls.push(`movimentos:${o}:${ids.join(",")}`);
      return new Map([["occ-1", [{ id: "mov-1", bookingDate: "2026-11-05", amountCents: -85_000, description: "TRF RENDA EXEMPLO" }]]]);
    },
    async allocatedToInvoices(o, ids) {
      calls.push(`valores:${o}:${ids.join(",")}`);
      return new Map([["inv-1", -1_000]]);
    },
  };

  it("movimentos de cada ocorrência e valor ligado (com sinal) chegam como o dono os devolve", async () => {
    const movements = await new BankStatementsMovementLinkReadAdapter(bank).findByOccurrenceIds(org, ["occ-1", "occ-2"]);
    const allocated = await new BankStatementsInvoiceAllocatedAmountAdapter(bank).findAllocatedAmounts(org, ["inv-1"]);
    expect(movements.get("occ-1")).toEqual([{ id: "mov-1", bookingDate: "2026-11-05", amountCents: -85_000, description: "TRF RENDA EXEMPLO" }]);
    expect(movements.has("occ-2")).toBe(false);
    expect(allocated.get("inv-1")).toBe(-1_000);
    expect(calls).toEqual([`movimentos:${org}:occ-1,occ-2`, `valores:${org}:inv-1`]);
  });
});
