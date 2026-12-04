-- =====================================================================
-- PART 1 of 2: ADDITIVE. Safe to run while the current site is live.
-- Polling-unit assignment system for the PDP Gombe Polling Agent System.
-- Does NOT delete or rewrite any existing data, policy or function.
-- =====================================================================
begin;

-- 0. Preconditions --------------------------------------------------------
do $$
begin
  if to_regclass('public.agents') is null then raise exception 'public.agents is missing'; end if;
  if to_regclass('public.polling_units') is null then raise exception 'public.polling_units is missing'; end if;
  if not exists (select 1 from pg_indexes where schemaname='public' and tablename='polling_units'
                 and indexdef ilike '%unique%(lga, ward, pu)%') then
    raise exception 'polling_units has no unique (lga, ward, pu) index; stop and investigate';
  end if;
end $$;

-- 1. An agent may exist with no active polling unit ------------------------
-- agents.lga / ward / pu become a read-only mirror of the active assignment
-- (kept in sync by a trigger below); NULL means "no active assignment".
alter table public.agents alter column lga drop not null;
alter table public.agents alter column ward drop not null;
alter table public.agents alter column pu drop not null;

-- 2. Assignments: one row per assignment; ended_at IS NULL = active ---------
create table if not exists public.agent_assignments (
  id              uuid primary key default gen_random_uuid(),
  agent_id        uuid not null references public.agents(id) on delete cascade,
  polling_unit_id uuid not null references public.polling_units(id) on delete restrict,
  source          text not null check (source in ('self','admin')),
  assigned_by     uuid,
  assigned_at     timestamptz not null default now(),
  ended_at        timestamptz,
  ended_by        uuid,
  end_reason      text
);

-- An agent has at most ONE active assignment.
create unique index if not exists agent_one_active_assignment
  on public.agent_assignments (agent_id) where ended_at is null;

-- HARD GUARANTEE: at most one active SELF-registration per polling unit.
-- Admin rows (source = 'admin') are not covered, so admins can stack agents.
create unique index if not exists one_active_self_registration_per_unit
  on public.agent_assignments (polling_unit_id) where ended_at is null and source = 'self';

create index if not exists agent_assignments_unit_active_idx
  on public.agent_assignments (polling_unit_id) where ended_at is null;

-- 3. History: append-only audit trail (snapshots, survives later edits) ----
create table if not exists public.agent_assignment_history (
  id                   uuid primary key default gen_random_uuid(),
  agent_id             uuid not null,          -- deliberately no FK: history outlives the agent row
  agent_name           text,
  action               text not null check (action in ('self_registration','admin_assignment','transfer','removal','backfill')),
  old_polling_unit_id  uuid, old_lga text, old_ward text, old_pu text,
  new_polling_unit_id  uuid, new_lga text, new_ward text, new_pu text,
  performed_by         uuid,
  performed_by_role    text check (performed_by_role in ('agent','admin','system')),
  reason               text,
  created_at           timestamptz not null default now()
);
create index if not exists assignment_history_agent_idx on public.agent_assignment_history (agent_id, created_at desc);
create index if not exists assignment_history_created_idx on public.agent_assignment_history (created_at desc);

-- 4. Access: read-only for API roles; all writes go through functions -------
alter table public.agent_assignments enable row level security;
alter table public.agent_assignment_history enable row level security;

drop policy if exists assignments_select on public.agent_assignments;
create policy assignments_select on public.agent_assignments for select
  using (agent_id = auth.uid() or public.is_admin());

drop policy if exists assignment_history_admin_select on public.agent_assignment_history;
create policy assignment_history_admin_select on public.agent_assignment_history for select
  using (public.is_admin());

revoke insert, update, delete, truncate on public.agent_assignments from anon, authenticated;
revoke insert, update, delete, truncate on public.agent_assignment_history from anon, authenticated;
revoke all on public.agent_assignment_history from anon;
revoke all on public.agent_assignments from anon;

