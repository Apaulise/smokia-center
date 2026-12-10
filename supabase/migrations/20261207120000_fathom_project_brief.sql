create table public.crm_fathom_project_briefs (
  note_id uuid primary key references public.crm_meeting_notes(id) on delete cascade,
  brief jsonb not null check (jsonb_typeof(brief) = 'object' and octet_length(brief::text) <= 250000),
  edit_version uuid not null default gen_random_uuid(),
  project_id uuid unique references public.crm_projects(id) on delete restrict
);

alter table public.crm_fathom_project_briefs enable row level security;
revoke all on public.crm_fathom_project_briefs from public, anon, authenticated;
grant select on public.crm_fathom_project_briefs to authenticated;
create policy crm_fathom_brief_note_access on public.crm_fathom_project_briefs for select to authenticated
  using (exists (select 1 from public.crm_meeting_notes n where n.id = note_id));

-- El borrador se vincula a la minuta, cuyo cliente se completa automáticamente al convertir el lead.
-- La función toma el cliente de esa minuta y serializa revisiones y confirmaciones sobre su fila.
create function public.crm_write_fathom_project_brief(
  p_note_id uuid, p_brief jsonb, p_confirm boolean, p_expected_version uuid default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  source_note public.crm_meeting_notes;
  saved public.crm_fathom_project_briefs;
  stages jsonb;
  project uuid;
  task uuid;
  milestone jsonb;
  task_data jsonb;
  person uuid;
  assignees uuid[];
  task_count integer := 0;
begin
  if actor is null then
    raise exception 'Autenticación requerida' using errcode = '42501';
  end if;
  -- Reproduce la política de lectura de minutas sin ampliar el acceso al lead.
  select n.* into source_note from public.crm_meeting_notes n
  where n.id = p_note_id and n.stage = 'diagnosis' and (
    exists (select 1 from public.leads l where l.id = n.lead_id and l.owner_id = actor)
    or exists (select 1 from public.crm_clients c where c.id = n.client_id and public.crm_can_access(c.owner_id))
  ) for update;
  if not found then
    raise exception 'Minuta de diagnóstico no disponible' using errcode = '42501';
  end if;

  if p_confirm and not exists (
    select 1 from public.crm_clients c where c.id = source_note.client_id and public.crm_can_access(c.owner_id)
  ) then
    raise exception 'Convertí el lead a cliente antes de crear el proyecto' using errcode = 'PT422';
  end if;

  select * into saved from public.crm_fathom_project_briefs where note_id = p_note_id;
  if saved.project_id is not null then
    return to_jsonb(saved);
  end if;
  if saved.edit_version is distinct from p_expected_version then
    raise exception 'El brief cambió desde que lo abriste' using errcode = 'PT409';
  end if;
  if p_brief is null or jsonb_typeof(p_brief) <> 'object' or octet_length(p_brief::text) > 250000
    or p_confirm is null then
    raise exception 'Brief inválido' using errcode = '23514';
  end if;

  if p_confirm then
    if length(btrim(coalesce(p_brief->>'name', ''))) not between 1 and 160
      or length(btrim(coalesce(p_brief->>'problem', ''))) not between 1 and 2500
      or length(btrim(coalesce(p_brief->>'scope', ''))) not between 1 and 2500
      or length(btrim(coalesce(p_brief->>'acceptance', ''))) not between 1 and 2500
      or jsonb_typeof(p_brief->'milestones') is distinct from 'array'
      or jsonb_typeof(p_brief->'assigneeIds') is distinct from 'array' then
      raise exception 'Completá los datos del proyecto' using errcode = '23514';
    end if;
    if jsonb_array_length(p_brief->'milestones') not between 1 and 12
      or jsonb_array_length(p_brief->'assigneeIds') > 30 then
      raise exception 'Revisá las etapas y los responsables' using errcode = '23514';
    end if;
    for milestone in select value from jsonb_array_elements(p_brief->'milestones') loop
      if jsonb_typeof(milestone->'tasks') is distinct from 'array' then
        raise exception 'Revisá las tareas de cada etapa' using errcode = '23514';
      end if;
      if jsonb_array_length(milestone->'tasks') > 10 then
        raise exception 'Usá hasta 10 tareas por etapa' using errcode = '23514';
      end if;
      task_count := task_count + jsonb_array_length(milestone->'tasks');
    end loop;
    if task_count not between 1 and 50 then
      raise exception 'Agregá entre 1 y 50 tareas' using errcode = '23514';
    end if;

    select jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'name', btrim(value->>'name'), 'position', ordinality - 1)
      order by ordinality)
      into stages from jsonb_array_elements(p_brief->'milestones') with ordinality;
    select array(select value::uuid from jsonb_array_elements_text(p_brief->'assigneeIds')) into assignees;

    project := public.crm_save_project(null, jsonb_build_object(
      'client_id', source_note.client_id, 'name', btrim(p_brief->>'name'), 'status', 'review',
      'starts_on', p_brief->>'startsOn', 'due_on', p_brief->>'dueOn', 'current_stage_id', stages->0->>'id'
    ), stages, assignees);

    for milestone in select value from jsonb_array_elements(p_brief->'milestones') loop
      for task_data in select value from jsonb_array_elements(milestone->'tasks') loop
        person := (task_data->>'assigneeId')::uuid;
        task := public.crm_save_task(null, jsonb_build_object(
          'project_id', project, 'client_id', source_note.client_id, 'priority', 'normal',
          'title', btrim(task_data->>'title'), 'due_date', task_data->>'dueOn',
          'description', concat_ws(E'\n\n', nullif(btrim(task_data->>'description'), ''), 'Etapa ' || btrim(milestone->>'name'))
        ), case when person is null then array[]::uuid[] else array[person] end);
        if not public.crm_set_task_status(task, 'review') then
          raise exception 'No se pudo guardar la tarea en el tablero';
        end if;
      end loop;
    end loop;
  end if;

  insert into public.crm_fathom_project_briefs(note_id, brief, project_id)
    values (p_note_id, p_brief, project)
  on conflict (note_id) do update set
    brief = excluded.brief, project_id = excluded.project_id, edit_version = gen_random_uuid()
  returning * into saved;
  return to_jsonb(saved);
end
$$;

revoke all on function public.crm_write_fathom_project_brief(uuid, jsonb, boolean, uuid) from public, anon, authenticated;
grant execute on function public.crm_write_fathom_project_brief(uuid, jsonb, boolean, uuid) to authenticated;
