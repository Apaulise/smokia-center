begin;

create table public.chat_attention_cases (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  source_message_id uuid not null references public.messages(id) on delete cascade,
  source_at timestamptz not null,
  kind text not null check (kind in ('meeting', 'review', 'unconfirmed')),
  reason text not null check (char_length(reason) between 1 and 400),
  draft text check (char_length(draft) <= 520),
  tags text[] not null,
  claimed_by uuid references auth.users(id) on delete set null,
  claimed_at timestamptz,
  resolved_by uuid references auth.users(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (conversation_id, source_message_id)
);

create unique index chat_attention_one_open_per_conversation
  on public.chat_attention_cases (conversation_id) where resolved_at is null;
create index chat_attention_cases_source_idx on public.chat_attention_cases (source_message_id);
create index chat_attention_cases_queue_idx on public.chat_attention_cases (created_at, id) where resolved_at is null;
create index chat_attention_cases_history_idx on public.chat_attention_cases (resolved_at desc, id) where resolved_at is not null;

alter table public.chat_attention_cases enable row level security;
revoke all on public.chat_attention_cases from public, anon, authenticated;
grant select on public.chat_attention_cases to authenticated;
grant select, insert, update on public.chat_attention_cases to service_role;
create policy chat_attention_visible on public.chat_attention_cases for select to authenticated
  using (exists (select 1 from public.conversations c where c.id = chat_attention_cases.conversation_id));

create function public.chat_attention_record(
  p_account uuid, p_conversation uuid, p_message uuid, p_kind text, p_reason text, p_draft text, p_tags text[]
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  source_time timestamptz;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_conversation::text, 720));
  select m.occurred_at into source_time
  from public.conversations c join public.messages m on m.conversation_id = c.id
  where c.id = p_conversation and c.channel_account_id = p_account and c.channel = 'INSTAGRAM' and c.status = 'ACTIVA'
    and m.id = p_message and m.direction = 'IN' and not m.deleted and m.occurred_at = c.last_inbound_at;
  if not found or exists (
    select 1 from public.messages m where m.conversation_id = p_conversation and m.direction = 'OUT'
      and m.origin = 'CRM' and m.sent_by is not null and not m.deleted and m.delivery_status is distinct from 'failed'
      and m.occurred_at >= source_time
  ) or exists (
    select 1 from public.chat_attention_cases ac where ac.conversation_id = p_conversation and ac.source_message_id = p_message
  ) then return; end if;

  insert into public.chat_attention_cases (conversation_id, source_message_id, source_at, kind, reason, draft, tags)
  values (p_conversation, p_message, source_time, p_kind, p_reason, p_draft, p_tags)
  on conflict (conversation_id) where resolved_at is null do update set
    source_message_id = excluded.source_message_id, source_at = excluded.source_at, kind = excluded.kind,
    reason = excluded.reason, draft = excluded.draft, tags = excluded.tags
  where chat_attention_cases.source_at <= excluded.source_at;
end;
$$;
revoke execute on function public.chat_attention_record(uuid, uuid, uuid, text, text, text, text[]) from public, anon, authenticated;
grant execute on function public.chat_attention_record(uuid, uuid, uuid, text, text, text, text[]) to service_role;

create function public.chat_attention_update(p_case uuid, p_change text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null or p_change not in ('take', 'release', 'resolve') then return false; end if;
  update public.chat_attention_cases ac
  set claimed_by = case when p_change = 'release' then null else actor end,
      claimed_at = case when p_change = 'release' then null else coalesce(ac.claimed_at, now()) end,
      resolved_by = case when p_change = 'resolve' then actor end,
      resolved_at = case when p_change = 'resolve' then now() end
  from public.conversations c
  where ac.id = p_case and c.id = ac.conversation_id and c.status = 'ACTIVA' and ac.resolved_at is null
    and (c.owner_id = actor or c.team_id = (select t.team_id from public.team_members t where t.owner_id = actor))
    and (ac.claimed_by = actor or (p_change = 'take' and ac.claimed_by is null));
  return found;
end;
$$;
revoke execute on function public.chat_attention_update(uuid, text) from public, anon;
grant execute on function public.chat_attention_update(uuid, text) to authenticated;

create function public.chat_attention_resolve_from_reply() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.direction = 'OUT' and new.origin = 'CRM' and new.sent_by is not null
    and not new.deleted and new.delivery_status is distinct from 'failed'
  then
    perform pg_advisory_xact_lock(hashtextextended(new.conversation_id::text, 720));
    update public.chat_attention_cases ac set resolved_by = new.sent_by, resolved_at = new.occurred_at
    where ac.conversation_id = new.conversation_id and ac.resolved_at is null and new.occurred_at >= ac.source_at;
  end if;
  return new;
end;
$$;
revoke execute on function public.chat_attention_resolve_from_reply() from public, anon, authenticated;
create trigger chat_attention_resolve_from_reply after insert or update of origin, sent_by, delivery_status on public.messages
for each row execute function public.chat_attention_resolve_from_reply();

commit;
