export class InvalidLoanTermsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidLoanTermsError";
  }
}

export class LoanNotFoundError extends Error {
  constructor(id: string) {
    super(`Empréstimo não encontrado: ${id}`);
    this.name = "LoanNotFoundError";
  }
}
