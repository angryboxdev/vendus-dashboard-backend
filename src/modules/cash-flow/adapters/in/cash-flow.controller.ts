import { Router } from "express";
import type { GetCashFlowPort } from "../../domain/ports/in/get-cash-flow.port.js";
import type { GetCashFlowToHandlePort } from "../../domain/ports/in/get-cash-flow-to-handle.port.js";
import type { GetDrePort } from "../../domain/ports/in/get-dre.port.js";
import type { GetSalesReconciliationPort } from "../../domain/ports/in/get-sales-reconciliation.port.js";
import type { GetDreParametersPort, SaveDreDeliveryExtrasPort, SaveDreParametersPort } from "../../domain/ports/in/dre-parameters.port.js";
import type { GetDreRestaurantSalesPort } from "../../domain/ports/in/get-dre-restaurant-sales.port.js";
import type { GetDreEntriesPort } from "../../domain/ports/in/get-dre-entries.port.js";
import type { DreParameters } from "../../domain/entities/dre-parameters.js";
import { InvalidCashFlowPeriodError, InvalidDreParametersError, InvalidPassThroughError } from "../../domain/errors.js";
import type { ConfirmPassThroughPort, GetCashFlowToClassifyPort } from "../../domain/ports/in/cash-flow-to-classify.port.js";

export class CashFlowController {
  readonly router: Router;

  constructor(
    private readonly getCashFlow: GetCashFlowPort,
    private readonly getToHandle: GetCashFlowToHandlePort,
    private readonly getDre: GetDrePort,
    private readonly getSalesReconciliation: GetSalesReconciliationPort,
    private readonly getDreParameters: GetDreParametersPort,
    private readonly saveDreParameters: SaveDreParametersPort,
    private readonly getDreRestaurantSales: GetDreRestaurantSalesPort,
    private readonly getDreEntries: GetDreEntriesPort,
    private readonly saveDeliveryExtras: SaveDreDeliveryExtrasPort,
    private readonly toClassify: GetCashFlowToClassifyPort,
    /** null quando o módulo é montado sem as portas das passagens. */
    private readonly confirmPassThrough: ConfirmPassThroughPort | null,
  ) {
    this.router = Router();
    this.registerRoutes();
  }

