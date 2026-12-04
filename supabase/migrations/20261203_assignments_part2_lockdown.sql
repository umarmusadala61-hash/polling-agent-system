-- =====================================================================
-- PART 2 of 2: LOCK-DOWN. Run ONLY AFTER the new register.html and
-- admin/agents.html are deployed. After this runs, the OLD registration
-- page and OLD "Add agent" form stop working (they insert into agents directly).
-- =====================================================================
begin;

-- 1. Clients may no longer insert agent rows directly (registration now uses register_agent()).
drop policy if exists agents_insert on public.agents;

-- 2. Even an admin using the API cannot hand-edit an agent's unit, and nobody
-- can write one at insert time. SQL Editor / definer functions are unaffected.
create or replace function public.guard_agent_unit_columns() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      if new.lga is not null or new.ward is not null or new.pu is not null then
        raise exception 'Polling unit can only be set through the assignment functions.' using errcode = '42501';
      end if;
    elsif new.lga is distinct from old.lga or new.ward is distinct from old.ward or new.pu is distinct from old.pu then
      raise exception 'Polling unit can only be changed through the assignment functions.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_agent_unit_columns on public.agents;
create trigger trg_guard_agent_unit_columns
  before insert or update on public.agents
  for each row execute function public.guard_agent_unit_columns();

-- 3. Results: the polling unit is taken from the agent's CURRENT assignment,
-- not from what the browser sends; an agent with no active assignment cannot submit.
create or replace function public.enforce_result_unit() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare v record;
begin
  if current_user in ('anon', 'authenticated') then
    select a.lga, a.ward, a.pu, a.full_name into v from public.agents a where a.id = new.agent_id;
    if not found or v.lga is null then
      raise exception 'You have no active polling-unit assignment. Contact an administrator.' using errcode = 'P0001';
    end if;
    new.lga := v.lga; new.ward := v.ward; new.pu := v.pu; new.agent_name := v.full_name;
  end if;
  return new;
end $$;
drop trigger if exists trg_enforce_result_unit on public.results;
create trigger trg_enforce_result_unit
  before insert on public.results
  for each row execute function public.enforce_result_unit();

commit;
