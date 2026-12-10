begin;

create table public.crm_telegram_settings (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  chat_id bigint unique check (chat_id between 1 and 4503599627370495),
  pair_hash text unique check (pair_hash ~ '^[0-9a-f]{64}$'),
  pair_expires_at timestamptz,
  instagram_account_id uuid references public.channel_accounts(id) on delete set null,
  call_alerts boolean not null default false,
  task_alerts boolean not null default false,
  enabled_at timestamptz,
  check ((pair_hash is null) = (pair_expires_at is null))
);

create table public.crm_telegram_deliveries (
  owner_id uuid not null references auth.users(id) on delete cascade,
  event_key text not null,
  kind text not null check (kind in ('instagram', 'call', 'task')),
  target_id uuid not null,
  attempts integer not null check (attempts between 1 and 5),
  run_id uuid not null,
  attempted_at timestamptz not null,
  next_attempt_at timestamptz not null,
  delivered_at timestamptz,
  last_error text,
  primary key (owner_id, event_key)
);
create index crm_telegram_delivery_target
  on public.crm_telegram_deliveries(owner_id, target_id, attempted_at desc)
  where kind = 'instagram';

create table public.crm_telegram_runner (
  singleton boolean primary key default true check (singleton),
  run_id uuid,
  lease_until timestamptz not null default '-infinity',
  blocked_until timestamptz not null default '-infinity'
);
insert into public.crm_telegram_runner default values;

alter table public.crm_telegram_settings enable row level security;
alter table public.crm_telegram_deliveries enable row level security;
alter table public.crm_telegram_runner enable row level security;
revoke all on public.crm_telegram_settings, public.crm_telegram_deliveries, public.crm_telegram_runner
  from public, anon, authenticated, service_role;

create function public.crm_telegram_status()
returns table (
  linked boolean, active boolean, instagram_account_id uuid, call_alerts boolean,
  task_alerts boolean, last_sent_at timestamptz, last_error text
)
language sql stable security definer set search_path = '' as $$
  select s.chat_id is not null, s.enabled_at is not null, s.instagram_account_id,
    s.call_alerts, s.task_alerts,
    (select max(d.delivered_at) from public.crm_telegram_deliveries d where d.owner_id = s.owner_id),
    (select d.last_error from public.crm_telegram_deliveries d where d.owner_id = s.owner_id
       order by d.attempted_at desc, d.event_key limit 1)
  from public.crm_telegram_settings s where s.owner_id = (select auth.uid())
$$;

