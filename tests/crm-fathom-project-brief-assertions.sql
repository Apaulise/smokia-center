begin;
insert into auth.users(id, email) values
  ('00000000-0000-4000-8000-000000000001', 'brief-owner@example.invalid'),
  ('00000000-0000-4000-8000-000000000002', 'brief-teammate@example.invalid'),
  ('00000000-0000-4000-8000-000000000003', 'brief-outsider@example.invalid')
on conflict (id) do nothing;
insert into public.teams(id, owner_id)
  values ('00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000001')
on conflict do nothing;
insert into public.team_members(owner_id, team_id) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000010'),
  ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000010')
on conflict do nothing;
insert into public.leads(id, owner_id, name, dedupe_key, status) values
  ('00000000-0000-4000-8000-000000000021', '00000000-0000-4000-8000-000000000001', 'Lead de diagnóstico', 'fathom-brief-fixture', 'CERRADO_GANADO')
on conflict (id) do nothing;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';

do $$
declare
  lead constant uuid := '00000000-0000-4000-8000-000000000021';
  teammate constant uuid := '00000000-0000-4000-8000-000000000002';
  outsider constant uuid := '00000000-0000-4000-8000-000000000003';
  note constant uuid := '00000000-0000-4000-8000-000000000081';
  sale constant uuid := '00000000-0000-4000-8000-000000000082';
  draft constant jsonb := '{
    "name":"Portal de operaciones","problem":"Se pierden solicitudes","scope":"Centralizar pedidos",
    "assumptions":"","questions":"¿Cuántos operadores?","acceptance":"Buscar un pedido por número",
    "startsOn":"2027-01-05","dueOn":"2027-01-15","assigneeIds":["00000000-0000-4000-8000-000000000002"],
    "milestones":[
      {"name":"Piloto","dueOn":"2027-01-12","acceptance":"Validar tres pedidos","tasks":[
        {"title":"Cargar pedidos","description":"Cargar tres pedidos de ejemplo","dueOn":"2027-01-12",
         "suggestedOwner":"Compañero","assigneeId":"00000000-0000-4000-8000-000000000002"}
      ]},
      {"name":"Validación","dueOn":null,"acceptance":"","tasks":[
        {"title":"Revisar resultados","description":"","dueOn":null,"suggestedOwner":"","assigneeId":null}
      ]}
    ]
  }';
  first_version uuid;
  revision uuid;
  company uuid;
  project uuid;
  result jsonb;
begin
  insert into public.crm_meeting_notes(id, lead_id, recording_id, stage, title, meeting_at, summary)
    values (note, lead, '1', 'diagnosis', 'Diagnóstico', now(), 'Hay pedidos que se pierden.'),
      (sale, lead, '2', 'sale', 'Venta', now(), 'Próximo cierre.');

  begin
    perform public.crm_write_fathom_project_brief(sale, draft, false);
    raise exception 'Una minuta de venta creó un brief de diagnóstico';
  exception when insufficient_privilege then null;
  end;

  result := public.crm_write_fathom_project_brief(note, draft, false);
  first_version := (result->>'edit_version')::uuid;
  if result->>'project_id' is not null or first_version is null then raise exception 'Borrador inválido'; end if;

  begin
    perform public.crm_write_fathom_project_brief(note, draft, true, first_version);
    raise exception 'Se creó el proyecto para un lead no convertido';
  exception when sqlstate 'PT422' then null;
  end;

  perform set_config('request.jwt.claim.sub', teammate::text, true);
  if exists (select 1 from public.crm_fathom_project_briefs where note_id = note) then
    raise exception 'Un compañero vio el brief antes de convertir al lead';
  end if;
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
  company := public.crm_write_client(null, 'Cliente convertido', 'onboarding', array[auth.uid()], p_source => lead);

  perform set_config('request.jwt.claim.sub', teammate::text, true);
  if not exists (select 1 from public.crm_fathom_project_briefs where note_id = note and edit_version = first_version) then
    raise exception 'La ficha de cliente no conservó el borrador';
  end if;
  result := public.crm_write_fathom_project_brief(note, draft, false, first_version);
  revision := (result->>'edit_version')::uuid;
  begin
    perform public.crm_write_fathom_project_brief(note, draft, true, first_version);
    raise exception 'Una revisión vieja confirmó el proyecto';
  exception when sqlstate 'PT409' then null;
  end;

  begin
    perform public.crm_write_fathom_project_brief(note,
      jsonb_set(draft, '{milestones,1,tasks,0,assigneeId}', to_jsonb(outsider)), true, revision);
    raise exception 'Se aceptó una asignación fuera del equipo';
  exception when check_violation then null;
  end;
  if exists (select 1 from public.crm_projects where client_id = company)
    or exists (select 1 from public.crm_tasks where client_id = company)
    or not exists (select 1 from public.crm_fathom_project_briefs where note_id = note and edit_version = revision and project_id is null)
  then raise exception 'La creación fallida dejó cambios parciales'; end if;

  result := public.crm_write_fathom_project_brief(note, draft, true, revision);
  project := (result->>'project_id')::uuid;
  if project is null or not exists (
    select 1 from public.crm_projects p join public.crm_project_stages s on s.id = p.current_stage_id
      join public.crm_project_assignees a on a.project_id = p.id
    where p.id = project and p.client_id = company and p.status = 'review' and p.due_on = '2027-01-15'
      and s.name = 'Piloto' and a.user_id = teammate
  ) then raise exception 'No se creó el proyecto con los datos confirmados'; end if;
  if (select count(*) from public.crm_project_stages where project_id = project) <> 2
    or (select count(*) from public.crm_tasks where project_id = project and client_id = company and status = 'review') <> 2
    or not exists (
      select 1 from public.crm_tasks t join public.crm_task_assignees a on a.task_id = t.id
      where t.project_id = project and t.due_date = '2027-01-12' and a.user_id = teammate
    )
    or exists (
      select 1 from public.crm_tasks t join public.crm_task_assignees a on a.task_id = t.id
      where t.project_id = project and t.title = 'Revisar resultados'
    )
  then raise exception 'Faltan etapas, tareas o responsables en el tablero'; end if;

  result := public.crm_write_fathom_project_brief(note, draft, true, revision);
  if (result->>'project_id')::uuid is distinct from project
    or (select count(*) from public.crm_projects where client_id = company) <> 1 then
    raise exception 'La confirmación repetida duplicó el proyecto';
  end if;
  perform set_config('request.jwt.claim.sub', outsider::text, true);
  if exists (select 1 from public.crm_fathom_project_briefs where note_id = note)
    or exists (select 1 from public.crm_projects where id = project)
    or exists (select 1 from public.crm_tasks where project_id = project) then
    raise exception 'Una cuenta externa obtuvo datos del brief o el proyecto';
  end if;
  begin
    perform public.crm_write_fathom_project_brief(note, draft, true, revision);
    raise exception 'Una cuenta externa pudo confirmar el brief';
  exception when insufficient_privilege then null;
  end;
end
$$;
rollback;
