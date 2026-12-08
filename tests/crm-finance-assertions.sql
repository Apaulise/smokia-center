-- Requiere las migraciones de equipos y de gastos aplicadas. Los datos se revierten.
begin;

insert into auth.users(id) values
  ('00000000-0000-4000-8000-000000000401'),
  ('00000000-0000-4000-8000-000000000402'),
  ('00000000-0000-4000-8000-000000000403'),
  ('00000000-0000-4000-8000-000000000404');
insert into public.teams(id, owner_id) values
  ('00000000-0000-4000-8000-000000000410', '00000000-0000-4000-8000-000000000401'),
  ('00000000-0000-4000-8000-000000000420', '00000000-0000-4000-8000-000000000403');
insert into public.team_members(owner_id, team_id) values
  ('00000000-0000-4000-8000-000000000401', '00000000-0000-4000-8000-000000000410'),
  ('00000000-0000-4000-8000-000000000402', '00000000-0000-4000-8000-000000000410'),
  ('00000000-0000-4000-8000-000000000403', '00000000-0000-4000-8000-000000000420');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000401';
insert into public.crm_billing_expenses(request_id, title, category, currency, spent_on, amount_minor)
values ('00000000-0000-4000-8000-000000000411', 'Gasto equipo A', 'software', 'USD', '2025-12-10', 12505);

do $$
begin
  if not exists (
    select 1 from public.crm_billing_expenses where title = 'Gasto equipo A' and version = 1 and created_by = auth.uid()
  ) then
    raise exception 'El alta no quedó visible con la membresía y autoría correctas';
  end if;
  begin
    insert into public.crm_billing_expenses(request_id, title, category, currency, spent_on, amount_minor)
    values ('00000000-0000-4000-8000-000000000411', 'Gasto repetido', 'software', 'USD', '2025-12-10', 12505);
    raise exception 'El mismo intento produjo dos gastos';
  exception when unique_violation then null;
  end;
  begin
    insert into public.crm_billing_expenses(team_id, title, category, currency, spent_on, amount_minor)
    values ('00000000-0000-4000-8000-000000000420', 'Gasto cruzado', 'software', 'USD', '2025-12-10', 12505);
    raise exception 'Se pudo escribir un gasto para otro equipo';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.crm_billing_expenses(title, category, currency, spent_on, amount_minor)
    values ('Gasto futuro', 'software', 'USD', current_date + 2, 12505);
    raise exception 'Se aceptó una fecha futura';
  exception when check_violation then null;
  end;
  begin
    insert into public.crm_billing_expenses(title, category, currency, spent_on, amount_minor)
    values ('Gasto sin categoría válida', 'inventada', 'USD', '2025-12-10', 12505);
    raise exception 'Se aceptó una categoría inválida';
  exception when check_violation then null;
  end;
end $$;

set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000402';
do $$
begin
  if not exists (select 1 from public.crm_billing_expenses where title = 'Gasto equipo A' and amount_minor = 12505) then
    raise exception 'Un compañero no ve el gasto';
  end if;
  update public.crm_billing_expenses set voided = true where title = 'Gasto equipo A' and version = 1;
  if not found or not exists (
    select 1 from public.crm_billing_expenses where title = 'Gasto equipo A' and version = 2 and voided
  ) then
    raise exception 'No se guardó la anulación con el control de versión';
  end if;
  update public.crm_billing_expenses set amount_minor = 40000 where title = 'Gasto equipo A' and version = 1;
  if found then raise exception 'Se aplicó una edición obsoleta'; end if;
end $$;

set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000403';
insert into public.crm_billing_expenses(request_id, title, category, currency, spent_on, amount_minor)
values ('00000000-0000-4000-8000-000000000411', 'Gasto equipo B', 'operations', 'ARS', '2025-12-10', 90000);

do $$
begin
  if exists (select 1 from public.crm_billing_expenses where title = 'Gasto equipo A') then
    raise exception 'Se expuso un gasto entre equipos';
  end if;
  update public.crm_billing_expenses set voided = false where title = 'Gasto equipo A';
  if found then raise exception 'Una cuenta ajena editó el gasto'; end if;
end $$;

set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000404';
do $$
begin
  if exists (select 1 from public.crm_billing_expenses) then
    raise exception 'Se expusieron gastos a un usuario sin equipo';
  end if;
  begin
    insert into public.crm_billing_expenses(title, category, currency, spent_on, amount_minor)
    values ('Gasto sin equipo', 'software', 'USD', '2025-12-10', 12505);
    raise exception 'Un usuario sin equipo pudo crear un gasto';
  exception when insufficient_privilege then null;
  end;
end $$;

rollback;
