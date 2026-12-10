alter table public.channel_accounts
  add column chat_assistant_enabled boolean not null default false;

create table public.chat_assistant_reviews (
  conversation_id uuid primary key references public.conversations(id) on delete cascade,
  source_at timestamptz not null,
  claim_id uuid not null,
  claimed_at timestamptz not null,
  decision text check (decision in ('reply', 'follow_up', 'wait', 'close')),
  reason text check (char_length(reason) <= 240),
  draft text check (char_length(draft) <= 520),
  tags text[] not null default '{}' check (tags <@ array['agenda','negocio','curioso','seguimiento']::text[]),
  follow_up_at timestamptz
);

create table public.chat_assistant_budget (
  account_id uuid primary key references public.channel_accounts(id) on delete cascade,
  day date not null,
  attempts integer not null check (attempts between 1 and 24)
);

alter table public.chat_assistant_reviews enable row level security;
alter table public.chat_assistant_budget enable row level security;
revoke all on public.chat_assistant_reviews, public.chat_assistant_budget from public, anon, authenticated;
grant select on public.chat_assistant_reviews to authenticated;
grant select, insert, update, delete on public.chat_assistant_reviews, public.chat_assistant_budget to service_role;
create policy chat_assistant_visible_review on public.chat_assistant_reviews for select to authenticated
  using (exists (select 1 from public.conversations c where c.id = conversation_id));

-- El presupuesto y la reserva se actualizan juntos. Un webhook repetido o dos
-- operadores abriendo el mismo hilo no disparan el mismo análisis dos veces.
create function public.chat_assistant_claim(p_conversation uuid, p_source_at timestamptz)
returns uuid language plpgsql set search_path = '' as $$
declare
  v_account uuid;
  v_claim uuid := gen_random_uuid();
  v_now timestamptz := clock_timestamp();
  v_day date := (v_now at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  select c.channel_account_id into v_account
  from public.conversations c join public.channel_accounts a on a.id = c.channel_account_id
  where c.id = p_conversation and c.last_message_at = p_source_at
    and c.channel = 'INSTAGRAM' and c.status = 'ACTIVA' and c.last_inbound_at is not null
    and a.chat_assistant_enabled and a.status = 'ACTIVA'
  for update of a;
  if not found then return null; end if;

  if exists (
    select 1 from public.chat_assistant_reviews r where r.conversation_id = p_conversation
      and ((r.source_at = p_source_at and r.decision is not null)
        or (r.decision is null and r.claimed_at > v_now - interval '90 seconds'))
  ) then return null; end if;

  insert into public.chat_assistant_budget as b (account_id, day, attempts)
  values (v_account, v_day, 1)
  on conflict (account_id) do update
    set day = excluded.day, attempts = case when b.day = excluded.day then b.attempts + 1 else 1 end
    where b.day <> excluded.day or b.attempts < 24;
  if not found then return null; end if;

  insert into public.chat_assistant_reviews (conversation_id, source_at, claim_id, claimed_at)
  values (p_conversation, p_source_at, v_claim, v_now)
  on conflict (conversation_id) do update
    set source_at = excluded.source_at, claim_id = excluded.claim_id, claimed_at = excluded.claimed_at,
        decision = null, reason = null, draft = null, tags = '{}', follow_up_at = null;
  return v_claim;
end
$$;
revoke all on function public.chat_assistant_claim(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.chat_assistant_claim(uuid, timestamptz) to service_role;

create index if not exists messages_crm_attention_period_idx on public.messages (occurred_at, conversation_id)
  where direction = 'OUT' and origin = 'CRM' and sent_by is not null and deleted = false
    and delivery_status in ('sent', 'delivered', 'read', 'played');

-- SECURITY INVOKER. Ambas tablas del inbox conservan su RLS de dueño/equipo.
-- El conteo de cada etiqueta es por hilo distinto y usa las etiquetas vigentes.
create function public.chat_attention_metrics(p_from timestamptz, p_to timestamptz)
returns table (
  user_id uuid, messages bigint, conversations bigint, negocio bigint,
  agenda bigint, curioso bigint, seguimiento bigint
)
language sql stable set search_path = '' as $$
  with responses as (
    select m.sent_by, m.conversation_id, count(*) as total
    from public.messages m
    where m.occurred_at >= p_from and m.occurred_at < p_to
      and m.direction = 'OUT' and m.origin = 'CRM' and m.sent_by is not null and not m.deleted
      and m.delivery_status in ('sent', 'delivered', 'read', 'played')
    group by m.sent_by, m.conversation_id
  )
  select x.sent_by, sum(x.total)::bigint, count(*),
    count(*) filter (where 'negocio' = any(tags.items)),
    count(*) filter (where 'agenda' = any(tags.items)),
    count(*) filter (where 'curioso' = any(tags.items) or 'curiosos' = any(tags.items)),
    count(*) filter (where 'seguimiento' = any(tags.items))
  from responses x
  join public.conversations c on c.id = x.conversation_id and c.channel = 'INSTAGRAM'
  join public.channel_accounts a on a.id = c.channel_account_id
  left join public.chat_assistant_reviews r on r.conversation_id = c.id
    and a.chat_assistant_enabled and r.source_at = c.last_message_at and r.decision is not null
  cross join lateral (
    select array(select lower(btrim(tag)) from unnest(c.tags || coalesce(r.tags, '{}')) tag) as items
  ) tags
  group by x.sent_by
  order by count(*) desc, x.sent_by
$$;
revoke all on function public.chat_attention_metrics(timestamptz, timestamptz) from public, anon;
grant execute on function public.chat_attention_metrics(timestamptz, timestamptz) to authenticated;
