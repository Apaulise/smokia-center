-- Run after migrations in an isolated database.
begin;

insert into auth.users(id, email) values
  ('5331a701-0000-0000-0000-000000000001', 'owner@example.invalid'),
  ('5331a701-0000-0000-0000-000000000002', 'team@example.invalid'),
  ('5331a701-0000-0000-0000-000000000003', 'outside@example.invalid');
insert into public.teams(id, owner_id)
  values ('5331a701-0000-0000-0000-000000000011', '5331a701-0000-0000-0000-000000000001');
insert into public.team_members(owner_id, team_id) values
  ('5331a701-0000-0000-0000-000000000001', '5331a701-0000-0000-0000-000000000011'),
  ('5331a701-0000-0000-0000-000000000002', '5331a701-0000-0000-0000-000000000011');
insert into public.channel_accounts(id, owner_id, team_id, channel, zernio_account_id) values
  ('5331a701-0000-0000-0000-000000000021', '5331a701-0000-0000-0000-000000000001', '5331a701-0000-0000-0000-000000000011', 'INSTAGRAM', 'fixture-ig'),
  ('5331a701-0000-0000-0000-000000000022', '5331a701-0000-0000-0000-000000000003', null, 'INSTAGRAM', 'fixture-private');
insert into public.leads(id, owner_id, name, dedupe_key, status, created_at, updated_at)
  values ('5331a701-0000-0000-0000-000000000031', '5331a701-0000-0000-0000-000000000001',
    'Fixture Lead', 'content-attribution-fixture', 'CERRADO_GANADO', '2026-12-02 11:00Z', '2026-12-07 11:00Z');
insert into public.content_automations(id, owner_id, channel_account_id, stage, platform_post_id, keywords, resource_url, resource_title, zernio_workflow_id)
  values ('5331a701-0000-0000-0000-000000000041', '5331a701-0000-0000-0000-000000000001', '5331a701-0000-0000-0000-000000000021',
    'TOFU', 'post-workflow', array['fixture'], 'https://example.invalid', 'Fixture', 'known-workflow');

-- The finished event arrives first, before its DM thread exists.
select public.record_content_workflow_run(
  '5331a701-0000-0000-0000-000000000041', '5331a701-0000-0000-0000-000000000001', 'run-out-of-order',
  'completed', '2026-12-04 12:00Z', 'fixture-workflow-thread'
);
select public.record_content_workflow_run(
  '5331a701-0000-0000-0000-000000000041', '5331a701-0000-0000-0000-000000000001', 'run-out-of-order',
  'running', '2026-12-04 11:00Z', 'fixture-workflow-thread'
);
insert into public.conversations(id, owner_id, team_id, channel, channel_account_id, zernio_conversation_id, participant_external_id, lead_id, last_message_at) values
  ('5331a701-0000-0000-0000-000000000051', '5331a701-0000-0000-0000-000000000001', '5331a701-0000-0000-0000-000000000011',
    'INSTAGRAM', '5331a701-0000-0000-0000-000000000021', 'fixture-confirmed-thread', 'fixture-participant',
    '5331a701-0000-0000-0000-000000000031', '2026-12-02 12:00Z'),
  ('5331a701-0000-0000-0000-000000000052', '5331a701-0000-0000-0000-000000000001', '5331a701-0000-0000-0000-000000000011',
    'INSTAGRAM', '5331a701-0000-0000-0000-000000000021', 'fixture-unknown-thread', 'fixture-unknown',
    '5331a701-0000-0000-0000-000000000031', '2026-12-03 12:00Z'),
  ('5331a701-0000-0000-0000-000000000053', '5331a701-0000-0000-0000-000000000001', '5331a701-0000-0000-0000-000000000011',
    'INSTAGRAM', '5331a701-0000-0000-0000-000000000021', 'fixture-workflow-thread', 'fixture-workflow',
    null, '2026-12-04 11:30Z'),
  ('5331a701-0000-0000-0000-000000000054', '5331a701-0000-0000-0000-000000000003', null,
    'INSTAGRAM', '5331a701-0000-0000-0000-000000000022', 'fixture-private-thread', 'fixture-participant',
    null, '2026-12-05 11:30Z');
