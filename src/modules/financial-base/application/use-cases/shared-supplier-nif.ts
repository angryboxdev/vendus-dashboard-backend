import { SupplierNifAlreadyExistsError } from "../../domain/errors.js";
import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { SupplierRepositoryPort } from "../../domain/ports/out/supplier-repository.port.js";

/** Um NIF = um fornecedor por organização. `exceptId`: o próprio fornecedor, ao editar. */
export async function assertSupplierNifAvailable(
  repository: SupplierRepositoryPort,
  organizationId: OrganizationId,
  nif: string | null,
  exceptId?: string,
): Promise<void> {
  if (!nif) return;
  const existing = await repository.findByNif(organizationId, nif);
  if (existing && existing.id !== exceptId) {
    throw new SupplierNifAlreadyExistsError(nif, existing.id, existing.name);
  }
}
