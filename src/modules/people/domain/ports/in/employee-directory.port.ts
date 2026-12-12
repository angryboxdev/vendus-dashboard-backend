import type { OrganizationId } from "../../../../../kernel/organization-id.js";

/** Colaborador visto por outros módulos que só precisam do nome e do estado (ex.: salários nas Recorrências). */
export interface DirectoryEmployeeDto {
  id: string;
  fullName: string;
  status: "active" | "inactive";
}

/**
 * Diretório mínimo de colaboradores (só id, nome e estado), para outros módulos (F6b-5: só este módulo
 * lê `hr_employees` por eles). Primeiro utilizador: payable-recurrences.
 */
export interface EmployeeDirectoryPort {
  findById(organizationId: OrganizationId, id: string): Promise<DirectoryEmployeeDto | null>;
  /** Todos, por nome (e id). */
  findAll(organizationId: OrganizationId): Promise<DirectoryEmployeeDto[]>;
}
