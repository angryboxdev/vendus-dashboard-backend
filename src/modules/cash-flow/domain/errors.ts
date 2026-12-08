export class InvalidCashFlowPeriodError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidCashFlowPeriodError";
  }
}

export class InvalidDreParametersError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidDreParametersError";
  }
}

/** A entrada e a saída indicadas não são uma passagem provável do mês (já classificadas, valores diferentes…). */
export class InvalidPassThroughError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidPassThroughError";
  }
}
