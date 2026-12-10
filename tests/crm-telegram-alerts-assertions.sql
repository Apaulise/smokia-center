begin;

insert into auth.users(id, email) values
  ('d7270000-0000-4000-8000-000000000001', 'telegram-owner@example.invalid'),
  ('d7270000-0000-4000-8000-000000000002', 'telegram-assignee@example.invalid'),
  ('d7270000-0000-4000-8000-000000000003', 'telegram-outsider@example.invalid');
insert into public.teams(id, owner_id)
  values ('d7270000-0000-4000-8000-000000000010', 'd7270000-0000-4000-8000-000000000001');
insert into public.team_members(owner_id, team_id) values
  ('d7270000-0000-4000-8000-000000000001', 'd7270000-0000-4000-8000-000000000010'),
  ('d7270000-0000-4000-8000-000000000002', 'd7270000-0000-4000-8000-000000000010');
insert into public.channel_accounts(id, owner_id, team_id, channel, zernio_account_id) values
  ('d7270000-0000-4000-8000-000000000011', 'd7270000-0000-4000-8000-000000000001', 'd7270000-0000-4000-8000-000000000010', 'INSTAGRAM', 'telegram-primary'),
  ('d7270000-0000-4000-8000-000000000012', 'd7270000-0000-4000-8000-000000000001', null, 'INSTAGRAM', 'telegram-other');

set local role authenticated;
select set_config('request.jwt.claim.sub', 'd7270000-0000-4000-8000-000000000001', true);
do $$ begin
  if not public.crm_telegram_pair_start(repeat('a', 64))
    or exists (select 1 from public.crm_telegram_status() where linked or active) then
    raise exception 'Crear el enlace habilitó entregas sin vincular el chat.';
  end if;
  if has_table_privilege('public.crm_telegram_settings', 'SELECT')
    or has_function_privilege('public.crm_telegram_pair_finish(text,bigint)', 'EXECUTE')
    or has_function_privilege('public.crm_telegram_claim(uuid)', 'EXECUTE') then
    raise exception 'Un usuario puede leer destinos o ejecutar el backend del cron.';
  end if;
end $$;
select set_config('request.jwt.claim.sub', 'd7270000-0000-4000-8000-000000000002', true);
do $$ begin
  if public.crm_telegram_configure('d7270000-0000-4000-8000-000000000011', false, true)
    or exists (select 1 from public.crm_telegram_status()) then
    raise exception 'Compartir la bandeja habilitó las alertas de una cuenta ajena.';
  end if;
  if not public.crm_telegram_pair_start(repeat('b', 64)) then
    raise exception 'No se pudo preparar el vínculo del segundo usuario.';
  end if;
end $$;
set local role service_role;
do $$ begin
  if public.crm_telegram_pair_finish(repeat('a', 64), -12345677)
    or not public.crm_telegram_pair_finish(repeat('a', 64), 12345677)
    or public.crm_telegram_pair_finish(repeat('a', 64), 12345679)
    or public.crm_telegram_pair_finish(repeat('b', 64), 12345677)
    or not public.crm_telegram_pair_finish(repeat('b', 64), 12345679) then
    raise exception 'La vinculación aceptó grupo, token usado o un chat de otra cuenta.';
  end if;
end $$;
set local role authenticated;
do $$ begin
  if exists (select 1 from public.crm_telegram_status() where active)
    or not public.crm_telegram_configure(null, false, true) then
    raise exception 'El usuario no pudo elegir alertas de tareas tras vincular.';
  end if;
end $$;
select set_config('request.jwt.claim.sub', 'd7270000-0000-4000-8000-000000000001', true);
do $$ begin
  if not public.crm_telegram_configure('d7270000-0000-4000-8000-000000000011', true, true) then
    raise exception 'La suscripción del dueño no se pudo activar.';
  end if;
end $$;
reset role;

update public.crm_telegram_settings set enabled_at = now() - interval '2 hours'
  where owner_id = 'd7270000-0000-4000-8000-000000000001';