create function public.crm_telegram_configure(p_account uuid, p_calls boolean, p_tasks boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null or p_calls is null or p_tasks is null then return false; end if;
  if p_account is not null and not exists (
    select 1 from public.channel_accounts a
    where a.id = p_account and a.owner_id = actor and a.channel = 'INSTAGRAM' and a.status = 'ACTIVA'
  ) then return false; end if;
  if p_account is null and not p_calls and not p_tasks then return false; end if;

  update public.crm_telegram_settings s set
    enabled_at = case when s.instagram_account_id is distinct from p_account then now()
      else coalesce(s.enabled_at, now()) end,
    instagram_account_id = p_account, call_alerts = p_calls, task_alerts = p_tasks
  where s.owner_id = actor and s.chat_id is not null;
  return found;
end
$$;

create function public.crm_telegram_pause()
returns void language sql security definer set search_path = '' as $$
  update public.crm_telegram_settings set enabled_at = null where owner_id = (select auth.uid())
$$;

create function public.crm_telegram_pair_start(p_hash text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null or p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then return false; end if;
  insert into public.crm_telegram_settings as s (owner_id, pair_hash, pair_expires_at)
  values (actor, p_hash, now() + interval '10 minutes')
  on conflict (owner_id) do update set pair_hash = excluded.pair_hash, pair_expires_at = excluded.pair_expires_at
  where s.chat_id is null;
  return found;
end
$$;

create function public.crm_telegram_pair_finish(p_hash text, p_chat bigint)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_chat is null or p_chat not between 1 and 4503599627370495 then return false; end if;
  update public.crm_telegram_settings s
  set chat_id = p_chat, pair_hash = null, pair_expires_at = null, enabled_at = null
  where s.pair_hash = p_hash and s.pair_expires_at > now() and s.chat_id is null;
  return found;
exception when unique_violation then
  return false;
end
$$;

create function public.crm_telegram_unlink()
returns void language sql security definer set search_path = '' as $$
  update public.crm_telegram_settings
  set chat_id = null, pair_hash = null, pair_expires_at = null, enabled_at = null
  where owner_id = (select auth.uid())
$$;

-- Las reglas usan exclusivamente señales operativas que ya existen en el CRM.
-- El estado se vuelve a evaluar antes de cada envío o intento.
create function public.crm_telegram_candidates()
returns table (
  owner_id uuid, chat_id bigint, event_key text, kind text, target_id uuid,
  reason text, label text, event_at timestamptz, sort_order integer
)
language sql stable security definer set search_path = '' as $$
  with subscribers as materialized (
    select * from public.crm_telegram_settings where chat_id is not null and enabled_at is not null
  ), prospecting as (
    select s.owner_id, s.chat_id, 'ig:' || m.id as event_key, 'instagram'::text as kind, c.id as target_id,
      case when 'agenda' = any(c.tags || coalesce(r.tags, '{}')) then 'agenda' else 'negocio' end as reason,
      coalesce('@' || nullif(c.participant_handle, ''), nullif(c.participant_name, ''), 'Contacto de Instagram') as label,
      m.occurred_at as event_at, 2 as sort_order
    from subscribers s
    join public.channel_accounts a on a.id = s.instagram_account_id
      and a.owner_id = s.owner_id and a.channel = 'INSTAGRAM' and a.status = 'ACTIVA'
    join public.conversations c on c.channel_account_id = a.id and c.owner_id = s.owner_id
      and c.channel = 'INSTAGRAM' and c.status = 'ACTIVA' and c.last_inbound_at = c.last_message_at
      and c.last_inbound_at between greatest(s.enabled_at, now() - interval '8 hours') and now()
    join lateral (
      select m.id, m.occurred_at, m.direction, m.origin, m.body
      from public.messages m
      where m.conversation_id = c.id and m.owner_id = c.owner_id and m.occurred_at = c.last_inbound_at
        and not m.deleted and m.delivery_status is distinct from 'failed'
      order by m.direction desc, m.id
      limit 1
    ) m on m.direction = 'IN' and m.origin = 'CLIENTE' and nullif(btrim(m.body), '') is not null
    left join public.chat_assistant_reviews r on r.conversation_id = c.id and r.source_at = m.occurred_at
    where r.decision is distinct from 'close' and r.decision is distinct from 'wait'
      and (c.tags && array['agenda', 'lead-calificado', 'lead_calificado']
       or (r.decision = 'reply' and r.tags && array['agenda', 'negocio']))
  ), calls as (
    select s.owner_id, s.chat_id, 'call:' || a.id || ':' || extract(epoch from a.starts_at),
      'call', a.id, coalesce(a.call_type, 'call'), a.title, a.starts_at, 1
    from subscribers s join public.appointments a on a.owner_id = s.owner_id
    where s.call_alerts and a.status in ('AGENDADA', 'CONFIRMADA')
      and a.starts_at > now() and a.starts_at <= now() + interval '30 minutes'
  ), tasks as (
    select s.owner_id, s.chat_id, 'task:' || t.id || ':' || t.due_date,
      'task', t.id, case when t.project_id is not null then 'project' when t.client_id is not null then 'client' else 'task' end,
      t.title, (t.due_date + time '23:59:59') at time zone 'America/Argentina/Buenos_Aires', 3
    from subscribers s
    join public.crm_tasks t on t.priority = 'high' and t.completed_at is null
      and t.due_date = (now() at time zone 'America/Argentina/Buenos_Aires')::date
    left join public.crm_clients c on c.id = t.client_id
    where s.task_alerts and public.crm_same_team(coalesce(c.owner_id, t.owner_id), s.owner_id)
      and (exists (
        select 1 from public.crm_task_assignees m where m.task_id = t.id and m.user_id = s.owner_id
      ) or (t.owner_id = s.owner_id and not exists (
        select 1 from public.crm_task_assignees m where m.task_id = t.id
      )))
  )
  select * from prospecting union all select * from calls union all select * from tasks
$$;

create function public.crm_telegram_acquire(p_run uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.crm_telegram_runner set run_id = p_run, lease_until = now() + interval '90 seconds'
  where singleton and lease_until <= now() and blocked_until <= now();
  if not found then return false; end if;
  delete from public.crm_telegram_deliveries where attempted_at < now() - interval '14 days';
  return true;
end
$$;

create function public.crm_telegram_claim(p_run uuid)
returns table (
  owner_id uuid, chat_id bigint, event_key text, kind text, target_id uuid,
  reason text, label text, event_at timestamptz, attempts integer
)
language sql security definer set search_path = '' as $$
  with candidate as materialized (
    select c.* from public.crm_telegram_candidates() c
    left join public.crm_telegram_deliveries d on (d.owner_id, d.event_key) = (c.owner_id, c.event_key)
    where exists (
      select 1 from public.crm_telegram_runner j where j.singleton
        and j.run_id = p_run and j.lease_until > now() and j.blocked_until <= now()
    ) and (d.owner_id is null or (d.delivered_at is null and d.attempts < 5 and d.next_attempt_at <= now()))
    and (c.kind <> 'instagram' or not exists (
      select 1 from public.crm_telegram_deliveries recent
      where recent.owner_id = c.owner_id and recent.target_id = c.target_id and recent.kind = 'instagram'
        and recent.event_key <> c.event_key and recent.attempted_at > now() - interval '2 hours'
    ))
    order by c.sort_order, c.event_at, c.event_key, c.owner_id
    limit 1
  ), reserved as (
    insert into public.crm_telegram_deliveries as d
      (owner_id, event_key, kind, target_id, attempts, run_id, attempted_at, next_attempt_at)
    select c.owner_id, c.event_key, c.kind, c.target_id, 1, p_run, now(), now() + interval '90 seconds'
    from candidate c
    on conflict on constraint crm_telegram_deliveries_pkey do update set
      attempts = d.attempts + 1, run_id = p_run, attempted_at = now(), next_attempt_at = now() + interval '90 seconds'
    where d.delivered_at is null and d.next_attempt_at <= now() and d.attempts < 5
    returning d.owner_id, d.event_key, d.attempts
  )
  select c.owner_id, c.chat_id, c.event_key, c.kind, c.target_id, c.reason, c.label, c.event_at, r.attempts
  from candidate c join reserved r using (owner_id, event_key)
$$;

create function public.crm_telegram_record(
  p_run uuid, p_owner uuid, p_event text, p_error text, p_retry_seconds integer, p_block_seconds integer
)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.crm_telegram_deliveries
  set delivered_at = case when p_error is null then now() end,
    last_error = p_error,
    next_attempt_at = case when p_retry_seconds is null then 'infinity'
      else now() + make_interval(secs => greatest(1, p_retry_seconds)) end
  where owner_id = p_owner and event_key = p_event and run_id = p_run and delivered_at is null;
  if not found then return false; end if;
  if p_block_seconds > 0 then
    update public.crm_telegram_runner set blocked_until =
      greatest(blocked_until, now() + make_interval(secs => p_block_seconds))
    where singleton and run_id = p_run;
  end if;
  return true;
end
$$;

create function public.crm_telegram_release(p_run uuid)
returns void language sql security definer set search_path = '' as $$
  update public.crm_telegram_runner set run_id = null, lease_until = now() where singleton and run_id = p_run
$$;

revoke execute on function public.crm_telegram_status(), public.crm_telegram_configure(uuid, boolean, boolean),
  public.crm_telegram_pause(), public.crm_telegram_pair_start(text), public.crm_telegram_unlink() from public, anon;
grant execute on function public.crm_telegram_status(), public.crm_telegram_configure(uuid, boolean, boolean),
  public.crm_telegram_pause(), public.crm_telegram_pair_start(text), public.crm_telegram_unlink() to authenticated;

revoke execute on function public.crm_telegram_pair_finish(text, bigint), public.crm_telegram_candidates(),
  public.crm_telegram_acquire(uuid), public.crm_telegram_claim(uuid),
  public.crm_telegram_record(uuid, uuid, text, text, integer, integer), public.crm_telegram_release(uuid)
  from public, anon, authenticated;
grant execute on function public.crm_telegram_pair_finish(text, bigint),
  public.crm_telegram_acquire(uuid), public.crm_telegram_claim(uuid),
  public.crm_telegram_record(uuid, uuid, text, text, integer, integer), public.crm_telegram_release(uuid)
  to service_role;

commit;