  private registerRoutes(): void {
    /**
     * GET /reports/dre/vendas-restaurante?year=&month=
     * Só as vendas do restaurante (Vendus) do mês, sem IVA e por cartão/dinheiro/outros — a parte lenta da
     * DRE; o Mapa pede-a em paralelo com `resultado?restaurante=0` e mostra cada uma quando chega.
     */
    this.router.get("/reports/dre/vendas-restaurante", async (req, res) => {
      try {
        res.json(await this.getDreRestaurantSales.execute({
          organizationId: req.auth!.orgId,
          year: Number(req.query["year"]),
          month: Number(req.query["month"]),
        }));
      } catch (e: unknown) {
        if (e instanceof InvalidCashFlowPeriodError) {
          res.status(400).json({ error: e.message });
          return;
        }
        const msg = e instanceof Error ? e.message : "Internal error";
        res.status(500).json({ error: msg });
      }
    });

    /**
     * GET /reports/dre/parametros?year=&month=
     * Parâmetros da DRE do mês (taxas do delivery, taxa do TPA, IVA teórico, marketing); `source` diz
     * se são do mês, herdados do último mês com valores ou os de omissão.
     */
    this.router.get("/reports/dre/parametros", async (req, res) => {
      try {
        res.json(await this.getDreParameters.execute({
          organizationId: req.auth!.orgId,
          year: Number(req.query["year"]),
          month: Number(req.query["month"]),
        }));
      } catch (e: unknown) {
        if (e instanceof InvalidCashFlowPeriodError) {
          res.status(400).json({ error: e.message });
          return;
        }
        const msg = e instanceof Error ? e.message : "Internal error";
        res.status(500).json({ error: msg });
      }
    });

    /**
     * PUT /reports/dre/parametros?year=&month=
     * Grava os parâmetros do mês. Body: DreParameters (percentagens 0–100; marketing sem IVA, cêntimos).
     */
    this.router.put("/reports/dre/parametros", async (req, res) => {
      try {
        res.json(await this.saveDreParameters.execute({
          organizationId: req.auth!.orgId,
          year: Number(req.query["year"]),
          month: Number(req.query["month"]),
          parameters: (req.body ?? {}) as DreParameters,
          updatedBy: req.auth!.email ?? null,
        }));
      } catch (e: unknown) {
        if (e instanceof InvalidCashFlowPeriodError || e instanceof InvalidDreParametersError) {
          res.status(400).json({ error: e.message });
          return;
        }
        const msg = e instanceof Error ? e.message : "Internal error";
        res.status(500).json({ error: msg });
      }
    });

    /**
     * PUT /reports/dre/plataformas-extras?year=&month=
     * Ads e mercadoria oferecida do mês por plataforma, lançados à mão no fim do mês (sem IVA, cêntimos).
     * Body: { marketingNetCents: { uber_eats, glovo, bolt_food }, offeredNetCents: { … } }.
     */
    this.router.put("/reports/dre/plataformas-extras", async (req, res) => {
      try {
        const body = (req.body ?? {}) as { marketingNetCents?: Record<string, number>; offeredNetCents?: Record<string, number> };
        res.json(await this.saveDeliveryExtras.execute({
          organizationId: req.auth!.orgId,
          year: Number(req.query["year"]),
          month: Number(req.query["month"]),
          marketingNetCents: body.marketingNetCents ?? {},
          offeredNetCents: body.offeredNetCents ?? {},
          updatedBy: req.auth!.email ?? null,
        }));
      } catch (e: unknown) {
        if (e instanceof InvalidCashFlowPeriodError || e instanceof InvalidDreParametersError) {
          res.status(400).json({ error: e.message });
          return;
        }
        const msg = e instanceof Error ? e.message : "Internal error";
        res.status(500).json({ error: msg });
      }
    });

    /**
     * GET /reports/dre/conferencia-vendas?year=&month=
     * Vendas do restaurante no Vendus × banco: cartão ↔ créditos TPA (taxa implícita), numerário ↔ depósitos.
     */
    this.router.get("/reports/dre/conferencia-vendas", async (req, res) => {
      try {
        const result = await this.getSalesReconciliation.execute({
          organizationId: req.auth!.orgId,
          year: Number(req.query["year"]),
          month: Number(req.query["month"]),
        });
        res.json(result);
      } catch (e: unknown) {
        if (e instanceof InvalidCashFlowPeriodError) {
          res.status(400).json({ error: e.message });
          return;
        }
        const msg = e instanceof Error ? e.message : "Internal error";
        res.status(500).json({ error: msg });
      }
    });

    /**
     * GET /reports/dre/resultado?year=&month=
     * DRE a partir da conciliação bancária: receita e gastos sem IVA, ajustes manuais e saldo do IVA.
     * `restaurante=0`: sem as vendas do Vendus (rápido; o Mapa mostra os custos enquanto as vendas carregam).
     */
    this.router.get("/reports/dre/resultado", async (req, res) => {
      try {
        const result = await this.getDre.execute({
          organizationId: req.auth!.orgId,
          year: Number(req.query["year"]),
          month: Number(req.query["month"]),
          withRestaurantSales: req.query["restaurante"] !== "0",
        });
        res.json(result);
      } catch (e: unknown) {
        if (e instanceof InvalidCashFlowPeriodError) {
          res.status(400).json({ error: e.message });
          return;
        }
        const msg = e instanceof Error ? e.message : "Internal error";
        res.status(500).json({ error: msg });
      }
    });

    /**
     * GET /reports/dre/pagamentos?year=&month=
     * Os pagamentos por trás de cada rubrica da DRE (descrição do extrato, documento, data do pagamento
     * e da competência). Permissão de Bancos (`finance.banking`): mostra o descritivo dos movimentos.
     */
    this.router.get("/reports/dre/pagamentos", async (req, res) => {
      try {
        res.json(await this.getDreEntries.execute({
          organizationId: req.auth!.orgId,
          year: Number(req.query["year"]),
          month: Number(req.query["month"]),
        }));
      } catch (e: unknown) {
        if (e instanceof InvalidCashFlowPeriodError) {
          res.status(400).json({ error: e.message });
          return;
        }
        const msg = e instanceof Error ? e.message : "Internal error";
        res.status(500).json({ error: msg });
      }
    });

    /**
     * GET /reports/dre/fluxo-caixa/por-classificar?year=&month=
     * Fluxo V2: os maiores movimentos por classificar e as passagens prováveis, com o descritivo do extrato.
     * Permissão de Bancos (`finance.banking`), como os pagamentos da DRE.
     */
    this.router.get("/reports/dre/fluxo-caixa/por-classificar", async (req, res) => {
      try {
        res.json(await this.toClassify.toClassify({ organizationId: req.auth!.orgId, year: Number(req.query["year"]), month: Number(req.query["month"]) }));
      } catch (e: unknown) {
        if (e instanceof InvalidCashFlowPeriodError) {
          res.status(400).json({ error: e.message });
          return;
        }
        res.status(500).json({ error: e instanceof Error ? e.message : "Internal error" });
      }
    });

    /**
     * POST /reports/dre/fluxo-caixa/passagens?year=&month=  Body: { creditId, debitId }
     * Confirma uma passagem sugerida: os dois movimentos ficam na categoria «Passagens» e deixam de contar.
     */
    this.router.post("/reports/dre/fluxo-caixa/passagens", async (req, res) => {
      if (!this.confirmPassThrough) {
        res.status(501).json({ error: "Passagens indisponíveis." });
        return;
      }
      const body = (req.body ?? {}) as { creditId?: unknown; debitId?: unknown };
      if (typeof body.creditId !== "string" || typeof body.debitId !== "string") {
        res.status(400).json({ error: "Indique a entrada e a saída da passagem." });
        return;
      }
      try {
        await this.confirmPassThrough.execute({
          organizationId: req.auth!.orgId,
          year: Number(req.query["year"]),
          month: Number(req.query["month"]),
          creditId: body.creditId,
          debitId: body.debitId,
        });
        res.status(204).end();
      } catch (e: unknown) {
        if (e instanceof InvalidCashFlowPeriodError || e instanceof InvalidPassThroughError) {
          res.status(400).json({ error: e.message });
          return;
        }
        res.status(500).json({ error: e instanceof Error ? e.message : "Internal error" });
      }
    });

    /**
     * GET /reports/dre/fluxo-caixa/para-tratar
     * Estado atual (não depende do mês): contas a pagar em aberto / em atraso e faturas por rever.
     */
    this.router.get("/reports/dre/fluxo-caixa/para-tratar", async (req, res) => {
      try {
        res.json(await this.getToHandle.execute({ organizationId: req.auth!.orgId }));
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : "Internal error";
        res.status(500).json({ error: msg });
      }
    });

    /**
     * GET /reports/dre/fluxo-caixa?year=&month=
     * Entradas vs saídas do banco por dia, despesas por centro de custo e % justificada.
     */
    this.router.get("/reports/dre/fluxo-caixa", async (req, res) => {
      try {
        const result = await this.getCashFlow.execute({
          organizationId: req.auth!.orgId,
          year: Number(req.query["year"]),
          month: Number(req.query["month"]),
        });
        res.json(result);
      } catch (e: unknown) {
        if (e instanceof InvalidCashFlowPeriodError) {
          res.status(400).json({ error: e.message });
          return;
        }
        const msg = e instanceof Error ? e.message : "Internal error";
        res.status(500).json({ error: msg });
      }
    });
  }
}
