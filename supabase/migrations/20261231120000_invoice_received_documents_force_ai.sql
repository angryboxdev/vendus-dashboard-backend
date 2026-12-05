-- «O QR da AT manda» (decisão de 2026-12-05): um PDF sem QR é recusado sem IA, mas o ficheiro fica
-- guardado para «É fatura — ler com IA». force_ai marca o documento a ler pela IA mesmo sem QR.
-- Só aditiva. Rollback: docs/migrations/rollback/20261231120000_invoice_received_documents_force_ai.sql
alter table public.invoice_received_documents add column if not exists force_ai boolean not null default false;
comment on column public.invoice_received_documents.force_ai is 'Ler pela IA mesmo sem QR da AT («É fatura — ler com IA»).';
