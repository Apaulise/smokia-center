alter table public.brand_posts
  add column face_visible boolean,
  add column editorial_stage text check (editorial_stage in ('TOFU', 'MOFU', 'BOFU'));

comment on column public.brand_posts.face_visible is
  'Manually classified on video formats. NULL is unreviewed.';
comment on column public.brand_posts.editorial_stage is
  'Manually assigned content stage. NULL is unclassified.';

-- These reads use normal brand RLS. Apply the publishing interval before sorting
-- and paging so the feed's 500-most-recent limit cannot affect the report.
create function public.agency_instagram_content_snapshots(
  p_from timestamptz, p_to timestamptz, p_as_of date
) returns table (
  post_id uuid, kind public.brand_post_kind, caption text, published_at timestamptz,
  face_visible boolean, editorial_stage text, stage_source text, captured_on date,
  views integer, likes integer, comments integer
) language sql stable security invoker set search_path = '' as $$
  select p.id, p.kind, left(p.caption, 220), p.published_at,
    case when p.kind in ('REEL', 'VIDEO', 'SHORT') then p.face_visible end,
    coalesce(p.editorial_stage, automation.stage),
    case when p.editorial_stage is not null then 'manual'
      when automation.stage is not null then 'automation' end,
    latest.captured_on, latest.views, latest.likes, latest.comments
  from public.brand_posts p
  join public.brand_accounts a on a.id = p.account_id and a.owner_id = p.owner_id
    and a.platform = 'INSTAGRAM'
  left join lateral (
    select ca.stage
    from public.content_automations ca
    join public.channel_accounts ch on ch.id = ca.channel_account_id and ch.owner_id = p.owner_id
      and ch.channel = 'INSTAGRAM' and lower(ltrim(ch.handle, '@')) = lower(ltrim(a.username, '@'))
    where ca.owner_id = p.owner_id and ca.platform_post_id = p.external_id
  ) automation on true
  left join lateral (
    select m.captured_on, m.views, m.likes, m.comments
    from public.brand_post_metrics m
    where m.post_id = p.id and m.owner_id = p.owner_id and m.captured_on <= p_as_of
    order by m.captured_on desc
    limit 1
  ) latest on true
  where p.published_at >= p_from and p.published_at < p_to
$$;
revoke all on function public.agency_instagram_content_snapshots(timestamptz, timestamptz, date)
  from public, anon, authenticated;
grant execute on function public.agency_instagram_content_snapshots(timestamptz, timestamptz, date)
  to authenticated;

-- The reporting variant reuses the existing first-touch and CRM evidence
-- rules. Filter after lead deduplication and aggregate before limiting evidence.
create function public.instagram_content_funnel_report(
  p_from timestamptz, p_to timestamptz, p_post text default null,
  p_kind public.brand_post_kind default null, p_face text default null, p_stage text default null
)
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
      count(*) filter (where attended) as attended, count(*) filter (where won) as won,
      count(*) filter (where credited_lead_id is not null and (qualified or booked or attended or won)) as opportunities
    from outcomes
    where p_post is null or platform_post_id = p_post
    group by channel_account_id, platform_post_id
  ),
  classified as materialized (
    select g.*, a.owner_id as account_owner, a.handle as account_handle,
      post.id as catalog_post_id, post.caption as catalog_caption, post.permalink as catalog_permalink,
      post.kind, post.face_visible,
      left(automation.post_caption, 170) as automation_caption, automation.permalink as automation_permalink,
      case when g.platform_post_id is null then 'unattributed'
        else coalesce(post.editorial_stage, automation.stage, 'unknown') end as stage_group
    from grouped g
    join public.channel_accounts a on a.id = g.channel_account_id
    left join lateral (
      select matched.id, matched.caption, matched.permalink, matched.kind, matched.face_visible, matched.editorial_stage
      from (
        select p.id, left(p.caption, 170) as caption, p.permalink, p.kind,
          p.face_visible, p.editorial_stage, count(*) over () as matches
        from public.brand_posts p
        join public.brand_accounts b on b.id = p.account_id and b.platform = 'INSTAGRAM' and b.owner_id = a.owner_id
        where p.owner_id = a.owner_id and p.external_id = g.platform_post_id
          and lower(ltrim(b.username, '@')) = lower(ltrim(a.handle, '@'))
      ) matched
      where matched.matches = 1
    ) post on true
    left join public.content_automations automation on automation.owner_id = a.owner_id
      and automation.channel_account_id = a.id and automation.platform_post_id = g.platform_post_id
  ),
  filtered as materialized (
    select * from classified
    where (p_kind is null or kind = p_kind)
      and (p_stage is null or stage_group = p_stage)
      and (p_face is null or (
        kind in ('REEL', 'VIDEO', 'SHORT') and (
          (p_face = 'yes' and face_visible is true)
          or (p_face = 'no' and face_visible is false)
          or (p_face = 'unknown' and face_visible is null)
        )
      ))
  ),
  stage_totals as (
    select stage.stage_group, coalesce(sum(f.dms), 0) as dms,
      coalesce(sum(f.leads), 0) as leads, coalesce(sum(f.opportunities), 0) as opportunities,
      coalesce(sum(f.booked), 0) as booked, coalesce(sum(f.won), 0) as won
    from (values ('TOFU'), ('MOFU'), ('BOFU'), ('unknown'), ('unattributed')) stage(stage_group)
    left join filtered f on f.stage_group = stage.stage_group
    group by stage.stage_group
  ),
  displayed as (
    select g.*, row_number() over (order by g.platform_post_id is null, g.won desc, g.booked desc, g.replied desc, g.dms desc,
      g.channel_account_id, g.platform_post_id) as position
    from filtered g
  ),
  rows as (
    select g.position, g.channel_account_id as account_id, g.account_handle, g.platform_post_id,
      case when g.account_owner = (select uid from viewer) then g.catalog_post_id end as post_id,
      coalesce(g.catalog_caption, g.post_caption, case when g.account_owner = (select uid from viewer) then g.automation_caption end) as caption,
      coalesce(g.catalog_permalink, g.post_permalink, g.automation_permalink) as permalink,
      g.dms, g.replied, g.leads, g.qualified, g.booked, g.attended, g.won, evidence.items as evidence
    from displayed g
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
    'total_rows', count(*),
    'by_stage', (select jsonb_object_agg(stage_group, to_jsonb(stage_totals) - 'stage_group') from stage_totals)
  ) from filtered
$$;
revoke all on function public.instagram_content_funnel_report(timestamptz, timestamptz, text, public.brand_post_kind, text, text) from public, anon, authenticated;
grant execute on function public.instagram_content_funnel_report(timestamptz, timestamptz, text, public.brand_post_kind, text, text) to authenticated;

-- Compatibility for the existing funnel surfaces and callers.
create or replace function public.instagram_content_funnel(p_from timestamptz, p_to timestamptz, p_post text default null)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select public.instagram_content_funnel_report(p_from, p_to, p_post) - 'by_stage'
$$;