insert into public.messages(owner_id, conversation_id, platform_message_id, direction, origin, occurred_at) values
  ('5331a701-0000-0000-0000-000000000001', '5331a701-0000-0000-0000-000000000051', 'fixture-reply', 'IN', 'CLIENTE', '2026-12-02 12:00Z'),
  ('5331a701-0000-0000-0000-000000000001', '5331a701-0000-0000-0000-000000000052', 'fixture-generic-auto', 'OUT', 'AUTOMATIZACION', '2026-12-03 12:00Z'),
  ('5331a701-0000-0000-0000-000000000001', '5331a701-0000-0000-0000-000000000053', 'fixture-workflow-dm', 'OUT', 'AUTOMATIZACION', '2026-12-04 11:30Z'),
  ('5331a701-0000-0000-0000-000000000003', '5331a701-0000-0000-0000-000000000054', 'fixture-private-auto', 'OUT', 'AUTOMATIZACION', '2026-12-05 11:30Z');
insert into public.instagram_content_touches(channel_account_id, provider_id, provider_automation_id, platform_comment_id, platform_post_id, participant_external_id, occurred_at) values
  ('5331a701-0000-0000-0000-000000000021', 'log-1', 'auto-1', 'comment-1', 'post-comment', 'fixture-participant', '2026-12-02 10:00Z'),
  ('5331a701-0000-0000-0000-000000000021', 'log-2', 'auto-2', 'comment-2', 'post-later', 'fixture-participant', '2026-12-04 10:00Z');
select public.record_instagram_content_message(
  '5331a701-0000-0000-0000-000000000021', '5331a701-0000-0000-0000-000000000001', 'fixture-unknown-thread',
  'fixture-generic-auto', 'workflow', 'unknown-workflow', null
);
select public.record_instagram_content_message(
  '5331a701-0000-0000-0000-000000000021', '5331a701-0000-0000-0000-000000000001', 'fixture-workflow-thread',
  'fixture-workflow-dm', 'workflow', 'known-workflow', 'run-out-of-order'
);
select public.record_instagram_content_message(
  '5331a701-0000-0000-0000-000000000021', '5331a701-0000-0000-0000-000000000001', 'fixture-workflow-thread',
  'fixture-workflow-dm', 'workflow', 'known-workflow', 'run-out-of-order'
);
do $$
begin
  if (select count(*) from public.instagram_content_touches where kind = 'workflow') <> 1
    or not exists (select 1 from public.automation_runs where zernio_execution_id = 'run-out-of-order'
      and status = 'completed' and started_at = '2026-12-04 11:00Z'
      and platform_conversation_id = 'fixture-workflow-thread') then
    raise exception 'Attribution retry was not idempotent or the older workflow start replaced completion';
  end if;
end $$;
insert into public.lead_activities(owner_id, lead_id, type, to_status, occurred_at)
  values ('5331a701-0000-0000-0000-000000000001', '5331a701-0000-0000-0000-000000000031', 'CAMBIO_ESTADO', 'CALIFICADO', '2026-12-02 13:00Z');
insert into public.appointments(owner_id, lead_id, title, created_at, starts_at, ends_at, status)
  values ('5331a701-0000-0000-0000-000000000001', '5331a701-0000-0000-0000-000000000031',
    'Fixture Meeting', '2026-12-03 13:00Z', '2026-12-04 14:00Z', '2026-12-04 15:00Z', 'REALIZADA');
insert into public.crm_clients(owner_id, source_lead_id, name, created_at)
  values ('5331a701-0000-0000-0000-000000000001', '5331a701-0000-0000-0000-000000000031', 'Fixture Client', '2026-12-07 12:00Z');

update public.channel_accounts set handle = '@fixture_brand'
  where id = '5331a701-0000-0000-0000-000000000021';
insert into public.brand_accounts(id, owner_id, platform, external_id, username) values
  ('5331a701-0000-0000-0000-000000000061', '5331a701-0000-0000-0000-000000000001', 'INSTAGRAM', 'fixture-ig-brand', 'FIXTURE_BRAND'),
  ('5331a701-0000-0000-0000-000000000062', '5331a701-0000-0000-0000-000000000001', 'YOUTUBE', 'fixture-youtube', 'fixture_brand'),
  ('5331a701-0000-0000-0000-000000000063', '5331a701-0000-0000-0000-000000000003', 'INSTAGRAM', 'fixture-ig-private', 'fixture_brand');