insert into public.conversations(id, owner_id, channel_account_id, channel, zernio_conversation_id,
  participant_handle, last_inbound_at, last_message_at, tags)
select format('d7270000-0000-4000-8000-0000000000%s', test.conversation)::uuid,
  'd7270000-0000-4000-8000-000000000001', test.account::uuid, 'INSTAGRAM', 'thread-' || test.conversation,
  'demo' || test.conversation, now() - interval '8 minutes', now() - interval '8 minutes', test.tags
from (values
  (21, 'd7270000-0000-4000-8000-000000000011', array['curioso']),
  (22, 'd7270000-0000-4000-8000-000000000011', array[]::text[]),
  (23, 'd7270000-0000-4000-8000-000000000012', array['agenda']),
  (24, 'd7270000-0000-4000-8000-000000000011', array['agenda']),
  (25, 'd7270000-0000-4000-8000-000000000011', array['agenda'])
) as test(conversation, account, tags);
insert into public.messages(id, owner_id, conversation_id, platform_message_id, direction, origin, occurred_at, body)
select format('d7270000-0000-4000-8000-0000000000%s', test.message)::uuid,
  'd7270000-0000-4000-8000-000000000001', format('d7270000-0000-4000-8000-0000000000%s', test.conversation)::uuid,
  'dm-' || test.message, test.direction, test.origin, now() - interval '8 minutes', 'cuerpo privado'
from (values (31,21,'IN','CLIENTE'), (32,22,'IN','CLIENTE'), (33,23,'IN','CLIENTE'),
  (34,24,'IN','CLIENTE'), (35,24,'OUT','APP'), (36,25,'IN','CLIENTE')
) as test(message, conversation, direction, origin);
insert into public.chat_assistant_reviews(conversation_id, source_at, claim_id, claimed_at, decision, tags)
values ('d7270000-0000-4000-8000-000000000022', now() - interval '8 minutes', gen_random_uuid(), now(), 'reply', array['negocio']),
  ('d7270000-0000-4000-8000-000000000025', now() - interval '8 minutes', gen_random_uuid(), now(), 'wait', array['agenda']);

insert into public.appointments(id, owner_id, title, starts_at, ends_at, status, call_type)
values ('d7270000-0000-4000-8000-000000000041', 'd7270000-0000-4000-8000-000000000001', 'Llamada elegible',
    now() + interval '15 minutes', now() + interval '45 minutes', 'CONFIRMADA', 'discovery'),
  ('d7270000-0000-4000-8000-000000000042', 'd7270000-0000-4000-8000-000000000001', 'Llamada cancelada',
    now() + interval '10 minutes', now() + interval '40 minutes', 'CANCELADA', 'discovery'),
  ('d7270000-0000-4000-8000-000000000043', 'd7270000-0000-4000-8000-000000000001', 'Fuera de ventana',
    now() + interval '35 minutes', now() + interval '65 minutes', 'AGENDADA', 'sales'),
  ('d7270000-0000-4000-8000-000000000044', 'd7270000-0000-4000-8000-000000000002', 'Sin opt-in',
    now() + interval '15 minutes', now() + interval '45 minutes', 'CONFIRMADA', 'sales');

insert into public.crm_clients(id, owner_id, name, assignee_id)
values ('d7270000-0000-4000-8000-000000000051', 'd7270000-0000-4000-8000-000000000001', 'Cliente demo', 'd7270000-0000-4000-8000-000000000001');
insert into public.crm_projects(id, client_id, name) values
  ('d7270000-0000-4000-8000-000000000052', 'd7270000-0000-4000-8000-000000000051', 'Proyecto demo');
