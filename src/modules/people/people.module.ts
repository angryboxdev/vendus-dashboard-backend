import type { Request, Router } from "express";
import { SupabaseIdempotencyStore } from "../../infra/http/supabase-idempotency.store.js";
import { createScopedQuery } from "../../infra/scoped-db/scoped-query.js";
import { PeopleController } from "./adapters/in/people.controller.js";
import { SupabasePeoplePhotoAdapter } from "./adapters/out/supabase-people-photo.adapter.js";
import { SupabasePeopleRepository } from "./adapters/out/supabase-people.repository.js";
import { EmploymentUseCases } from "./application/use-cases/employment.use-cases.js";
import { PeopleUseCases } from "./application/use-cases/people.use-cases.js";
import type { Viewer } from "./domain/ports/in/people.ports.js";
import type { PeopleAccountPort, PeopleAuditPort, PeopleClockPort } from "./domain/ports/out/people.ports.js";
import type { EmployeeDirectoryPort } from "./domain/ports/in/employee-directory.port.js";
import { EmployeeDirectoryUseCase } from "./application/use-cases/employee-directory.use-case.js";
import { SupabaseEmployeeDirectoryAdapter } from "./adapters/out/supabase-employee-directory.adapter.js";

/**
 * Diretório mínimo de colaboradores (id, nome, estado) para outros módulos (F6b-5; primeiro: payable-recurrences).
 * À parte do módulo porque é preciso antes dele no `server.ts`.
 */
export function createEmployeeDirectory(): EmployeeDirectoryPort {
  return new EmployeeDirectoryUseCase(new SupabaseEmployeeDirectoryAdapter(createScopedQuery));
}

/**
 * Composition root do Novo RH → Pessoas (Fase 2). Privacidade, âmbitos,
 * contas e auditoria vêm de outros módulos pelo server.ts.
 */
export function createPeopleModule(deps: {
  audit: PeopleAuditPort;
  accounts: PeopleAccountPort;
  clock: PeopleClockPort;
  viewerOf: (req: Request) => Promise<Viewer>;
  /** Hash do PIN do quiosque; sem ele (ou null), «quiosque não configurado». */
  pinHasher?: (pin: string) => string | null;
}): { router: Router; people: PeopleUseCases; employment: EmploymentUseCases } {
  const repo = new SupabasePeopleRepository(createScopedQuery);
  const people = new PeopleUseCases(repo, deps.accounts, deps.audit, deps.clock, new SupabasePeoplePhotoAdapter(), deps.pinHasher ?? null);
  const employment = new EmploymentUseCases(repo, deps.audit, deps.clock);
  const controller = new PeopleController(people, employment, new SupabaseIdempotencyStore(createScopedQuery), deps.viewerOf);
  return { router: controller.router, people, employment };
}
