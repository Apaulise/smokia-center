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