insert into public.crm_tasks(id, owner_id, title, client_id, project_id, priority, due_date) values
  ('d7270000-0000-4000-8000-000000000053', 'd7270000-0000-4000-8000-000000000001', 'Prioridad de proyecto',
    'd7270000-0000-4000-8000-000000000051', 'd7270000-0000-4000-8000-000000000052', 'high',
    (now() at time zone 'America/Argentina/Buenos_Aires')::date),
  ('d7270000-0000-4000-8000-000000000054', 'd7270000-0000-4000-8000-000000000001', 'Prioridad normal',
    'd7270000-0000-4000-8000-000000000051', null, 'normal', (now() at time zone 'America/Argentina/Buenos_Aires')::date);
insert into public.crm_task_assignees(task_id, user_id) values
  ('d7270000-0000-4000-8000-000000000053', 'd7270000-0000-4000-8000-000000000002');

do $$
declare
  events text[];
begin
  select array_agg(kind || '/' || reason || '/' || chat_id order by sort_order) into events
  from public.crm_telegram_candidates() where owner_id::text like 'd7270000-%';
  if events is distinct from array['call/discovery/12345677', 'instagram/negocio/12345677', 'task/project/12345679'] then
    raise exception 'Señales o destinatarios incorrectos. Eventos: %', events;
  end if;
  if exists (select 1 from public.crm_telegram_candidates() where label = 'cuerpo privado') then
    raise exception 'El resultado contiene contenido del DM.';
  end if;
end $$;

-- Ejecuta el mismo protocolo que el cron, registrando localmente los resultados de transporte.
set local role service_role;
do $$
declare
  run_id uuid := 'd7270000-0000-4000-8000-000000000061';
  item record;
begin
  if not public.crm_telegram_acquire(run_id) or public.crm_telegram_acquire(gen_random_uuid()) then
    raise exception 'La exclusión del segundo cron falló.';
  end if;
  select * into item from public.crm_telegram_claim(run_id);
  if item.kind is distinct from 'call' or item.attempts is distinct from 1 then
    raise exception 'El recordatorio inminente no se reservó primero.';
  end if;
  if not public.crm_telegram_record(run_id, item.owner_id, item.event_key, null, null, 0) then
    raise exception 'No se pudo confirmar el primer envío simulado.';
  end if;
  select * into item from public.crm_telegram_claim(run_id);
  if item.kind is distinct from 'instagram' or item.attempts is distinct from 1 then
    raise exception 'El mismo recordatorio volvió a reservarse.';
  end if;
  if not public.crm_telegram_record(run_id, item.owner_id, item.event_key, 'rate_limited', 120, 120)
    or exists (select 1 from public.crm_telegram_claim(run_id)) then
    raise exception 'El límite de Telegram no frenó las entregas restantes.';
  end if;
  perform public.crm_telegram_release(run_id);
  if public.crm_telegram_acquire(gen_random_uuid()) then
    raise exception 'Otro cron ignoró el límite de Telegram.';
  end if;
end $$;
reset role;

-- Simula que transcurrió retry_after. Reintenta el mismo evento, sin duplicar la llamada.
update public.crm_telegram_runner set blocked_until = now() - interval '1 second';
update public.crm_telegram_deliveries set next_attempt_at = now() - interval '1 second'
  where kind = 'instagram' and owner_id = 'd7270000-0000-4000-8000-000000000001';
set local role service_role;
do $$
declare
  run_id uuid := 'd7270000-0000-4000-8000-000000000062';
  item record;
begin
  if not public.crm_telegram_acquire(run_id) then raise exception 'El cron no se recuperó del límite.'; end if;
  select * into item from public.crm_telegram_claim(run_id);
  if item.kind is distinct from 'instagram' or item.attempts is distinct from 2 then
    raise exception 'No se reservó el mismo DM para el reintento.';
  end if;
  perform public.crm_telegram_record(run_id, item.owner_id, item.event_key, null, null, 0);
  perform public.crm_telegram_release(run_id);
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub', 'd7270000-0000-4000-8000-000000000002', true);
select public.crm_telegram_unlink();
reset role;
do $$ begin
  if exists (select 1 from public.crm_telegram_candidates() where chat_id = 12345679) then
    raise exception 'Una desvinculación dejó alertas pendientes.';
  end if;
end $$;

rollback;
