import { Router, type Response } from "express";
import { z } from "zod";
import { InvalidLoanTermsError, LoanNotFoundError } from "../../domain/errors.js";
import type { CreateLoanPort, GetLoanPort, ListLoansPort, PreviewLoanPort, UpdateLoanPort } from "../../domain/ports/in/loan.ports.js";

export interface LoanPorts {
  listLoans: ListLoansPort;
  getLoan: GetLoanPort;
  previewLoan: PreviewLoanPort;
  createLoan: CreateLoanPort;
  updateLoan: UpdateLoanPort;
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const cents = z.number().int().min(0);
const pct = z.number().min(0).max(100);

const termsSchema = z.object({
  principalCents: z.number().int().positive(),
  rateKind: z.enum(["fixed", "variable"]),
  fixedSpreadPct: pct.nullable(),
  indexName: z.string().max(60).nullable(),
  indexPct: z.number().min(-10).max(100).nullable(),
  tanPct: pct,
  graceMonths: z.number().int().min(0).max(120),
  amortizationMonths: z.number().int().min(1).max(600),
  modality: z.enum(["equal_capital", "annuity"]),
  contractDate: isoDate,
  firstDueDate: isoDate,
  dueDay: z.number().int().min(1).max(31),
  openingFeePct: pct,
  openingFeeMinCents: cents,
  monitoringFeePct: pct,
  monitoringFeeMinCents: cents,
  processingFeeCents: cents,
  stampCreditPct: pct,
  stampFeesPct: pct,
});

const identitySchema = z.object({
  name: z.string().trim().min(1).max(120),
  bankName: z.string().trim().min(1).max(120),
  product: z.string().trim().max(120).nullable(),
  reference: z.string().trim().max(120).nullable(),
  bankAccountId: z.string().uuid(),
  debitDescription: z.string().trim().min(3).max(80),
});

const previewSchema = z.object({ bankAccountId: z.string().uuid(), debitDescription: z.string().trim().min(3).max(80), terms: termsSchema });
const createSchema = identitySchema.extend({ terms: termsSchema, adoptRecurrenceId: z.string().uuid().nullable().optional(), adoptRuleId: z.string().uuid().nullable().optional() });
const updateSchema = z.object({
  identity: identitySchema.pick({ name: true, product: true, reference: true, debitDescription: true }).partial().optional(),
  terms: termsSchema.optional(),
  rateChange: z.object({ effectiveFrom: isoDate, tanPct: pct }).optional(),
});

function handleError(res: Response, err: unknown): void {
  if (err instanceof z.ZodError) {
    res.status(400).json({ error: "Dados do empréstimo inválidos.", issues: err.issues.map((i) => `${i.path.join(".")}: ${i.message}`) });
    return;
  }
  if (err instanceof LoanNotFoundError) {
    res.status(404).json({ error: err.message });
    return;
  }
  if (err instanceof InvalidLoanTermsError) {
    res.status(400).json({ error: err.message });
    return;
  }
  res.status(500).json({ error: err instanceof Error ? err.message : "Internal server error" });
}

/**
 * Empréstimos — montado abaixo do `requireAuth`/`routeGuard` globais (permissão por `/api/loans` em
 * route-permissions); a organização vem sempre de `req.auth!.orgId`.
 */
export function createLoanRouter(ports: LoanPorts): Router {
  const router = Router();

  router.get("/loans", async (req, res) => {
    try {
      res.json(await ports.listLoans.execute(req.auth!.orgId));
    } catch (err) {
      handleError(res, err);
    }
  });

  // POST /loans/preview — plano + comparação com o extrato, sem gravar (antes de /loans/:id).
  router.post("/loans/preview", async (req, res) => {
    try {
      const body = previewSchema.parse(req.body);
      res.json(await ports.previewLoan.execute({ organizationId: req.auth!.orgId, ...body }));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get("/loans/:id", async (req, res) => {
    try {
      const loan = await ports.getLoan.execute(req.auth!.orgId, req.params.id);
      if (!loan) {
        res.status(404).json({ error: "Empréstimo não encontrado." });
        return;
      }
      res.json(loan);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post("/loans", async (req, res) => {
    try {
      const body = createSchema.parse(req.body);
      res.status(201).json(await ports.createLoan.execute({ organizationId: req.auth!.orgId, ...body }));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.patch("/loans/:id", async (req, res) => {
    try {
      const body = updateSchema.parse(req.body);
      await ports.updateLoan.execute({ organizationId: req.auth!.orgId, id: req.params.id, ...body });
      res.status(204).end();
    } catch (err) {
      handleError(res, err);
    }
  });

  return router;
}
