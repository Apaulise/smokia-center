-- Gastos efectivamente pagados por el equipo, en centavos y sin conversiones.
create table public.crm_billing_expenses (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete restrict,
  request_id uuid not null default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 160 and title ~ '[^[:space:]]'),
  category text not null check (category in ('software', 'contractors', 'marketing', 'operations', 'taxes', 'other')),
  currency text not null check (currency in ('USD', 'ARS', 'EUR', 'BRL', 'UYU')),
  spent_on date not null check (isfinite(spent_on) and spent_on between date '0001-01-01' and date '9999-12-31'),
  amount_minor bigint not null check (amount_minor between 1 and 100000000000),
  voided boolean not null default false,
  version integer not null default 1,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (team_id, request_id)
);

create index crm_billing_expenses_team_date on public.crm_billing_expenses (team_id, spent_on desc, id);

alter table public.crm_billing_expenses enable row level security;
revoke all on public.crm_billing_expenses from public, anon, authenticated;
grant select on public.crm_billing_expenses to authenticated;
grant insert (request_id, title, category, currency, spent_on, amount_minor, voided)
  on public.crm_billing_expenses to authenticated;
grant update (title, category, currency, spent_on, amount_minor, voided)
  on public.crm_billing_expenses to authenticated;

create policy crm_billing_expenses_team on public.crm_billing_expenses for all to authenticated
  using (team_id = (select team_id from public.team_members where owner_id = (select auth.uid())))
  with check (team_id = (select team_id from public.team_members where owner_id = (select auth.uid())));

create function public.crm_validate_billing_expense()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.spent_on > (now() at time zone 'America/Argentina/Buenos_Aires')::date then
    raise exception 'La fecha del gasto no puede estar en el futuro' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' then
    if new.team_id is null then
      select team_id into new.team_id from public.team_members where owner_id = (select auth.uid());
    end if;
    if new.team_id is null then
      raise exception 'El usuario no pertenece a un equipo' using errcode = '42501';
    end if;
  else
    new.version := old.version + 1;
    new.updated_at := now();
  end if;
  return new;
end;
$$;
create trigger crm_validate_billing_expense before insert or update on public.crm_billing_expenses
for each row execute function public.crm_validate_billing_expense();
revoke all on function public.crm_validate_billing_expense() from public, anon, authenticated;
