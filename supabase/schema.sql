-- Run this whole file once in Supabase: SQL Editor > New query > Run.

create table public.agents (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null, email text not null, full_name text not null, phone text,
  lga text not null, ward text not null, pu text not null,
  passcode text not null,
  checked_in timestamptz, trained boolean not null default false, stipend text not null default 'Pending',
  created_at timestamptz not null default now()
);
create unique index agents_username_key on public.agents (lower(username));

create table public.admins (user_id uuid primary key references auth.users(id) on delete cascade);

create table public.incidents (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents(id) on delete cascade,
  agent_name text not null, lga text not null, ward text not null, pu text not null,
  type text not null,
  urgency text not null default 'low' check (urgency in ('low','medium','high','critical')),
  narration text not null, photo_path text,
  status text not null default 'new' check (status in ('new','reviewing','saved','resolved')),
  admin_note text, reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.results (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null unique references public.agents(id) on delete cascade,
  agent_name text not null, lga text not null, ward text not null, pu text not null,
  pdp int not null check (pdp >= 0), apc int not null check (apc >= 0), adc int not null check (adc >= 0),
  others int not null check (others >= 0), rejected int not null default 0 check (rejected >= 0),
  photo_path text,
  created_at timestamptz not null default now()
);

create table public.feedback (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents(id) on delete cascade,
  agent_name text not null, email text not null, message text not null,
  created_at timestamptz not null default now()
);

-- helpers
create function public.is_admin() returns boolean language sql security definer stable set search_path = public as
$$ select exists (select 1 from public.admins where user_id = auth.uid()) $$;

create function public.email_for_username(u text) returns text language sql security definer stable set search_path = public as
$$ select email from public.agents where lower(username) = lower(u) limit 1 $$;

create function public.verify_passcode(code text) returns boolean language sql security definer stable set search_path = public as
$$ select exists (select 1 from public.agents where id = auth.uid() and passcode = upper(code)) $$;

create function public.agent_check_in() returns void language sql security definer set search_path = public as
$$ update public.agents set checked_in = now() where id = auth.uid() $$;

-- row level security
alter table public.agents enable row level security;
alter table public.admins enable row level security;
alter table public.incidents enable row level security;
alter table public.results enable row level security;
alter table public.feedback enable row level security;

create policy agents_select on public.agents for select using (id = auth.uid() or public.is_admin());
create policy agents_insert on public.agents for insert with check (id = auth.uid());
create policy agents_update on public.agents for update using (public.is_admin());
create policy agents_delete on public.agents for delete using (public.is_admin());

create policy admins_self on public.admins for select using (user_id = auth.uid());

create policy inc_select on public.incidents for select using (agent_id = auth.uid() or public.is_admin());
create policy inc_insert on public.incidents for insert with check (agent_id = auth.uid());
create policy inc_update on public.incidents for update using (public.is_admin());

create policy res_select on public.results for select using (agent_id = auth.uid() or public.is_admin());
create policy res_insert on public.results for insert with check (agent_id = auth.uid());
create policy res_update on public.results for update using (agent_id = auth.uid()) with check (agent_id = auth.uid());
create policy res_delete on public.results for delete using (public.is_admin());

create policy fb_select on public.feedback for select using (agent_id = auth.uid() or public.is_admin());
create policy fb_insert on public.feedback for insert with check (agent_id = auth.uid());

-- private photo storage
insert into storage.buckets (id, name, public) values ('evidence', 'evidence', false) on conflict (id) do nothing;
create policy ev_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'evidence' and (storage.foldername(name))[1] = auth.uid()::text);
create policy ev_select on storage.objects for select to authenticated
  using (bucket_id = 'evidence' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- live incident alerts on the dashboard
alter publication supabase_realtime add table public.incidents;
