alter table public.appointments
  add column call_type text check (call_type in ('discovery', 'sales', 'onboarding')),
  add column call_outcome text check (call_outcome is null or (call_outcome in ('won', 'follow_up', 'lost') and status = 'REALIZADA')),
  add column client_id uuid references public.crm_clients(id) on delete set null,
  add constraint appointments_one_context check (num_nonnulls(lead_id, client_id) <= 1);

create index appointments_client_idx on public.appointments(client_id) where client_id is not null;

-- Aplica la misma visibilidad que el selector del CRM, también a escrituras vía Data API.
create function public.check_appointment_context()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE'
    and (new.lead_id, new.client_id, new.owner_id) is not distinct from (old.lead_id, old.client_id, old.owner_id) then
    return new;
  end if;
  if (new.lead_id is not null and not exists (
    select 1 from public.leads l where l.id = new.lead_id and l.owner_id = new.owner_id
  )) or (new.client_id is not null and not exists (
    select 1 from public.crm_clients c where c.id = new.client_id
  )) then
    raise exception 'Lead o cliente no disponible' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger check_appointment_context
before insert or update of lead_id, client_id, owner_id on public.appointments
for each row execute function public.check_appointment_context();

revoke all on function public.check_appointment_context() from public, anon, authenticated;

-- Conserva los argumentos y la lectura compartida de la agenda.
drop function public.team_appointments(timestamptz, timestamptz, boolean, integer);

create function public.team_appointments(
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_list boolean default false,
  p_limit integer default 500
)
returns table (
  id uuid,
  owner_id uuid,
  lead_id uuid,
  title text,
  starts_at timestamptz,
  ends_at timestamptz,
  status public.appointment_status,
  meeting_url text,
  notes text,
  created_at timestamptz,
  updated_at timestamptz,
  lead_name text,
  lead_status public.lead_status,
  call_type text,
  call_outcome text,
  client_id uuid,
  client_name text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    a.id,
    a.owner_id,
    a.lead_id,
    a.title,
    a.starts_at,
    a.ends_at,
    a.status,
    case when a.owner_id = (select auth.uid()) then a.meeting_url end,
    case when a.owner_id = (select auth.uid()) then a.notes end,
    a.created_at,
    a.updated_at,
    l.name,
    l.status,
    a.call_type,
    a.call_outcome,
    case when a.owner_id = (select auth.uid()) then a.client_id else c.id end,
    c.name
  from public.appointments a
  join public.team_members me
    on me.owner_id = (select auth.uid())
  join public.team_members teammate
    on teammate.team_id = me.team_id
   and teammate.owner_id = a.owner_id
  left join public.leads l
    on l.id = a.lead_id
   and l.owner_id = a.owner_id
  left join public.crm_clients c
    on c.id = a.client_id
   and public.crm_can_access(c.owner_id)
  where
    (
      p_list
      and (a.starts_at >= now() or a.status in ('AGENDADA', 'CONFIRMADA'))
    )
    or
    (
      not p_list
      and (p_from is null or a.starts_at >= p_from)
      and (p_to is null or a.starts_at < p_to)
    )
  order by a.starts_at, a.id
  limit least(greatest(coalesce(p_limit, 500), 1), 1000);
$$;

revoke all on function public.team_appointments(timestamptz, timestamptz, boolean, integer) from public, anon;
grant execute on function public.team_appointments(timestamptz, timestamptz, boolean, integer) to authenticated;
