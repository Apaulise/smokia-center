-- The raw provider join is service-only. No comment text, handle or DM body is stored.
create table public.instagram_content_touches (
  channel_account_id uuid not null references public.channel_accounts(id) on delete cascade,
  provider_id text not null,
  provider_automation_id text not null,
  kind text not null default 'comment' check (kind in ('comment', 'automation_dm', 'workflow')),
  platform_comment_id text,
  platform_post_id text not null,
  post_permalink text,
  post_caption text,
  participant_external_id text,
  conversation_id uuid references public.conversations(id) on delete cascade,
  platform_message_id text,
  provider_execution_id text,
  occurred_at timestamptz not null,
  check (
    (kind = 'comment' and platform_comment_id is not null and participant_external_id is not null
      and conversation_id is null and platform_message_id is null)
    or (kind in ('automation_dm', 'workflow') and platform_message_id is not null and conversation_id is not null)
  ),
  primary key (channel_account_id, provider_id)
);
alter table public.instagram_content_touches enable row level security;
revoke all on public.instagram_content_touches from public, anon, authenticated;
grant select, insert on public.instagram_content_touches to service_role;
create index instagram_content_touches_participant
  on public.instagram_content_touches (channel_account_id, participant_external_id, occurred_at)
  where participant_external_id is not null;
create index instagram_content_touches_conversation
  on public.instagram_content_touches (conversation_id, occurred_at) where conversation_id is not null;

create index if not exists instagram_attribution_message
  on public.messages (conversation_id, occurred_at, id)
  where not deleted and delivery_status is distinct from 'failed'
    and (direction = 'IN' or (direction = 'OUT' and origin = 'AUTOMATIZACION'));
create index if not exists instagram_attribution_lead_activity
  on public.lead_activities (owner_id, lead_id, occurred_at)
  where type = 'CAMBIO_ESTADO';
create index if not exists instagram_attribution_appointment
  on public.appointments (owner_id, lead_id, created_at)
  where lead_id is not null;

-- The provider can publish the workflow event before the inbox thread exists.
alter table public.automation_runs add column platform_conversation_id text;
create index automation_runs_platform_conversation
  on public.automation_runs (owner_id, platform_conversation_id)
  where platform_conversation_id is not null;

create function public.record_content_workflow_run(
  p_automation uuid, p_owner uuid, p_execution text, p_status text,
  p_at timestamptz, p_conversation_id text
) returns boolean language plpgsql set search_path = '' as $$
declare
  v_account uuid;
  v_conversation uuid;
begin
  select a.channel_account_id into v_account
  from public.content_automations a
  join public.channel_accounts ca on ca.id = a.channel_account_id and ca.owner_id = a.owner_id
  where a.id = p_automation and a.owner_id = p_owner and ca.channel = 'INSTAGRAM';
  if not found or p_status not in ('running', 'completed', 'failed') then return false; end if;

  select id into v_conversation from public.conversations
  where owner_id = p_owner and channel_account_id = v_account and zernio_conversation_id = p_conversation_id;

  insert into public.automation_runs as r (
    owner_id, automation_id, zernio_execution_id, status, started_at, finished_at, conversation_id, platform_conversation_id
  ) values (
    p_owner, p_automation, p_execution, p_status,
    case when p_status = 'running' then p_at end, case when p_status <> 'running' then p_at end,
    v_conversation, p_conversation_id
  )
  on conflict (owner_id, zernio_execution_id) do update set
    started_at = least(r.started_at, excluded.started_at),
    finished_at = greatest(r.finished_at, excluded.finished_at),
    status = case when excluded.finished_at > r.finished_at
      or (r.finished_at is null and excluded.finished_at is not null) then excluded.status else r.status end,
    conversation_id = coalesce(r.conversation_id, excluded.conversation_id),
    platform_conversation_id = coalesce(r.platform_conversation_id, excluded.platform_conversation_id)
  where r.automation_id = excluded.automation_id
    and (r.platform_conversation_id is null or excluded.platform_conversation_id is null
      or r.platform_conversation_id = excluded.platform_conversation_id);
  if not found then return false; end if;

  update public.conversations set source_automation_id = p_automation
  where id = v_conversation and owner_id = p_owner and channel_account_id = v_account
    and source_automation_id is null;
  return true;
