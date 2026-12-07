create table public.crm_outreach_drafts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  lead_id uuid not null unique references public.leads(id) on delete cascade,
  generated_body text not null check (char_length(btrim(generated_body)) between 1 and 600),
  body text not null check (char_length(btrim(body)) between 1 and 600),
  angle public.lead_sales_angle not null,
  variant smallint not null check (variant between 1 and 9),
  source_agent text check (source_agent ~ '^[a-z0-9][a-z0-9_-]{0,39}$'),
  state text not null default 'pending' check (state in ('pending', 'approved', 'sent')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  message_id uuid unique references public.lead_messages(id) on delete set null,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  check (state = 'sent' or message_id is null),
  check ((state = 'pending') = (reviewed_at is null))
);

create index crm_outreach_owner on public.crm_outreach_drafts (owner_id, lead_id);
alter table public.crm_outreach_drafts enable row level security;
revoke all on public.crm_outreach_drafts from public, anon, authenticated;
grant select on public.crm_outreach_drafts to authenticated;
grant insert (owner_id, lead_id, generated_body, body, angle, variant, source_agent) on public.crm_outreach_drafts to authenticated;
grant all on public.crm_outreach_drafts to service_role;

create policy crm_own_outreach_read on public.crm_outreach_drafts for select to authenticated
  using (owner_id = (select auth.uid()) and exists (
    select 1 from public.leads l where l.id = lead_id and l.owner_id = crm_outreach_drafts.owner_id
  ));