insert into public.brand_posts(id, owner_id, account_id, external_id, kind, published_at, face_visible, editorial_stage) values
  ('5331a701-0000-0000-0000-000000000071', '5331a701-0000-0000-0000-000000000001', '5331a701-0000-0000-0000-000000000061', 'post-comment', 'REEL', '2026-12-01 03:00Z', true, 'BOFU'),
  ('5331a701-0000-0000-0000-000000000072', '5331a701-0000-0000-0000-000000000001', '5331a701-0000-0000-0000-000000000061', 'post-workflow', 'REEL', '2026-12-02 03:00Z', null, null),
  ('5331a701-0000-0000-0000-000000000073', '5331a701-0000-0000-0000-000000000001', '5331a701-0000-0000-0000-000000000062', 'post-comment', 'SHORT', '2026-12-03 03:00Z', true, 'MOFU'),
  ('5331a701-0000-0000-0000-000000000074', '5331a701-0000-0000-0000-000000000003', '5331a701-0000-0000-0000-000000000063', 'post-comment', 'REEL', '2026-12-03 03:00Z', true, 'MOFU'),
  ('5331a701-0000-0000-0000-000000000075', '5331a701-0000-0000-0000-000000000001', '5331a701-0000-0000-0000-000000000061', 'old-post', 'POST', '2026-12-01 02:59Z', null, 'TOFU'),
  ('5331a701-0000-0000-0000-000000000076', '5331a701-0000-0000-0000-000000000001', '5331a701-0000-0000-0000-000000000061', 'future-post', 'POST', '2026-12-08 12:00Z', null, 'TOFU');
insert into public.brand_post_metrics(owner_id, post_id, captured_on, views, likes, comments) values
  ('5331a701-0000-0000-0000-000000000001', '5331a701-0000-0000-0000-000000000071', '2026-12-05', 12, 2, 1),
  ('5331a701-0000-0000-0000-000000000001', '5331a701-0000-0000-0000-000000000071', '2026-12-07', 15, 0, null),
  ('5331a701-0000-0000-0000-000000000001', '5331a701-0000-0000-0000-000000000071', '2026-12-09', 120, 5, 4);

-- A second cohort accounts for every qualifying row after the detail table's 40-row cap.
with new_posts as (
  insert into public.brand_posts(owner_id, account_id, external_id, kind, published_at, editorial_stage)
  select '5331a701-0000-0000-0000-000000000001', '5331a701-0000-0000-0000-000000000061', 'stage-fixture-' || g,
    'REEL', '2026-12-09 12:00Z', 'MOFU' from generate_series(1, 45) g returning external_id
), new_leads as (
  insert into public.leads(owner_id, name, dedupe_key, status, created_at, updated_at)
  select '5331a701-0000-0000-0000-000000000001', 'Stage fixture', external_id, 'CALIFICADO',
    '2026-12-10 12:30Z', '2026-12-10 12:30Z' from new_posts returning id, dedupe_key
), new_conversations as (
  insert into public.conversations(owner_id, team_id, channel, channel_account_id, zernio_conversation_id,
    participant_external_id, lead_id, last_message_at)
  select '5331a701-0000-0000-0000-000000000001', '5331a701-0000-0000-0000-000000000011', 'INSTAGRAM',
    '5331a701-0000-0000-0000-000000000021', dedupe_key, dedupe_key, id, '2026-12-10 12:30Z'
    from new_leads returning participant_external_id
)
insert into public.instagram_content_touches(channel_account_id, provider_id, provider_automation_id, platform_comment_id,
  platform_post_id, participant_external_id, occurred_at)
select '5331a701-0000-0000-0000-000000000021', participant_external_id, 'fixture-auto',
  participant_external_id, participant_external_id, participant_external_id, '2026-12-10 12:00Z'
from new_conversations;

set local role authenticated;
set local "request.jwt.claim.sub" = '5331a701-0000-0000-0000-000000000001';
do $$
declare
  result jsonb := public.instagram_content_funnel('2026-12-01Z', '2026-12-06Z');
  extended_result jsonb := public.instagram_content_funnel('2026-12-01Z', '2026-12-08Z', 'post-comment');
