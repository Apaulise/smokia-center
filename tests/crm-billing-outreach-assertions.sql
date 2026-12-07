-- Requiere esquema CRM y Prospección aplicado. Todas las filas activas se revierten.
begin;

insert into auth.users(id) values
  ('00000000-0000-4000-8000-000000000301'),
  ('00000000-0000-4000-8000-000000000302'),
  ('00000000-0000-4000-8000-000000000303');
insert into public.teams(id, owner_id) values
  ('00000000-0000-4000-8000-000000000310', '00000000-0000-4000-8000-000000000301');
insert into public.team_members(owner_id, team_id) values
  ('00000000-0000-4000-8000-000000000301', '00000000-0000-4000-8000-000000000310'),
  ('00000000-0000-4000-8000-000000000302', '00000000-0000-4000-8000-000000000310');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000301';
insert into public.crm_clients(id, name) values
  ('00000000-0000-4000-8000-000000000311', 'Cliente control'),
  ('00000000-0000-4000-8000-000000000312', 'Cliente alternativo');
insert into public.crm_projects(id, client_id, name) values
  ('00000000-0000-4000-8000-000000000313', '00000000-0000-4000-8000-000000000311', 'Proyecto control');
insert into public.crm_billing_entries(client_id, project_id, title, agreed_on, due_on, currency, items, payments)
values ('00000000-0000-4000-8000-000000000311', '00000000-0000-4000-8000-000000000313', 'Acuerdo control',
  '2024-11-30', '2025-01-31', 'USD', '[{"detail":"Implementación","amount_minor":30000}]',
  '[{"paid_on":"2024-12-01","amount_minor":10000},{"paid_on":"2025-01-02","amount_minor":5001}]');
insert into public.lead_lists(id, owner_id, name, source)
values ('00000000-0000-4000-8000-000000000315', auth.uid(), 'Prospectos prueba', 'MANUAL');
insert into public.leads(id, owner_id, lead_list_id, name, phone, dedupe_key)
values ('00000000-0000-4000-8000-000000000316', auth.uid(), '00000000-0000-4000-8000-000000000315', 'Lead de prueba', '+5491112345678', 'cold-test');

do $$
declare
  prospect constant uuid := '00000000-0000-4000-8000-000000000316';
  list constant uuid := '00000000-0000-4000-8000-000000000315';
  draft public.crm_outreach_drafts;
begin
  if not exists (select 1 from public.crm_list_cold_outreach(list, 'prueba', 'new') where lead_id = prospect) then
    raise exception 'Falta el candidato de prospección';
  end if;
  select * into draft from public.crm_queue_cold_outreach(auth.uid(), prospect, 'Hola, primer borrador', 'CRM', 1::smallint, null);
  if draft.id is null or draft.state <> 'pending' then raise exception 'No se encoló el borrador'; end if;
  if public.crm_decide_cold_outreach(draft.id, 1, 'sent', null, 0) then raise exception 'Se registró un envío sin aprobación'; end if;
  if not public.crm_decide_cold_outreach(draft.id, 1, 'save', 'Hola, ¿cómo están?', null) then raise exception 'No se guardó la edición'; end if;
  if public.crm_decide_cold_outreach(draft.id, 1, 'approve', 'Versión vieja', null) then raise exception 'Aprobación aplicó una versión obsoleta'; end if;
  if not public.crm_decide_cold_outreach(draft.id, 2, 'approve', 'Hola, ¿cómo están?', null) then raise exception 'No se aprobó el borrador'; end if;
  if exists (select 1 from public.lead_messages where lead_id = prospect) then raise exception 'La aprobación creó un envío'; end if;
  if not public.crm_decide_cold_outreach(draft.id, 3, 'sent', null, 4) then raise exception 'No se registró el envío manual'; end if;
  if not public.crm_decide_cold_outreach(draft.id, 3, 'sent', null, 4) then raise exception 'No fue idempotente el reintento'; end if;
  if (select count(*) from public.lead_messages where lead_id = prospect and confirmed and content = 'Hola, ¿cómo están?') <> 1
    or not exists (select 1 from public.leads where id = prospect and status = 'CONTACTADO')
    or not exists (select 1 from public.crm_list_cold_outreach(list, '', 'sent') where lead_id = prospect and not eligible)
  then raise exception 'Registro de envío inconsistente'; end if;
  delete from public.lead_messages where lead_id = prospect;
  if not exists (select 1 from public.crm_outreach_drafts where id = draft.id and state = 'sent' and message_id is null) then
    raise exception 'Eliminar el mensaje histórico alteró la confirmación de la cola';
  end if;
end $$;

set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000302';
do $$
declare
  billing uuid;
  old_version integer;
begin
  select id, version into billing, old_version from public.crm_billing_entries where title = 'Acuerdo control';
  if billing is null or public.crm_billing_collected('USD', '2025-01-01', '2025-01-02') <> 50.01
    or public.crm_billing_collected('ARS', '2024-01-01', '2025-01-02') <> 0 then
    raise exception 'Los cobros por período o moneda no son visibles al equipo';
  end if;
  update public.crm_billing_entries set title = 'Acuerdo editado' where id = billing and version = old_version;
  if not found then raise exception 'El equipo no puede editar el acuerdo'; end if;
  update public.crm_billing_entries set title = 'Acuerdo viejo' where id = billing and version = old_version;
  if found then raise exception 'La edición desactualizada se aplicó'; end if;
  begin
    update public.crm_billing_entries set client_id = '00000000-0000-4000-8000-000000000312' where id = billing;
    raise exception 'Se cambió a un cliente que no coincide con el proyecto';
  exception when foreign_key_violation then null;
  end;
  begin
    update public.crm_billing_entries set payments = '[{"paid_on":"2025-01-02","amount_minor":30001}]' where id = billing;
    raise exception 'Se aceptó un cobro superior al acuerdo';
  exception when check_violation then null;
  end;
  if exists (select 1 from public.crm_outreach_drafts)
    or exists (select 1 from public.crm_list_cold_outreach('00000000-0000-4000-8000-000000000315', '', 'all')) then
    raise exception 'Se expuso la lista privada a un compañero de equipo';
  end if;
end $$;

set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000303';
do $$
begin
  if exists (select 1 from public.crm_billing_entries)
    or public.crm_billing_collected('USD', '2024-01-01', '2025-01-02') <> 0 then
    raise exception 'Se expuso Facturación a una cuenta de otro equipo';
  end if;
  begin
    insert into public.crm_billing_entries(client_id, title, agreed_on, currency, items)
      values ('00000000-0000-4000-8000-000000000311', 'No autorizado', '2025-01-02', 'USD', '[{"detail":"Pago","amount_minor":100}]');
    raise exception 'Una cuenta ajena pudo crear un acuerdo para el cliente';
  exception when insufficient_privilege then null;
  end;
end $$;

rollback;
