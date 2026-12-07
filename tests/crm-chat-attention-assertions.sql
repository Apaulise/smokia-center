begin;

insert into auth.users(id, email) values
  ('c7b7c001-0000-4000-8000-000000000001', 'attention-one@example.invalid'),
  ('c7b7c001-0000-4000-8000-000000000002', 'attention-two@example.invalid'),
  ('c7b7c001-0000-4000-8000-000000000003', 'attention-outside@example.invalid');
insert into public.teams(id, owner_id)
  values ('c7b7c001-0000-4000-8000-000000000010', 'c7b7c001-0000-4000-8000-000000000001');
insert into public.team_members(owner_id, team_id) values
  ('c7b7c001-0000-4000-8000-000000000001', 'c7b7c001-0000-4000-8000-000000000010'),
  ('c7b7c001-0000-4000-8000-000000000002', 'c7b7c001-0000-4000-8000-000000000010');
insert into public.channel_accounts(id, owner_id, team_id, channel, zernio_account_id) values
  ('c7b7c001-0000-4000-8000-000000000011', 'c7b7c001-0000-4000-8000-000000000001', 'c7b7c001-0000-4000-8000-000000000010', 'INSTAGRAM', 'attention-ig-test');
insert into public.conversations(id, owner_id, team_id, channel_account_id, channel, zernio_conversation_id, last_inbound_at) values
  ('c7b7c001-0000-4000-8000-000000000021', 'c7b7c001-0000-4000-8000-000000000001', 'c7b7c001-0000-4000-8000-000000000010',
    'c7b7c001-0000-4000-8000-000000000011', 'INSTAGRAM', 'attention-thread-test', '2026-12-07 16:30Z');
insert into public.messages(id, owner_id, team_id, conversation_id, platform_message_id, direction, origin, occurred_at) values
  ('c7b7c001-0000-4000-8000-000000000031', 'c7b7c001-0000-4000-8000-000000000001', 'c7b7c001-0000-4000-8000-000000000010',
    'c7b7c001-0000-4000-8000-000000000021', 'attention-inbound-test', 'IN', 'CLIENTE', '2026-12-07 16:30Z');

set local role service_role;
select public.chat_attention_record('c7b7c001-0000-4000-8000-000000000011', 'c7b7c001-0000-4000-8000-000000000021',
  'c7b7c001-0000-4000-8000-000000000031', 'meeting', 'Quiere coordinar una llamada.', '¿Qué día te sirve?', array['agenda']);
select public.chat_attention_record('c7b7c001-0000-4000-8000-000000000011', 'c7b7c001-0000-4000-8000-000000000021',
  'c7b7c001-0000-4000-8000-000000000031', 'meeting', 'Reintento', null, array['agenda']);
reset role;

select set_config('app.attention_case', (select id::text from public.chat_attention_cases
  where conversation_id = 'c7b7c001-0000-4000-8000-000000000021'), true);
set local role authenticated;
select set_config('request.jwt.claim.sub', 'c7b7c001-0000-4000-8000-000000000003', true);
do $$ begin
  if exists (select 1 from public.chat_attention_cases where id = current_setting('app.attention_case')::uuid)
    or public.chat_attention_update(current_setting('app.attention_case')::uuid, 'take') then
    raise exception 'Un tercero vio o tomó el caso.';
  end if;
end $$;
select set_config('request.jwt.claim.sub', 'c7b7c001-0000-4000-8000-000000000002', true);
do $$ begin
  if not public.chat_attention_update(current_setting('app.attention_case')::uuid, 'take') then
    raise exception 'El socio no pudo tomar el caso.';
  end if;
end $$;
select set_config('request.jwt.claim.sub', 'c7b7c001-0000-4000-8000-000000000001', true);
do $$ begin
  if public.chat_attention_update(current_setting('app.attention_case')::uuid, 'take') then
    raise exception 'Se sobreescribió al responsable.';
  end if;
end $$;
reset role;

insert into public.messages(owner_id, team_id, conversation_id, platform_message_id, direction, origin, sent_by, delivery_status, occurred_at) values
  ('c7b7c001-0000-4000-8000-000000000001', 'c7b7c001-0000-4000-8000-000000000010', 'c7b7c001-0000-4000-8000-000000000021',
    'attention-failed-test', 'OUT', 'CRM', 'c7b7c001-0000-4000-8000-000000000002', 'failed', '2026-12-07 16:31Z');
do $$ begin
  if exists (select 1 from public.chat_attention_cases where id = current_setting('app.attention_case')::uuid and resolved_at is not null) then
    raise exception 'Un envío fallido cerró el caso.';
  end if;
end $$;
update public.messages set delivery_status = 'sent' where platform_message_id = 'attention-failed-test';
do $$ begin
  if not exists (
    select 1 from public.chat_attention_cases where id = current_setting('app.attention_case')::uuid
      and resolved_at is not null and resolved_by = 'c7b7c001-0000-4000-8000-000000000002'
      and reason = 'Quiere coordinar una llamada.'
  ) then raise exception 'El envío confirmado no dejó trazabilidad.'; end if;
end $$;
rollback;
