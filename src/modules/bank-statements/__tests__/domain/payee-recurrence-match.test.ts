import { describe, it, expect } from "@jest/globals";
import { matchPayeeRecurrence, payeeNameMatches } from "../../domain/services/payee-recurrence-match.service.js";

// Nomes fictícios.
const RECURRENCES = [
  { id: "r-ana", payeeName: "Ana Maria Ferreira da Costa" },
  { id: "r-joao", payeeName: "João Pedro Almeida" },
  { id: "r-joao2", payeeName: "João Carlos Ribeiro" },
];

describe("pagamento → recorrência de quem recebe", () => {
  it("reconhece o nome cortado pelo banco, sem acentos nem maiúsculas", () => {
    expect(payeeNameMatches("TRF P/ ANA MARIA FERREIRA DA COS", "Ana Maria Ferreira da Costa")).toBe(true);
    expect(matchPayeeRecurrence("TRF P/ JOAO PEDRO ALMEIDA", RECURRENCES)).toBe("r-joao");
  });

  it("só o primeiro nome não chega quando há outra palavra do nome", () => {
    expect(matchPayeeRecurrence("TRF P/ JOAO", RECURRENCES)).toBeNull();
  });

  it("sem o primeiro nome não corresponde", () => {
    expect(payeeNameMatches("TRF P/ PEDRO ALMEIDA", "João Pedro Almeida")).toBe(false);
  });

  it("duas recorrências possíveis → nenhuma (não se adivinha)", () => {
    expect(matchPayeeRecurrence("TRF P/ JOAO PEDRO CARLOS", RECURRENCES)).toBeNull();
  });
});
