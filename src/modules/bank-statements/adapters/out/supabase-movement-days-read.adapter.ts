import type { OrganizationId } from "../../../../kernel/organization-id.js";
import type { ScopedQueryFactory } from "../../../../infra/scoped-db/scoped-query.js";
import type { MovementDaysReadPort } from "../../domain/ports/out/movement-days-read.port.js";

const PAGE_SIZE = 1000;

/** Só `bank_account_id` e `booking_date` dos movimentos da janela, paginado (corte de 1000 linhas do PostgREST). */
export class SupabaseMovementDaysReadAdapter implements MovementDaysReadPort {
  constructor(private readonly scopedQuery: ScopedQueryFactory) {}

  async listMovementDays(organizationId: OrganizationId, from: string, to: string): Promise<{ bankAccountId: string; date: string }[]> {
    const seen = new Set<string>();
    const out: { bankAccountId: string; date: string }[] = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error } = await this.scopedQuery(organizationId)
        .table("bank_movements")
        .select("id, bank_account_id, booking_date")
        .not("bank_account_id", "is", null)
        .gte("booking_date", from)
        .lte("booking_date", to)
        .order("booking_date", { ascending: true })
        .order("id", { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);
      if (error) throw new Error(error.message);
      const page = (data ?? []) as unknown as { bank_account_id: string; booking_date: string }[];
      for (const r of page) {
        const date = String(r.booking_date).slice(0, 10);
        const key = `${r.bank_account_id}|${date}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ bankAccountId: r.bank_account_id, date });
      }
      if (page.length < PAGE_SIZE) break;
    }
    return out;
  }
}
