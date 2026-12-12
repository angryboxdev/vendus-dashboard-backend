import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type { DirectoryEmployeeDto } from "../../domain/ports/in/employee-directory.port.js";
import type { EmployeeDirectoryStorePort } from "../../domain/ports/out/employee-directory-store.port.js";

const PAGE = 1000; // PostgREST max_rows
const SELECT = "id, full_name, status";
type Row = { id: string; full_name: string; status: string };
const toEmployee = (r: Row): DirectoryEmployeeDto => ({
  id: r.id,
  fullName: r.full_name,
  status: r.status === "active" ? "active" : "inactive",
});

/** `hr_employees` (só id, nome e estado), só leitura. SQL vindo do payable-recurrences (F6b-5), igual. */
export class SupabaseEmployeeDirectoryAdapter implements EmployeeDirectoryStorePort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async findById(organizationId: OrganizationId, id: string): Promise<DirectoryEmployeeDto | null> {
    const { data, error } = await this.scopedQuery(organizationId)
      .table("hr_employees")
      .select(SELECT)
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? toEmployee(data as unknown as Row) : null;
  }

  async findAll(organizationId: OrganizationId): Promise<DirectoryEmployeeDto[]> {
    const out: DirectoryEmployeeDto[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await this.scopedQuery(organizationId)
        .table("hr_employees")
        .select(SELECT)
        .order("full_name", { ascending: true })
        .order("id", { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as unknown as Row[];
      out.push(...rows.map(toEmployee));
      if (rows.length < PAGE) return out;
    }
  }
}
