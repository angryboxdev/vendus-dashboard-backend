-- Rollback de 20261231160000_loans.sql (apaga os empréstimos registados).
drop table if exists public.loan_rate_changes;
drop table if exists public.loans;
