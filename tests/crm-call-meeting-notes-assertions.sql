begin;

insert into auth.users(id, email) values
  ('00000000-0000-4000-8000-000000000001', 'calls-notes-owner@example.invalid'),
  ('00000000-0000-4000-8000-000000000002', 'calls-notes-teammate@example.invalid'),
  ('00000000-0000-4000-8000-000000000003', 'calls-notes-outsider@example.invalid')
on conflict (id) do nothing;
insert into public.teams(id, owner_id)
values ('00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000001')
on conflict do nothing;
insert into public.team_members(owner_id, team_id) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000010'),
  ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000010')
on conflict do nothing;
insert into public.leads(id, owner_id, name, dedupe_key, status)
values ('00000000-0000-4000-8000-000000000201', '00000000-0000-4000-8000-000000000001',
        'Lead para minutas de llamadas', 'crm-call-notes-regression', 'CERRADO_GANADO');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';

do $$
declare
  owner constant uuid := '00000000-0000-4000-8000-000000000001';
  teammate constant uuid := '00000000-0000-4000-8000-000000000002';
  outsider constant uuid := '00000000-0000-4000-8000-000000000003';
  lead constant uuid := '00000000-0000-4000-8000-000000000201';
  source_call uuid;
  onboarding_call uuid;
  other_call uuid;
  source_note uuid;
  onboarding_note uuid;
  company uuid;
  other_company uuid;
begin
  insert into public.appointments(owner_id, lead_id, title, starts_at, ends_at, call_type)
  values (owner, lead, 'Diagnóstico', now(), now() + interval '30 min', 'discovery') returning id into source_call;

  insert into public.crm_meeting_notes(lead_id, appointment_id, recording_id, stage, title, meeting_at, summary)
  values (lead, source_call, '202601', 'diagnosis', 'Diagnóstico', now(), 'Resumen') returning id into source_note;

  perform set_config('request.jwt.claim.sub', teammate::text, true);
  if exists (select 1 from public.crm_context_calls('lead', lead)) then
    raise exception 'Un compañero vio las llamadas de un lead ajeno';
  end if;
  update public.crm_meeting_notes set appointment_id = null where id = source_note;
  if found then raise exception 'Un compañero cambió la minuta antes de la conversión'; end if;

  perform set_config('request.jwt.claim.sub', owner::text, true);
  company := public.crm_write_client(null, 'Cliente de llamadas', 'onboarding', array[auth.uid()], p_source => lead);
  insert into public.crm_clients (name) values ('Cliente ajeno a la llamada') returning id into other_company;
  insert into public.appointments(owner_id, client_id, title, starts_at, ends_at)
  values (owner, other_company, 'Llamada de otro cliente', now(), now() + interval '30 min') returning id into other_call;

  perform set_config('request.jwt.claim.sub', teammate::text, true);
  if not exists (select 1 from public.crm_context_calls('client', company) where id = source_call)
    or not exists (select 1 from public.crm_meeting_notes where id = source_note and client_id = company and appointment_id = source_call) then
    raise exception 'Se perdió la llamada o su minuta al convertir al lead';
  end if;
  insert into public.appointments(owner_id, client_id, title, starts_at, ends_at, call_type)
  values (teammate, company, 'Onboarding', now(), now() + interval '30 min', 'onboarding') returning id into onboarding_call;
  insert into public.crm_meeting_notes(client_id, recording_id, stage, title, meeting_at, summary)
  values (company, '202602', 'onboarding', 'Onboarding', now(), 'Resumen') returning id into onboarding_note;
  update public.crm_meeting_notes set appointment_id = onboarding_call where id = onboarding_note;
  if not found then raise exception 'No se pudo vincular una minuta histórica del cliente'; end if;

  begin
    update public.crm_meeting_notes set appointment_id = other_call where id = onboarding_note;
    raise exception 'La minuta aceptó una llamada de otro cliente';
  exception when check_violation then null;
  end;

  begin
    insert into public.crm_meeting_notes(client_id, appointment_id, recording_id, stage, title, meeting_at, summary)
    values (company, other_call, '202603', 'sale', 'Venta', now(), 'Resumen');
    raise exception 'La importación aceptó una llamada de otro cliente';
  exception when check_violation then null;
  end;

  begin
    insert into public.crm_meeting_notes(client_id, recording_id, stage, title, meeting_at, summary)
    values (company, '202601', 'diagnosis', 'Duplicada', now(), 'Resumen');
    raise exception 'La importación duplicó la minuta convertida';
  exception when unique_violation then null;
  end;

  perform set_config('request.jwt.claim.sub', outsider::text, true);
  if exists (select 1 from public.crm_context_calls('client', company))
    or exists (select 1 from public.crm_meeting_notes where id in (source_note, onboarding_note)) then
    raise exception 'Una cuenta externa vio llamadas o minutas del cliente';
  end if;
  update public.crm_meeting_notes set appointment_id = null where id = onboarding_note;
  if found then raise exception 'Una cuenta externa cambió el vínculo de una minuta'; end if;

  perform set_config('request.jwt.claim.sub', teammate::text, true);
  update public.appointments set client_id = other_company where id = onboarding_call;
  if not exists (select 1 from public.crm_meeting_notes where id = onboarding_note and client_id = company and appointment_id is null) then
    raise exception 'Reasignar la llamada movió o eliminó su minuta';
  end if;

  perform set_config('request.jwt.claim.sub', owner::text, true);
  delete from public.appointments where id = source_call;
  if not exists (select 1 from public.crm_meeting_notes where id = source_note and client_id = company and appointment_id is null) then
    raise exception 'Eliminar la llamada eliminó su minuta';
  end if;
end $$;

rollback;