end
$$;
revoke all on function public.record_content_workflow_run(uuid, uuid, text, text, timestamptz, text) from public, anon, authenticated;
grant execute on function public.record_content_workflow_run(uuid, uuid, text, text, timestamptz, text) to service_role;

create function public.record_instagram_content_message(
  p_account uuid, p_owner uuid, p_conversation text, p_message text,
  p_kind text, p_provider_id text, p_execution text
) returns void language sql set search_path = '' as $$
  with matched as (
    select a.channel_account_id, a.owner_id, a.platform_post_id, count(*) over () as matches
    from public.content_automations a
    where a.channel_account_id = p_account and a.owner_id = p_owner
      and (p_kind = 'automation_dm' and a.zernio_comment_automation_id = p_provider_id
        or p_kind = 'workflow' and a.zernio_workflow_id = p_provider_id)
  )
  insert into public.instagram_content_touches (
    channel_account_id, provider_id, provider_automation_id, platform_post_id,
    kind, conversation_id, platform_message_id, provider_execution_id, occurred_at
  )
  select a.channel_account_id, 'message:' || m.platform_message_id, p_provider_id, a.platform_post_id,
    p_kind, c.id, m.platform_message_id, case when p_kind = 'workflow' then p_execution end, m.occurred_at
  from matched a
  join public.conversations c on c.channel_account_id = a.channel_account_id and c.owner_id = a.owner_id
    and c.channel = 'INSTAGRAM' and c.zernio_conversation_id = p_conversation
  join public.messages m on m.conversation_id = c.id and m.owner_id = a.owner_id and m.platform_message_id = p_message
    and m.direction = 'OUT' and m.origin = 'AUTOMATIZACION'
  where a.matches = 1
  on conflict (channel_account_id, provider_id) do nothing
