import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { DirectoryEmployeeDto, EmployeeDirectoryPort } from "../../domain/ports/in/employee-directory.port.js";
import type { EmployeeDirectoryStorePort } from "../../domain/ports/out/employee-directory-store.port.js";

/** Porta de entrada do diretório mínimo de colaboradores (F6b-5). */
export class EmployeeDirectoryUseCase implements EmployeeDirectoryPort {
  constructor(private readonly store: EmployeeDirectoryStorePort) {}

  findById(organizationId: OrganizationId, id: string): Promise<DirectoryEmployeeDto | null> {
    return this.store.findById(organizationId, id);
  }

  findAll(organizationId: OrganizationId): Promise<DirectoryEmployeeDto[]> {
    return this.store.findAll(organizationId);
  }
}
