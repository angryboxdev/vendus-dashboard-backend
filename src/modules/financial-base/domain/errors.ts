export class CostCenterGroupNotFoundError extends Error {
  constructor(id: string) {
    super(`Grupo de centro de custo "${id}" não encontrado`);
    this.name = "CostCenterGroupNotFoundError";
  }
}

export class CostCenterGroupCodeAlreadyExistsError extends Error {
  constructor(code: string) {
    super(`Já existe um grupo de centro de custo com o código "${code}"`);
    this.name = "CostCenterGroupCodeAlreadyExistsError";
  }
}

export class CostCenterCategoryNotFoundError extends Error {
  constructor(id: string) {
    super(`Subcategoria de centro de custo "${id}" não encontrada`);
    this.name = "CostCenterCategoryNotFoundError";
  }
}

export class CostCenterCategoryCodeAlreadyExistsError extends Error {
  constructor(code: string) {
    super(`Já existe uma subcategoria com o código "${code}"`);
    this.name = "CostCenterCategoryCodeAlreadyExistsError";
  }
}

export class InvalidFinancialTypeError extends Error {
  constructor(value: string) {
    super(`Tipo financeiro inválido: "${value}"`);
    this.name = "InvalidFinancialTypeError";
  }
}

export class InvalidStockReviewPolicyError extends Error {
  constructor(value: string) {
    super(`Política de revisão de stock inválida: "${value}"`);
    this.name = "InvalidStockReviewPolicyError";
  }
}

export class InvalidDefaultStockPolicyError extends Error {
  constructor(value: string) {
    super(`Política padrão de stock inválida: "${value}"`);
    this.name = "InvalidDefaultStockPolicyError";
  }
}

export class InvalidFinancialModeError extends Error {
  constructor(value: string) {
    super(`Modo financeiro inválido: "${value}" (use single, by_item ou by_values)`);
    this.name = "InvalidFinancialModeError";
  }
}

/** Predefinição incoerente (subcategoria fora do grupo, loja inexistente/inativa…). */
export class InvalidSupplierDefaultsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidSupplierDefaultsError";
  }
}

/** Um NIF = um fornecedor por organização (CONTEXT.md «Fornecedor»). */
export class SupplierNifAlreadyExistsError extends Error {
  constructor(
    readonly nif: string,
    readonly existingSupplierId: string,
    readonly existingSupplierName: string,
  ) {
    super(`Já existe um fornecedor com o NIF ${nif}: «${existingSupplierName}»`);
    this.name = "SupplierNifAlreadyExistsError";
  }
}

export class SupplierNotFoundError extends Error {
  constructor(id: string) {
    super(`Fornecedor "${id}" não encontrado`);
    this.name = "SupplierNotFoundError";
  }
}

export class OrganizationNotFoundError extends Error {
  constructor(orgId: string) {
    super(`Organização "${orgId}" não encontrada`);
    this.name = "OrganizationNotFoundError";
  }
}

export class InvalidDeliveryWeekdayError extends Error {
  constructor(value: number) {
    super(`Dia da semana inválido no calendário de entrega: ${value} (tem de ser 1=Segunda a 7=Domingo)`);
    this.name = "InvalidDeliveryWeekdayError";
  }
}

export class InvalidDeliveryDayRuleError extends Error {
  constructor(detail: string) {
    super(`Regra do calendário de entrega inválida: ${detail}`);
    this.name = "InvalidDeliveryDayRuleError";
  }
}

export class InvalidMinOrderValueError extends Error {
  constructor() {
    super("A encomenda mínima tem de ser um valor igual ou superior a 0");
    this.name = "InvalidMinOrderValueError";
  }
}