create function public.crm_cold_outreach_eligible(p_owner uuid, p_lead uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select exists (
    select 1
    from public.leads l
    join public.lead_lists list on list.id = l.lead_list_id and list.owner_id = l.owner_id
    where l.owner_id = p_owner and l.id = p_lead
      and l.status in ('NUEVO', 'LISTO') and l.last_contacted_at is null
      and not exists (
        select 1 from public.lead_messages m where m.lead_id = p_lead
          and m.owner_id = p_owner and m.sender = 'VENDEDOR' and m.confirmed
      )
  )
$$;
revoke all on function public.crm_cold_outreach_eligible(uuid, uuid) from public, anon, authenticated;
grant execute on function public.crm_cold_outreach_eligible(uuid, uuid) to authenticated, service_role;

create policy crm_own_outreach_create on public.crm_outreach_drafts for insert to authenticated
  with check (owner_id = (select auth.uid()) and public.crm_cold_outreach_eligible(owner_id, lead_id));

-- La API puede generar para su owner configurado y la ficha usa el owner autenticado.
-- La primera persona que genera un borrador lo conserva si hay dos pedidos simultáneos.
create function public.crm_queue_cold_outreach(
  p_owner uuid, p_lead uuid, p_body text, p_angle public.lead_sales_angle, p_variant smallint, p_agent text
)
returns public.crm_outreach_drafts language plpgsql security invoker set search_path = '' as $$
declare saved public.crm_outreach_drafts;
begin
  select d.* into saved from public.crm_outreach_drafts d where d.lead_id = p_lead and d.owner_id = p_owner;
  if found then return saved; end if;

  perform 1 from public.leads where id = p_lead and owner_id = p_owner for update;
  if not found or not public.crm_cold_outreach_eligible(p_owner, p_lead) then return null; end if;

  insert into public.crm_outreach_drafts(owner_id, lead_id, generated_body, body, angle, variant, source_agent)
  values (p_owner, p_lead, btrim(p_body), btrim(p_body), p_angle, p_variant, p_agent)
  on conflict (lead_id) do nothing;
  select d.* into saved from public.crm_outreach_drafts d where d.lead_id = p_lead and d.owner_id = p_owner;
  return saved;
end
$$;
revoke all on function public.crm_queue_cold_outreach(uuid, uuid, text, public.lead_sales_angle, smallint, text) from public, anon, authenticated;
grant execute on function public.crm_queue_cold_outreach(uuid, uuid, text, public.lead_sales_angle, smallint, text) to authenticated, service_role;

create function public.crm_list_cold_outreach(p_list uuid, p_name text, p_state text)
returns table (
  lead_id uuid, lead_name text, eligible boolean, draft_id uuid, body text, state text, revision integer
)
language sql stable security invoker set search_path = '' as $$
  select l.id, l.name, eligibility.eligible, d.id, d.body, d.state, d.revision
  from public.leads l
  join public.lead_lists list on list.id = l.lead_list_id and list.owner_id = l.owner_id
  left join public.crm_outreach_drafts d on d.lead_id = l.id and d.owner_id = l.owner_id
  cross join lateral (select public.crm_cold_outreach_eligible(l.owner_id, l.id) as eligible) eligibility
  where l.lead_list_id = p_list and l.owner_id = (select auth.uid())
    and (p_name = '' or strpos(lower(l.name), lower(p_name)) > 0)
    and (d.id is not null or (eligibility.eligible and l.phone is not null and btrim(l.phone) <> ''))
    and (p_state = 'all' or coalesce(d.state, 'new') = p_state)
  order by case d.state when 'pending' then 0 when 'approved' then 1 when 'sent' then 3 else 2 end, l.name, l.id
$$;
revoke all on function public.crm_list_cold_outreach(uuid, text, text) from public, anon, authenticated;
grant execute on function public.crm_list_cold_outreach(uuid, text, text) to authenticated;

-- Sólo la sesión dueña del lead puede revisar y confirmar. La confirmación registra
-- un envío que la persona ya hizo afuera y avanza el lead en la misma transacción.
create function public.crm_decide_cold_outreach(
  p_id uuid, p_revision integer, p_action text, p_body text, p_edit_distance integer
)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  prospect public.leads;
  draft public.crm_outreach_drafts;
  log_id uuid;
  ts timestamptz := now();
begin
  select d.* into draft from public.crm_outreach_drafts d where d.id = p_id and d.owner_id = actor;
  if not found then return false; end if;
  select l.* into prospect from public.leads l where l.id = draft.lead_id and l.owner_id = actor for update;
  if not found then return false; end if;
  select d.* into draft from public.crm_outreach_drafts d where d.id = p_id and d.owner_id = actor for update;
  if not found or prospect.id is distinct from draft.lead_id then return false; end if;
  if p_action = 'sent' and draft.state = 'sent' then return true; end if;
  if p_revision is distinct from draft.revision or not public.crm_cold_outreach_eligible(actor, prospect.id) then return false; end if;

  if p_action in ('save', 'approve') and draft.state = 'pending'
    and p_body is not null and char_length(btrim(p_body)) between 1 and 600 then
    update public.crm_outreach_drafts
    set body = btrim(p_body), revision = revision + 1,
      state = case when p_action = 'approve' then 'approved' else 'pending' end,
      reviewed_at = case when p_action = 'approve' then ts end,
      reviewed_by = case when p_action = 'approve' then actor end
    where id = draft.id;
    return true;
  end if;

  if p_action = 'reopen' and draft.state = 'approved' then
    update public.crm_outreach_drafts
    set revision = revision + 1, state = 'pending', reviewed_at = null, reviewed_by = null
    where id = draft.id;
    return true;
  end if;

  if p_action <> 'sent' or p_action is null or draft.state <> 'approved'
    or p_edit_distance is null or p_edit_distance not between 0 and 600 then return false; end if;

  insert into public.lead_messages(owner_id, lead_id, sender, channel, content, kind, generated_by,
    generated_content, edit_distance, angle, variant, confirmed, confirmed_at, occurred_at)
  values (actor, prospect.id, 'VENDEDOR', 'WHATSAPP', draft.body, 'APERTURA', 'IA',
    draft.generated_body, p_edit_distance, draft.angle, draft.variant, true, ts, ts)
  returning id into log_id;

  update public.leads
  set status = 'CONTACTADO', last_contacted_at = ts
  where id = prospect.id and owner_id = actor;
  insert into public.lead_activities(owner_id, lead_id, type, from_status, to_status, occurred_at)
  values (actor, prospect.id, 'CAMBIO_ESTADO', prospect.status, 'CONTACTADO', ts);
  update public.crm_outreach_drafts
  set revision = revision + 1, state = 'sent', message_id = log_id
  where id = draft.id;
  return true;
end
$$;
revoke all on function public.crm_decide_cold_outreach(uuid, integer, text, text, integer) from public, anon, authenticated;
grant execute on function public.crm_decide_cold_outreach(uuid, integer, text, text, integer) to authenticated;