$$;
revoke all on function public.record_instagram_content_message(uuid, uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.record_instagram_content_message(uuid, uuid, text, text, text, text, text) to service_role;

-- Shared inbox readers can see totals for the visible account. Private lead IDs
-- and stage-by-stage evidence remain visible only to the lead's owner.
create function public.instagram_content_funnel(p_from timestamptz, p_to timestamptz, p_post text default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  with viewer as (
    select u.uid, (
      select tm.team_id from public.team_members tm where tm.owner_id = u.uid
    ) as team_id
    from (select auth.uid() as uid) u
    where u.uid is not null and p_from < p_to and p_to - p_from <= interval '95 days'
  ),
  scope as materialized (
    select c.id, c.owner_id, c.channel_account_id, c.participant_external_id,
      c.lead_id, c.status as conversation_status, v.uid
    from viewer v
    join public.channel_accounts a on a.channel = 'INSTAGRAM'
      and (a.owner_id = v.uid or a.team_id = v.team_id)
    join public.conversations c on c.channel_account_id = a.id and c.owner_id = a.owner_id
      and c.channel = 'INSTAGRAM' and (c.owner_id = v.uid or c.team_id = v.team_id)
  ),
  first_touches as materialized (
    select c.*, coalesce(origin.occurred_at, first_dm.occurred_at) as acquired_at,
      origin.platform_post_id, origin.kind, origin.post_permalink, origin.post_caption
    from scope c
    left join lateral (
      select t.platform_post_id, t.occurred_at, t.kind, t.post_permalink, t.post_caption from (
        select t.platform_post_id, t.occurred_at, t.kind, t.post_permalink, t.post_caption
        from public.instagram_content_touches t
        where t.channel_account_id = c.channel_account_id
          and t.participant_external_id = c.participant_external_id
        union all
        select t.platform_post_id, t.occurred_at, t.kind, t.post_permalink, t.post_caption
        from public.instagram_content_touches t
        join public.messages m on m.conversation_id = t.conversation_id and m.platform_message_id = t.platform_message_id
          and m.owner_id = c.owner_id and not m.deleted and m.delivery_status is distinct from 'failed'
        where t.conversation_id = c.id and t.channel_account_id = c.channel_account_id
      ) t
      where t.occurred_at < p_to
      order by t.occurred_at, t.kind, t.platform_post_id
      limit 1
    ) origin on true
    left join lateral (
      select m.occurred_at
      from public.messages m
      where m.conversation_id = c.id and m.owner_id = c.owner_id and not m.deleted
        and m.delivery_status is distinct from 'failed'
        and (m.direction = 'IN' or (m.direction = 'OUT' and m.origin = 'AUTOMATIZACION'))
      order by m.occurred_at, m.id limit 1
    ) first_dm on origin.occurred_at is null
  ),
  cohort as materialized (
    select t.*, exists (
      select 1 from public.messages m
      where m.conversation_id = t.id and m.owner_id = t.owner_id and m.direction = 'IN' and not m.deleted
        and m.occurred_at >= t.acquired_at and m.occurred_at < p_to
    ) as replied
    from first_touches t where t.acquired_at >= p_from and t.acquired_at < p_to
  ),
  first_lead_touch as materialized (
    select distinct on (t.lead_id) t.id, t.lead_id, l.status, l.created_at, l.updated_at
    from first_touches t
    join public.leads l on l.id = t.lead_id and l.owner_id = t.owner_id and l.created_at < p_to
    where t.acquired_at is not null
    order by t.lead_id, t.acquired_at, t.id
  ),
  outcomes as materialized (
    select c.*, l.lead_id as credited_lead_id,
      coalesce(a.qualified, false)
        or (l.created_at >= c.acquired_at and l.updated_at < p_to and l.status = 'CALIFICADO') is true as qualified,
      coalesce(a.booked, false) or coalesce(m.booked, false) as booked,
      coalesce(a.attended, false) or coalesce(m.attended, false) as attended,
      coalesce(a.won, false) or w.client_id is not null as won,
      m.appointment_at, w.client_id
    from cohort c
    left join first_lead_touch l on l.id = c.id
    left join lateral (
      select
        bool_or(a.to_status = 'CALIFICADO') as qualified,
        bool_or(a.to_status in ('REUNION_AGENDADA', 'REUNION_REALIZADA')) as booked,
        bool_or(a.to_status = 'REUNION_REALIZADA') as attended,
        bool_or(a.to_status = 'CERRADO_GANADO') as won
      from public.lead_activities a where a.lead_id = l.lead_id and a.owner_id = c.owner_id
        and a.type = 'CAMBIO_ESTADO' and a.occurred_at >= c.acquired_at and a.occurred_at < p_to
    ) a on l.lead_id is not null
    left join lateral (
      select bool_or(m.status <> 'CANCELADA' and m.created_at >= c.acquired_at and m.created_at < p_to) as booked,
        bool_or(m.status = 'REALIZADA' and m.starts_at >= c.acquired_at and m.starts_at < p_to) as attended,
        (array_agg(m.starts_at order by m.starts_at desc, m.id) filter (where m.status <> 'CANCELADA'))[1] as appointment_at
      from public.appointments m
      where m.lead_id = l.lead_id and m.owner_id = c.owner_id
        and (m.created_at >= c.acquired_at and m.created_at < p_to
          or m.status = 'REALIZADA' and m.starts_at >= c.acquired_at and m.starts_at < p_to)
    ) m on l.lead_id is not null
    left join lateral (
      select client.id as client_id from public.crm_clients client
      where client.source_lead_id = l.lead_id and client.owner_id = c.owner_id
        and client.created_at >= c.acquired_at and client.created_at < p_to
    ) w on l.lead_id is not null
  ),
  grouped as (
    select channel_account_id, platform_post_id, max(post_permalink) as post_permalink,
      max(post_caption) as post_caption, count(*) as dms,
      count(*) filter (where replied) as replied, count(credited_lead_id) as leads,
      count(*) filter (where qualified) as qualified, count(*) filter (where booked) as booked,
      count(*) filter (where attended) as attended, count(*) filter (where won) as won
    from outcomes
    where p_post is null or platform_post_id = p_post
    group by channel_account_id, platform_post_id
  ),
  displayed as (
    select g.*, row_number() over (order by g.platform_post_id is null, g.won desc, g.booked desc, g.replied desc, g.dms desc,
      g.channel_account_id, g.platform_post_id) as position
    from grouped g
  ),
  rows as (
    select g.position, g.channel_account_id as account_id, a.handle as account_handle, g.platform_post_id,
      case when a.owner_id = (select uid from viewer) then post.id end as post_id,
      coalesce(post.caption, g.post_caption, case when a.owner_id = (select uid from viewer) then automation.post_caption end) as caption,
      coalesce(post.permalink, g.post_permalink, automation.permalink) as permalink,
      g.dms, g.replied, g.leads, g.qualified, g.booked, g.attended, g.won, evidence.items as evidence
    from displayed g
    join public.channel_accounts a on a.id = g.channel_account_id
    left join lateral (
      select p.id, left(p.caption, 170) as caption, p.permalink
      from public.brand_posts p
      join public.brand_accounts b on b.id = p.account_id and b.platform = 'INSTAGRAM' and b.owner_id = a.owner_id
      where p.owner_id = a.owner_id and p.external_id = g.platform_post_id
        and lower(ltrim(b.username, '@')) = lower(ltrim(a.handle, '@'))
      order by p.id limit 1
    ) post on true
    left join lateral (
      select left(ca.post_caption, 170) as post_caption, ca.permalink
      from public.content_automations ca
      where ca.owner_id = a.owner_id and ca.channel_account_id = a.id and ca.platform_post_id = g.platform_post_id
      limit 1
    ) automation on true
    left join lateral (
      select coalesce(jsonb_agg(sample.item order by sample.position), '[]'::jsonb) as items
      from (
        select jsonb_build_object(
          'conversation_id', e.id, 'kind', coalesce(e.kind, 'unknown'), 'acquired_at', e.acquired_at,
          'archived', e.conversation_status = 'ARCHIVADA',
          'lead_id', case when e.owner_id = e.uid then e.credited_lead_id end,
          'appointment_at', case when e.owner_id = e.uid then e.appointment_at end,
          'client_id', case when e.owner_id = e.uid then e.client_id end
        ) as item, row_number() over (order by
          case when e.owner_id = e.uid and e.won then 0 when e.owner_id = e.uid and e.booked then 1 else 2 end,
          e.acquired_at desc, e.id) as position
        from outcomes e
        where e.channel_account_id = g.channel_account_id and e.platform_post_id is not distinct from g.platform_post_id
        order by position
        limit 5
      ) sample
    ) evidence on true
    where g.position <= 40 or g.platform_post_id is null
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(to_jsonb(rows) - 'position' order by position) from rows), '[]'::jsonb),
    'totals', jsonb_build_object(
      'dms', coalesce(sum(dms), 0), 'replied', coalesce(sum(replied), 0), 'leads', coalesce(sum(leads), 0),
      'qualified', coalesce(sum(qualified), 0), 'booked', coalesce(sum(booked), 0),
      'attended', coalesce(sum(attended), 0), 'won', coalesce(sum(won), 0),
      'unknown', coalesce(sum(dms) filter (where platform_post_id is null), 0)
    ),
    'total_rows', count(*)
  ) from grouped
$$;
revoke all on function public.instagram_content_funnel(timestamptz, timestamptz, text) from public, anon, authenticated;
grant execute on function public.instagram_content_funnel(timestamptz, timestamptz, text) to authenticated;
