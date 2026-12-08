# Module: loans

> Status: active (F1–F4 em produção: motor, API, repartição no fluxo de caixa/DRE, página dentro das Recorrências — backend #227–#228, frontend #199–#200; F5 leitura do contrato por fazer)
> Last updated: 2026-12-08

---

## What it is and what it's for (business perspective)

A gerência regista os empréstimos bancários da empresa a partir do contrato. A aplicação calcula o plano de prestações e reparte cada prestação debitada no banco em capital, juros, comissões e imposto do selo.

**The problem it solves:**
O banco cobra a prestação num só débito. Sem este módulo, a DRE fica inflacionada pelo capital (que não é custo) ou fica sem os juros. A dívida em falta e os encargos da contratação também não aparecem em lado nenhum.

**The flow from the business's point of view:**

```
Gerência                                Aplicação
──────────────────────                  ──────────────────────
1. Carrega o contrato (ou preenche)  →  2. Lê os campos das Condições Particulares
3. Confirma os campos                →  4. Calcula o plano e compara com o extrato
5. Grava                             →  6. Cria/adota a recorrência e o movimento recorrente
                                        7. Todos os meses reparte o débito da prestação
```

**Key concepts for the business:**

- **Carência** — meses em que só se pagam juros e encargos, sem capital.
- **Prestação** — o débito mensal: capital + juros + comissões + imposto do selo.
- **Encargos de contratação** — comissão de abertura e imposto do selo, descontados no crédito do desembolso.

---

## Technical purpose

Calcula de forma determinística o plano de um empréstimo e a repartição de cada débito real. Não lê extratos, não paga ocorrências e não escreve na DRE: liga-se a esses módulos por portas (F2–F3). Spec: `.scratch/emprestimos/spec.md`.

## Domain concepts

- **`LoanTerms`** — condições do contrato: montante, TAN, carência, amortização, modalidade (`equal_capital` | `annuity`), datas, comissões e imposto do selo. Valida os limites.
- **`Installment`** — uma prestação do plano, em cêntimos, com a dívida antes e depois e a TAN usada.
- **`buildSchedule`** — regras confirmadas ao cêntimo no piloto:
  - juros = dívida × TAN ÷ 12;
  - comissão de acompanhamento = máx(% × base, mínimo) ÷ 12, com base = dívida no início de cada anuidade;
  - processamento fixo;
  - imposto do selo arredondado à parte sobre juros e sobre comissões;
  - vencimento ao fim de semana passa para o dia útil seguinte;
  - mudanças de TAN só dali em diante.
- **`openingCharges`** — encargos da contratação e valor líquido creditado.
- **`splitDebit`** — o extrato manda. Capital, comissões e o selo das comissões vêm do plano; os juros (e o seu selo) são o resto. Fora da tolerância (2 € ou 2 %), reparte em proporção e marca `divergent`.
- **`inferTanPct`** — TAN implícita num débito real, para projetar os meses seguintes.
- **`matchInstallments`** — liga cada prestação ao débito mais próximo, entre 3 dias antes e 5 dias depois do vencimento.

## Ports

### Input (use cases)

- `PreviewLoanUseCase` — plano + comparação com o extrato (prestações vencidas: batem / diferença / em falta) + crédito do desembolso. Não grava nada (3.º passo da gaveta).
- `CreateLoanUseCase` — garante as categorias, cria ou adota a recorrência «Prestação» (cria as ocorrências dos próximos 3 meses e atualiza o previsto de todas as que estão em aberto), cria ou adota o movimento recorrente na conta, liga o desembolso e grava.
- `ListLoansUseCase` / `GetLoanUseCase` — lista (com o `recurrenceId`, para as Recorrências abrirem o empréstimo; dívida em falta, próxima prestação, termo, % pago, meses em atraso ou com diferença) e detalhe (plano com estado e repartição real de cada mês, cartões).
- `UpdateLoanUseCase` — corrige condições ou regista uma nova TAN; o previsto dos meses em aberto acompanha.
- `LoanSplitsService` (`LoanSplitsPort`, para o cash-flow) — repartição de um débito de prestação (recorrência + mês) em capital e encargos, e encargos da contratação num intervalo.

### Output (domain dependencies)

- `LoanRepositoryPort` — empréstimos e mudanças de TAN.
- `AccountDebitsReadPort` — débitos da conta com o texto da prestação; crédito do desembolso.
- `RecurrenceProvisionPort` — criar/adotar a recorrência e o movimento recorrente; previsto por mês.
- `LoanCategoriesPort` — capital (código FDR.04) e «Juros e encargos de financiamento» (criada se faltar).

## Adapters

### Input

- `createLoanRouter` → `GET /api/loans`, `GET /api/loans/:id`, `POST /api/loans/preview`, `POST /api/loans`, `PATCH /api/loans/:id` (permissão `finance.banking`).

### Output

- `SupabaseLoanRepository` — tabelas `loans` e `loan_rate_changes` (migração `20261231160000_loans.sql`). O plano não se grava: calcula-se na leitura.
- `BankStatementsAccountDebitsAdapter` — `ListAccountMovementsPort` do bank-statements.
- `RecurrenceProvisionAdapter` — `CreateRecurrencePort` e `SetOccurrenceForecastsPort` (payable-recurrences) e `CreateReconciliationRulePort` (bank-statements). A regra criada não tem categoria: a repartição vem do plano.
- `FinancialBaseLoanCategoriesAdapter` — `ListCostCenterCategoriesPort` e `CreateCostCenterCategoryPort` (financial-base).

## Design decisions

- **O extrato manda (ADR-0047).** Os juros de um mês são o débito real menos o capital e os encargos do plano. Uma mudança da Euribor fica certa no próprio mês, sem ninguém atualizar a taxa.
- **Fórmulas do piloto.** As fórmulas são as que reproduzem o empréstimo da CGD ao cêntimo (289,02 € e 64 272,00 €). Outros bancos podem arredondar ou contar dias de outra forma; serão validados com casos reais.
- **Prestação constante (`annuity`).** É fixada no início da amortização e recalculada só quando a TAN muda. A última prestação acerta os cêntimos.
- **Uso interno.** A repartição serve de controlo de gestão, não de registo contabilístico oficial (decisão do utilizador, 2026-12-07).

- **Plano calculado na leitura, sem prestações gravadas.** As ligações prestação ↔ débito também se calculam a partir do extrato, por isso ficam sempre atuais. Mudanças de TAN gravam-se à parte, para os meses anteriores não mudarem.
- **Previsto: criar só nos próximos 3 meses, atualizar todos.** Criar as 55 ocorrências até ao fim encheria «A pagar». Todas as ocorrências em previsão que já existam são atualizadas para o valor do plano. A recorrência fica com o valor do 1.º mês depois do horizonte, que é o que o gerador mensal usa a seguir (corrigido a 2026-12-07: uma ocorrência de março já gerada tinha ficado com o valor da carência).
- **Repartição no fluxo de caixa.** O débito de uma prestação ligado à ocorrência fica repartido pelo plano, mesmo que o movimento tenha categoria própria (ex.: uma regra antiga).
- **«Próxima prestação».** É a primeira por vencer; as vencidas sem débito contam como «em atraso».
- **`loan_expense_cents`.** A despesa de empréstimos lançada à mão nos parâmetros da DRE (prestações fora do banco) é outra coisa e não se sobrepõe.

## How to test

```
npx jest src/modules/loans
```

## Known issues / tech debt

- Feriados não entram no cálculo do vencimento; a ligação ao débito tolera até 5 dias.
