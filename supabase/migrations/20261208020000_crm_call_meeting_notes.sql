alter table public.crm_meeting_notes
  add column appointment_id uuid references public.appointments(id) on delete set null,
  drop constraint crm_meeting_notes_stage_check,
  add constraint crm_meeting_notes_stage_check check (stage in ('diagnosis', 'sale', 'onboarding'));

create index crm_meeting_notes_appointment_idx on public.crm_meeting_notes(appointment_id)
  where appointment_id is not null;

grant update (appointment_id) on public.crm_meeting_notes to authenticated;

create policy crm_update_meeting_note_appointment on public.crm_meeting_notes
  for update to authenticated
  using (
    exists (select 1 from public.leads l where l.id = lead_id and l.owner_id = (select auth.uid()))
    or exists (select 1 from public.crm_clients c where c.id = client_id)
  )
  with check (
    exists (select 1 from public.leads l where l.id = lead_id and l.owner_id = (select auth.uid()))
    or exists (select 1 from public.crm_clients c where c.id = client_id)
  );

-- Corre después de crm_link_meeting_note, que resuelve la ficha de origen.
create function public.crm_validate_note_appointment()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.appointment_id is not null and not exists (
    select 1 from public.appointments a where a.id = new.appointment_id
      and (a.lead_id = new.lead_id or a.client_id = new.client_id)
    for share
  ) then
    raise exception 'La llamada no pertenece a la ficha de la minuta' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.crm_validate_note_appointment() from public, anon, authenticated;
create trigger crm_validate_note_appointment
  before insert or update of appointment_id on public.crm_meeting_notes
  for each row execute function public.crm_validate_note_appointment();

-- Un cambio de ficha despega la llamada y conserva la minuta en su ficha original.
create function public.crm_detach_moved_appointment()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.crm_meeting_notes n set appointment_id = null
  where n.appointment_id = new.id
    and not coalesce(new.lead_id = n.lead_id or new.client_id = n.client_id, false);
  return new;
end;
$$;
revoke all on function public.crm_detach_moved_appointment() from public, anon, authenticated;
create trigger crm_detach_moved_appointment
  after update of lead_id, client_id on public.appointments
  for each row when ((old.lead_id, old.client_id) is distinct from (new.lead_id, new.client_id))
  execute function public.crm_detach_moved_appointment();

-- La ficha compartida expone datos de la llamada, igual que la agenda del equipo.
create function public.crm_context_calls(p_kind text, p_id uuid)
returns table (
  id uuid,
  title text,
  starts_at timestamptz,
  status public.appointment_status,
  call_type text,
  call_outcome text
)
language sql stable security definer set search_path = '' as $$
  with context as (
    select c.id as client_id, c.source_lead_id as lead_id
    from public.crm_clients c
    where p_kind = 'client' and c.id = p_id and public.crm_can_access(c.owner_id)
    union all
    select c.id as client_id, l.id as lead_id
    from public.leads l
    left join public.crm_clients c on c.source_lead_id = l.id
    where p_kind = 'lead' and l.id = p_id and l.owner_id = (select auth.uid())
  )
  select a.id, a.title, a.starts_at, a.status, a.call_type, a.call_outcome
  from context c join public.appointments a on a.lead_id = c.lead_id or a.client_id = c.client_id;
$$;
revoke all on function public.crm_context_calls(text, uuid) from public, anon, authenticated;
grant execute on function public.crm_context_calls(text, uuid) to authenticated;

create index appointments_lead_id_idx on public.appointments(lead_id) where lead_id is not null;