-- 5. Keep agents.lga/ward/pu in step with the active assignment -------------
create or replace function public.sync_agent_unit_mirror() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare u record;
begin
  if new.ended_at is null then
    select lga, ward, pu into u from public.polling_units where id = new.polling_unit_id;
    update public.agents set lga = u.lga, ward = u.ward, pu = u.pu where id = new.agent_id;
  else
    update public.agents set lga = null, ward = null, pu = null
     where id = new.agent_id
       and not exists (select 1 from public.agent_assignments x
                        where x.agent_id = new.agent_id and x.ended_at is null);
  end if;
  return null;
end $$;

drop trigger if exists trg_sync_agent_unit_mirror on public.agent_assignments;
create trigger trg_sync_agent_unit_mirror
  after insert or update on public.agent_assignments
  for each row execute function public.sync_agent_unit_mirror();

-- 6. Functions --------------------------------------------------------------

-- 6a. Units open to self-registration: NO active agent of any kind.
create or replace function public.get_available_polling_units()
returns table (id uuid, lga text, ward text, pu text)
language sql security definer stable set search_path = public, pg_temp as $$
  select u.id, u.lga, u.ward, u.pu
    from public.polling_units u
   where not exists (select 1 from public.agent_assignments a
                      where a.polling_unit_id = u.id and a.ended_at is null)
   order by u.lga, u.ward, u.pu
$$;

