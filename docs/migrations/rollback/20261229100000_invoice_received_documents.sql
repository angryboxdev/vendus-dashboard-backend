-- Rollback de supabase/migrations/20261229100000_invoice_received_documents.sql
-- Fazer antes o rollback do código. As faturas criadas pela fila ficam (são faturas normais);
-- perde-se só a fila. Os ficheiros por ler em invoice-documents/<org>/inbox/ têm de ser apagados à parte.
drop table if exists public.invoice_received_documents;
