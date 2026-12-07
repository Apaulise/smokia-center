-- Un acuerdo y sus cobros se editan de forma atómica. Los importes se guardan en centavos.
create table public.crm_billing_entries (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.crm_clients(id) on delete restrict,
  project_id uuid,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  currency text not null check (currency in ('USD', 'ARS', 'EUR', 'BRL', 'UYU')),
  agreed_on date not null,
  due_on date check (due_on >= agreed_on),
  voided boolean not null default false,
  items jsonb not null,
  payments jsonb not null default '[]'::jsonb,
  version integer not null default 1,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (project_id, client_id) references public.crm_projects(id, client_id) on delete restrict
);

create index crm_billing_client on public.crm_billing_entries (client_id);
create index crm_billing_project on public.crm_billing_entries (project_id);
create index crm_billing_currency on public.crm_billing_entries (currency) where not voided;

alter table public.crm_billing_entries enable row level security;
revoke all on public.crm_billing_entries from public, anon, authenticated;
grant select on public.crm_billing_entries to authenticated;
grant insert (client_id, project_id, title, currency, agreed_on, due_on, voided, items, payments)
  on public.crm_billing_entries to authenticated;
grant update (client_id, project_id, title, currency, agreed_on, due_on, voided, items, payments)
  on public.crm_billing_entries to authenticated;

-- Hereda tanto la visibilidad de equipo como las revocaciones del cliente.
create policy crm_billing_visible_client on public.crm_billing_entries for all to authenticated
  using (exists (select 1 from public.crm_clients c where c.id = client_id))
  with check (exists (select 1 from public.crm_clients c where c.id = client_id));

create function public.crm_validate_billing_entry()
returns trigger language plpgsql set search_path = '' as $$
declare
  amount numeric;
  item jsonb;
  agreed numeric := 0;
  collected numeric := 0;
  today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if jsonb_typeof(new.items) <> 'array' or jsonb_typeof(new.payments) <> 'array' then
    raise exception 'Ítems o cobros inválidos' using errcode = '23514';
  end if;
  if jsonb_array_length(new.items) not between 1 and 50 or jsonb_array_length(new.payments) > 50 then
    raise exception 'Cantidad de ítems o cobros inválida' using errcode = '23514';
  end if;

  for item in select value from jsonb_array_elements(new.items)
  loop
    if jsonb_typeof(item->'detail') is distinct from 'string'
      or char_length(btrim(item->>'detail')) not between 1 and 180
      or jsonb_typeof(item->'amount_minor') is distinct from 'number' then
      raise exception 'Ítem inválido' using errcode = '23514';
    end if;
    amount := (item->>'amount_minor')::numeric;
    if amount not between 1 and 100000000000 or trunc(amount) <> amount then
      raise exception 'Importe inválido' using errcode = '23514';
    end if;
    agreed := agreed + amount;
  end loop;

  for item in select value from jsonb_array_elements(new.payments)
  loop
    if jsonb_typeof(item->'paid_on') is distinct from 'string'
      or (item->>'paid_on') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or jsonb_typeof(item->'amount_minor') is distinct from 'number' then
      raise exception 'Cobro inválido' using errcode = '23514';
    end if;
    if (item->>'paid_on')::date > today then
      raise exception 'La fecha de cobro no puede estar en el futuro' using errcode = '23514';
    end if;
    amount := (item->>'amount_minor')::numeric;
    if amount not between 1 and 100000000000 or trunc(amount) <> amount then
      raise exception 'Importe inválido' using errcode = '23514';
    end if;
    collected := collected + amount;
  end loop;

  if collected > agreed or (new.voided and collected > 0) then
    raise exception 'Los cobros no coinciden con el estado del acuerdo' using errcode = '23514';
  end if;
  if TG_OP = 'UPDATE' then
    if old.currency <> new.currency and jsonb_array_length(old.payments) > 0 then
      raise exception 'No se puede cambiar la moneda de un acuerdo con cobros' using errcode = '23514';
    end if;
    new.version := old.version + 1;
    new.updated_at := now();
  end if;
  return new;
end
$$;
create trigger crm_validate_billing_entry before insert or update on public.crm_billing_entries
for each row execute function public.crm_validate_billing_entry();
revoke all on function public.crm_validate_billing_entry() from public, anon, authenticated;

create function public.crm_billing_collected(p_currency text, p_from date, p_to date)
returns numeric language sql stable security invoker set search_path = '' as $$
  select coalesce(sum((payment.value->>'amount_minor')::numeric), 0) / 100
  from public.crm_billing_entries entry
  cross join lateral jsonb_array_elements(entry.payments) payment
  where entry.currency = p_currency and not entry.voided
    and (payment.value->>'paid_on')::date between p_from and p_to
$$;
revoke all on function public.crm_billing_collected(text, date, date) from public, anon, authenticated;
grant execute on function public.crm_billing_collected(text, date, date) to authenticated;
