-- Um NIF = um fornecedor por organização (CONTEXT.md «Fornecedor»).
--
-- 1. Normaliza os NIF guardados (sem espaços, pontos nem hífens, maiúsculas; vazio → NULL), a mesma
--    regra de `normalizeSupplierNif` no domínio.
-- 2. Junta fornecedores com o mesmo NIF na mesma organização: fica o mais antigo; todas as referências
--    (qualquer FK que aponte para suppliers.id, simples ou composta com org_id) passam para ele. Se a
--    mudança violar uma unicidade na tabela de destino (ex.: a mesma pista de importação nos dois),
--    a linha do duplicado é apagada — o mais antigo já tem a equivalente. Depois o duplicado é apagado.
--    À data (2026-12-01) havia 1 par em produção: um órfão sem faturas, criado por uma confirmação
--    recusada (bug corrigido nesta mesma alteração), e o fornecedor real.
-- 3. Índice único parcial (org_id, nif) para fornecedores com NIF; sem NIF não colidem.

update public.suppliers
set nif = nullif(upper(regexp_replace(nif, '[\s.\-]', '', 'g')), '')
where nif is distinct from nullif(upper(regexp_replace(nif, '[\s.\-]', '', 'g')), '');

do $$
declare
  dup record;
  fk record;
begin
  for dup in
    select s.id as dup_id, k.keeper_id
    from public.suppliers s
    join (
      select distinct on (org_id, nif) org_id, nif, id as keeper_id
      from public.suppliers
      where nif is not null
      order by org_id, nif, created_at, id
    ) k on k.org_id = s.org_id and k.nif = s.nif and k.keeper_id <> s.id
  loop
    -- Colunas que referenciam suppliers.id (em FKs simples ou compostas com org_id).
    for fk in
      select distinct cl.relname as tbl, att.attname as col
      from pg_constraint c
      join pg_class cl on cl.oid = c.conrelid
      join pg_namespace ns on ns.oid = cl.relnamespace and ns.nspname = 'public'
      cross join lateral unnest(c.conkey, c.confkey) as m(src, dst)
      join pg_attribute att on att.attrelid = c.conrelid and att.attnum = m.src
      join pg_attribute ref on ref.attrelid = c.confrelid and ref.attnum = m.dst
      where c.contype = 'f' and c.confrelid = 'public.suppliers'::regclass and ref.attname = 'id'
    loop
      begin
        execute format('update public.%I set %I = $1 where %I = $2', fk.tbl, fk.col, fk.col)
          using dup.keeper_id, dup.dup_id;
      exception when unique_violation then
        execute format('delete from public.%I where %I = $1', fk.tbl, fk.col) using dup.dup_id;
      end;
    end loop;
    delete from public.suppliers where id = dup.dup_id;
  end loop;
end $$;

create unique index if not exists suppliers_org_nif_unique
  on public.suppliers (org_id, nif)
  where nif is not null;