-- 6b. Create the agent profile for the signed-in user and (optionally) claim a unit.
-- Pass p_polling_unit_id = NULL to create an agent with no assignment (used by
-- the admin "Add agent" flow; the admin then assigns a unit).
create or replace function public.register_agent(
  p_username text, p_full_name text, p_phone text, p_passcode text,
  p_polling_unit_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid   uuid := auth.uid();
  v_email text;
  v_unit  public.polling_units%rowtype;
  v_name  text := btrim(coalesce(p_full_name, ''));
  v_user  text := btrim(coalesce(p_username, ''));
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_code  text := upper(coalesce(p_passcode, ''));
begin
  if v_uid is null then raise exception 'You must be signed in.' using errcode = '28000'; end if;
  select email into v_email from auth.users where id = v_uid;
  if v_email is null then raise exception 'Account not found.' using errcode = '28000'; end if;
  if v_name = '' or char_length(v_name) > 120 then raise exception 'Enter your full name.' using errcode = 'P0001'; end if;
  if v_user !~ '^[A-Za-z0-9_.]{3,20}$' then raise exception 'Username: 3 to 20 letters, numbers, dot or underscore.' using errcode = 'P0001'; end if;
  if v_code !~ '^[A-HJ-NP-Z2-9]{6}$' then raise exception 'Invalid passcode format.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.agents where id = v_uid) then
    raise exception 'This account is already registered.' using errcode = 'P0001', hint = 'already_registered';
  end if;

  if p_polling_unit_id is not null then
    -- Row lock serialises everyone competing for this unit.
    select * into v_unit from public.polling_units where id = p_polling_unit_id for update;
    if not found then raise exception 'Polling unit not found.' using errcode = 'P0001'; end if;
    if exists (select 1 from public.agent_assignments
                where polling_unit_id = v_unit.id and ended_at is null) then
      raise exception 'That polling unit is no longer available. Please choose another.'
        using errcode = 'P0001', hint = 'unit_taken';
    end if;
  end if;

  begin
    insert into public.agents (id, username, email, full_name, phone, lga, ward, pu, passcode)
    values (v_uid, v_user, v_email, v_name, v_phone, null, null, null, v_code);
  exception when unique_violation then
    raise exception 'That username is taken.' using errcode = 'P0001', hint = 'username_taken';
  end;

  if p_polling_unit_id is not null then
    begin
      insert into public.agent_assignments (agent_id, polling_unit_id, source, assigned_by)
      values (v_uid, v_unit.id, 'self', v_uid);
    exception when unique_violation then
      raise exception 'That polling unit is no longer available. Please choose another.'
        using errcode = 'P0001', hint = 'unit_taken';
    end;
    insert into public.agent_assignment_history
      (agent_id, agent_name, action, new_polling_unit_id, new_lga, new_ward, new_pu, performed_by, performed_by_role)
    values (v_uid, v_name, 'self_registration', v_unit.id, v_unit.lga, v_unit.ward, v_unit.pu, v_uid, 'agent');
  end if;

  return jsonb_build_object('agent_id', v_uid, 'lga', v_unit.lga, 'ward', v_unit.ward, 'pu', v_unit.pu);
end $$;

-- helper: admin gate + reason cleanup
create or replace function public._require_admin() returns void
language plpgsql security definer stable set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Administrator access required.' using errcode = '42501';
  end if;
end $$;

-- 6c. Admin: assign an agent who has no active assignment (unit may be occupied).
create or replace function public.admin_assign_agent(p_agent_id uuid, p_polling_unit_id uuid, p_reason text default null)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_agent public.agents%rowtype; v_unit public.polling_units%rowtype; v_reason text;
begin
  perform public._require_admin();
  v_reason := left(nullif(btrim(coalesce(p_reason, '')), ''), 500);
  select * into v_agent from public.agents where id = p_agent_id for update;
  if not found then raise exception 'Agent not found.' using errcode = 'P0001'; end if;
  select * into v_unit from public.polling_units where id = p_polling_unit_id for update;
  if not found then raise exception 'Polling unit not found.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.agent_assignments where agent_id = p_agent_id and ended_at is null) then
    raise exception 'This agent already has an active assignment. Use Transfer instead.' using errcode = 'P0001';
  end if;
  insert into public.agent_assignments (agent_id, polling_unit_id, source, assigned_by)
  values (p_agent_id, v_unit.id, 'admin', auth.uid());
  insert into public.agent_assignment_history
    (agent_id, agent_name, action, new_polling_unit_id, new_lga, new_ward, new_pu, performed_by, performed_by_role, reason)
  values (p_agent_id, v_agent.full_name, 'admin_assignment', v_unit.id, v_unit.lga, v_unit.ward, v_unit.pu, auth.uid(), 'admin', v_reason);
end $$;

-- 6d. Admin: move an agent from their current unit to another.
create or replace function public.admin_transfer_agent(p_agent_id uuid, p_new_polling_unit_id uuid, p_reason text default null)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_agent public.agents%rowtype; v_cur public.agent_assignments%rowtype;
  v_old public.polling_units%rowtype; v_new public.polling_units%rowtype; v_reason text;
begin
  perform public._require_admin();
  v_reason := left(nullif(btrim(coalesce(p_reason, '')), ''), 500);
  select * into v_agent from public.agents where id = p_agent_id for update;
  if not found then raise exception 'Agent not found.' using errcode = 'P0001'; end if;
  select * into v_cur from public.agent_assignments where agent_id = p_agent_id and ended_at is null for update;
  if not found then raise exception 'This agent has no active assignment. Use Assign instead.' using errcode = 'P0001'; end if;
  if v_cur.polling_unit_id = p_new_polling_unit_id then
    raise exception 'The agent is already assigned to that polling unit.' using errcode = 'P0001';
  end if;
  -- lock both units in id order (prevents deadlocks between concurrent transfers)
  perform 1 from public.polling_units where id in (v_cur.polling_unit_id, p_new_polling_unit_id) order by id for update;
  select * into v_old from public.polling_units where id = v_cur.polling_unit_id;
  select * into v_new from public.polling_units where id = p_new_polling_unit_id;
  if v_new.id is null then raise exception 'Polling unit not found.' using errcode = 'P0001'; end if;

  update public.agent_assignments set ended_at = now(), ended_by = auth.uid(), end_reason = coalesce(v_reason, 'Transferred')
   where id = v_cur.id;
  insert into public.agent_assignments (agent_id, polling_unit_id, source, assigned_by)
  values (p_agent_id, v_new.id, 'admin', auth.uid());
  insert into public.agent_assignment_history
    (agent_id, agent_name, action, old_polling_unit_id, old_lga, old_ward, old_pu,
     new_polling_unit_id, new_lga, new_ward, new_pu, performed_by, performed_by_role, reason)
  values (p_agent_id, v_agent.full_name, 'transfer', v_old.id, v_old.lga, v_old.ward, v_old.pu,
          v_new.id, v_new.lga, v_new.ward, v_new.pu, auth.uid(), 'admin', v_reason);
end $$;

-- 6e. Admin: remove an agent from their unit. The agent account and ALL their
-- results, incidents, evidence and feedback are left untouched.
create or replace function public.admin_unassign_agent(p_agent_id uuid, p_reason text default null)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_agent public.agents%rowtype; v_cur public.agent_assignments%rowtype; v_old public.polling_units%rowtype; v_reason text;
begin
  perform public._require_admin();
  v_reason := left(nullif(btrim(coalesce(p_reason, '')), ''), 500);
  select * into v_agent from public.agents where id = p_agent_id for update;
  if not found then raise exception 'Agent not found.' using errcode = 'P0001'; end if;
  select * into v_cur from public.agent_assignments where agent_id = p_agent_id and ended_at is null for update;
  if not found then raise exception 'This agent has no active assignment.' using errcode = 'P0001'; end if;
  select * into v_old from public.polling_units where id = v_cur.polling_unit_id for update;
  update public.agent_assignments set ended_at = now(), ended_by = auth.uid(), end_reason = coalesce(v_reason, 'Removed by administrator')
   where id = v_cur.id;
  insert into public.agent_assignment_history
    (agent_id, agent_name, action, old_polling_unit_id, old_lga, old_ward, old_pu, performed_by, performed_by_role, reason)
  values (p_agent_id, v_agent.full_name, 'removal', v_old.id, v_old.lga, v_old.ward, v_old.pu, auth.uid(), 'admin', v_reason);
end $$;

-- 6f. Function permissions (Supabase grants EXECUTE to anon by default; undo that)
revoke all on function public.sync_agent_unit_mirror() from public, anon, authenticated;
revoke all on function public._require_admin() from public, anon, authenticated;
revoke all on function public.get_available_polling_units() from public, anon, authenticated;
revoke all on function public.register_agent(text,text,text,text,uuid) from public, anon, authenticated;
revoke all on function public.admin_assign_agent(uuid,uuid,text) from public, anon, authenticated;
revoke all on function public.admin_transfer_agent(uuid,uuid,text) from public, anon, authenticated;
revoke all on function public.admin_unassign_agent(uuid,text) from public, anon, authenticated;
grant execute on function public.get_available_polling_units() to anon, authenticated;
grant execute on function public.register_agent(text,text,text,text,uuid) to authenticated;
grant execute on function public.admin_assign_agent(uuid,uuid,text) to authenticated;
grant execute on function public.admin_transfer_agent(uuid,uuid,text) to authenticated;
grant execute on function public.admin_unassign_agent(uuid,text) to authenticated;

-- 7. Backfill: give each EXISTING agent an assignment when their saved
-- lga/ward/pu exactly matches a polling_units row. Anyone else is reported below.
with ins as (
  insert into public.agent_assignments (agent_id, polling_unit_id, source, assigned_by)
  select a.id, u.id, 'admin', null
    from public.agents a
    join public.polling_units u on u.lga = a.lga and u.ward = a.ward and u.pu = a.pu
   where not exists (select 1 from public.agent_assignments x where x.agent_id = a.id)
  returning agent_id, polling_unit_id
)
insert into public.agent_assignment_history
  (agent_id, agent_name, action, new_polling_unit_id, new_lga, new_ward, new_pu, performed_by_role, reason)
select i.agent_id, a.full_name, 'backfill', u.id, u.lga, u.ward, u.pu, 'system',
       'Created from pre-existing agent record during migration'
  from ins i join public.agents a on a.id = i.agent_id join public.polling_units u on u.id = i.polling_unit_id;

commit;

-- 8. REPORT: existing agents whose saved unit did NOT match polling_units exactly.
-- An empty result is the good outcome. Anyone listed has no assignment yet;
-- assign them from the admin page once it is deployed.
select a.id, a.full_name, a.lga, a.ward, a.pu
  from public.agents a
 where not exists (select 1 from public.agent_assignments x where x.agent_id = a.id and x.ended_at is null);