begin
  if result->'totals' <> '{"dms":3,"replied":1,"leads":1,"qualified":1,"booked":1,"attended":1,"won":0,"unknown":1}'::jsonb then
    raise exception 'Wrong cohort totals: %', result;
  end if;
  if extended_result->'totals' <> '{"dms":1,"replied":1,"leads":1,"qualified":1,"booked":1,"attended":1,"won":1,"unknown":0}'::jsonb
    or extended_result #>> '{rows,0,evidence,0,lead_id}' is null
    or extended_result #>> '{rows,0,evidence,0,client_id}' is null then
    raise exception 'Filter, dates or private evidence incorrect: %', extended_result;
  end if;
  if has_table_privilege('public.instagram_content_touches', 'SELECT')
    or has_function_privilege('public.record_content_workflow_run(uuid,uuid,text,text,timestamptz,text)', 'EXECUTE') then
    raise exception 'Raw tracking or writes exposed to authenticated users';
  end if;
end $$;

do $$
declare
  report jsonb := public.instagram_content_funnel_report('2026-12-01Z', '2026-12-08Z');
  face_report jsonb := public.instagram_content_funnel_report('2026-12-01Z', '2026-12-08Z', p_face => 'yes');
  unknown_face_report jsonb := public.instagram_content_funnel_report('2026-12-01Z', '2026-12-08Z', p_face => 'unknown');
  stage_report jsonb := public.instagram_content_funnel_report('2026-12-01Z', '2026-12-08Z', p_stage => 'TOFU');
  capped_report jsonb := public.instagram_content_funnel_report('2026-12-10Z', '2026-12-11Z', p_stage => 'MOFU');
begin
  if report #>> '{by_stage,BOFU,opportunities}' <> '1' or report #>> '{by_stage,BOFU,won}' <> '1'
    or report #>> '{by_stage,TOFU,dms}' <> '1' or report #>> '{by_stage,unattributed,dms}' <> '1'
    or report #>> '{by_stage,unattributed,opportunities}' <> '0' then
    raise exception 'Stage classification or opportunity deduplication incorrect: %', report;
  end if;
  if face_report #>> '{totals,dms}' <> '1' or face_report #>> '{by_stage,BOFU,opportunities}' <> '1'
    or unknown_face_report #>> '{rows,0,platform_post_id}' <> 'post-workflow'
    or stage_report #>> '{totals,dms}' <> '1' then
    raise exception 'Stage or face filters incorrect: %, %, %', face_report, unknown_face_report, stage_report;
  end if;
  if capped_report #>> '{total_rows}' <> '45' or jsonb_array_length(capped_report->'rows') <> 40
    or capped_report #>> '{by_stage,MOFU,opportunities}' <> '45' then
    raise exception 'Opportunity counts were affected by the display limit: %', capped_report;
  end if;
  if (select count(*) from public.agency_instagram_content_snapshots('2026-12-01 03:00Z', '2026-12-08 12:00Z', '2026-12-08')) <> 2
    or not exists (
      select 1 from public.agency_instagram_content_snapshots('2026-12-01 03:00Z', '2026-12-08 12:00Z', '2026-12-08')
      where post_id = '5331a701-0000-0000-0000-000000000071' and views = 15 and likes = 0
        and comments is null and captured_on = '2026-12-07' and stage_source = 'manual'
    )
    or not exists (
      select 1 from public.agency_instagram_content_snapshots('2026-12-01 03:00Z', '2026-12-08 12:00Z', '2026-12-08')
      where post_id = '5331a701-0000-0000-0000-000000000072' and views is null
        and face_visible is null and captured_on is null and editorial_stage = 'TOFU' and stage_source = 'automation'
    ) then
    raise exception 'Snapshot cohort, metric availability or CTA fallback incorrect';
  end if;
end $$;

set local "request.jwt.claim.sub" = '5331a701-0000-0000-0000-000000000002';
do $$
declare
  result jsonb := public.instagram_content_funnel('2026-12-01Z', '2026-12-08Z', 'post-comment');
begin
  if result #>> '{totals,won}' <> '1' or result #>> '{rows,0,evidence,0,conversation_id}' is null
    or result #>> '{rows,0,evidence,0,lead_id}' is not null or result #>> '{rows,0,evidence,0,client_id}' is not null then
    raise exception 'Shared cohort or privacy incorrect: %', result;
  end if;
end $$;

set local "request.jwt.claim.sub" = '5331a701-0000-0000-0000-000000000003';
do $$
declare result jsonb := public.instagram_content_funnel('2026-12-01Z', '2026-12-08Z');
begin
  if result->'totals' <> '{"dms":1,"replied":0,"leads":0,"qualified":0,"booked":0,"attended":0,"won":0,"unknown":1}'::jsonb then
    raise exception 'Unshared cross-account participant leaked attribution: %', result;
  end if;
end $$;
rollback;
