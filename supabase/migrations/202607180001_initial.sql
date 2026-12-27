-- Expense cloud schema. Apply with the Supabase CLI or SQL editor.
create extension if not exists citext with schema extensions;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  currency text not null default 'CAD',
  time_zone text not null default 'America/Toronto',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  server_updated_at timestamptz not null default now()
);

create table public.categories (
  owner_id uuid not null references auth.users(id) on delete cascade,
  id text not null,
  name text not null check (char_length(name) between 1 and 40),
  icon text not null,
  color text not null,
  is_default boolean not null default false,
  archived boolean not null default false,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now(),
  primary key (owner_id, id)
);

create table public.expense_groups (
  id text primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  color text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now()
);

create table public.group_memberships (
  group_id text not null references public.expense_groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'member')),
  display_name text,
  joined_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  server_updated_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create table public.recurring_schedules (
  id text primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  amount_minor integer not null check (amount_minor > 0),
  currency text not null,
  title text,
  category_id text not null,
  group_id text references public.expense_groups(id) on delete cascade,
  frequency text not null check (frequency in ('daily', 'weekly', 'monthly', 'yearly')),
  interval_count integer not null default 1 check (interval_count > 0),
  start_date date not null,
  next_occurrence date not null,
  end_date date,
  paused boolean not null default false,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now()
);

create table public.expenses (
  id text primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  amount_minor integer not null check (amount_minor > 0),
  currency text not null,
  title text,
  category_id text not null,
  group_id text references public.expense_groups(id) on delete cascade,
  expense_date date not null,
  recurring_schedule_id text references public.recurring_schedules(id) on delete set null,
  recurrence_occurrence_date date,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now(),
  unique (recurring_schedule_id, recurrence_occurrence_date)
);

create table public.group_invites (
  id uuid primary key default gen_random_uuid(),
  group_id text not null references public.expense_groups(id) on delete cascade,
  email extensions.citext not null,
  role text not null default 'member' check (role in ('admin', 'member')),
  token uuid not null unique default gen_random_uuid(),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_by uuid references auth.users(id) on delete set null,
  accepted_at timestamptz,
  unique (group_id, email)
);

create index categories_owner_updated_idx on public.categories(owner_id, server_updated_at);
create index groups_owner_idx on public.expense_groups(owner_id);
create index memberships_user_idx on public.group_memberships(user_id, server_updated_at);
create index recurring_owner_updated_idx on public.recurring_schedules(owner_id, server_updated_at);
create index recurring_group_idx on public.recurring_schedules(group_id);
create index expenses_owner_updated_idx on public.expenses(owner_id, server_updated_at);
create index expenses_group_updated_idx on public.expenses(group_id, server_updated_at);
create index expenses_category_access_idx on public.expenses(owner_id, category_id, group_id);
create index invites_email_idx on public.group_invites(email);

create or replace function private.touch_server_timestamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.server_updated_at = now();
  return new;
end;
$$;

create trigger profiles_touch_server before update on public.profiles
for each row execute function private.touch_server_timestamp();
create trigger categories_touch_server before insert or update on public.categories
for each row execute function private.touch_server_timestamp();
create trigger groups_touch_server before insert or update on public.expense_groups
for each row execute function private.touch_server_timestamp();
create trigger memberships_touch_server before insert or update on public.group_memberships
for each row execute function private.touch_server_timestamp();
create trigger recurring_touch_server before insert or update on public.recurring_schedules
for each row execute function private.touch_server_timestamp();
create trigger expenses_touch_server before insert or update on public.expenses
for each row execute function private.touch_server_timestamp();

create or replace function private.add_group_owner_membership()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.group_memberships (group_id, user_id, role)
  values (new.id, new.owner_id, 'owner')
  on conflict (group_id, user_id) do update set role = 'owner', updated_at = now();
  return new;
end;
$$;

create trigger groups_add_owner after insert on public.expense_groups
for each row execute function private.add_group_owner_membership();

create or replace function private.is_group_member(target_group_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.group_memberships
    where group_id = target_group_id and user_id = (select auth.uid())
  );
$$;

create or replace function private.can_manage_group(target_group_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.group_memberships
    where group_id = target_group_id
      and user_id = (select auth.uid())
      and role in ('owner', 'admin')
  );
$$;

create or replace function private.can_access_category(category_owner_id uuid, category_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select category_owner_id = (select auth.uid()) or exists (
    select 1
    from public.expenses expense
    join public.group_memberships membership on membership.group_id = expense.group_id
    where expense.owner_id = category_owner_id
      and expense.category_id = category_key
      and membership.user_id = (select auth.uid())
      and expense.deleted_at is null
  );
$$;

create or replace function private.create_profile_for_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger auth_user_profile after insert on auth.users
for each row execute function private.create_profile_for_user();

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.expense_groups enable row level security;
alter table public.group_memberships enable row level security;
alter table public.recurring_schedules enable row level security;
alter table public.expenses enable row level security;
alter table public.group_invites enable row level security;

create policy "profiles_select_own" on public.profiles for select to authenticated
using ((select auth.uid()) = id);
create policy "profiles_update_own" on public.profiles for update to authenticated
using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

create policy "categories_select_accessible" on public.categories for select to authenticated
using ((select private.can_access_category(owner_id, id)));
create policy "categories_insert_own" on public.categories for insert to authenticated
with check ((select auth.uid()) = owner_id);
create policy "categories_update_own" on public.categories for update to authenticated
using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);

create policy "groups_select_member" on public.expense_groups for select to authenticated
using (owner_id = (select auth.uid()) or (select private.is_group_member(id)));
create policy "groups_insert_owner" on public.expense_groups for insert to authenticated
with check ((select auth.uid()) = owner_id);
create policy "groups_update_manager" on public.expense_groups for update to authenticated
using ((select private.can_manage_group(id))) with check ((select private.can_manage_group(id)));
create policy "groups_delete_owner" on public.expense_groups for delete to authenticated
using ((select auth.uid()) = owner_id);

create policy "memberships_select_group" on public.group_memberships for select to authenticated
using ((select private.is_group_member(group_id)));
create policy "memberships_insert_manager" on public.group_memberships for insert to authenticated
with check ((select private.can_manage_group(group_id)));
create policy "memberships_update_manager" on public.group_memberships for update to authenticated
using ((select private.can_manage_group(group_id))) with check ((select private.can_manage_group(group_id)));
create policy "memberships_delete_manager_or_self" on public.group_memberships for delete to authenticated
using ((select private.can_manage_group(group_id)) or user_id = (select auth.uid()));

create policy "recurring_select_accessible" on public.recurring_schedules for select to authenticated
using (owner_id = (select auth.uid()) or (group_id is not null and (select private.is_group_member(group_id))));
create policy "recurring_insert_own" on public.recurring_schedules for insert to authenticated
with check (owner_id = (select auth.uid()) and (group_id is null or (select private.is_group_member(group_id))));
create policy "recurring_update_own" on public.recurring_schedules for update to authenticated
using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create policy "expenses_select_accessible" on public.expenses for select to authenticated
using (owner_id = (select auth.uid()) or (group_id is not null and (select private.is_group_member(group_id))));
create policy "expenses_insert_own" on public.expenses for insert to authenticated
with check (owner_id = (select auth.uid()) and (group_id is null or (select private.is_group_member(group_id))));
create policy "expenses_update_own" on public.expenses for update to authenticated
using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create policy "invites_select_manager_or_recipient" on public.group_invites for select to authenticated
using (
  (select private.can_manage_group(group_id))
  or lower(email::text) = lower(coalesce((select auth.jwt() ->> 'email'), ''))
);
create policy "invites_insert_manager" on public.group_invites for insert to authenticated
with check ((select private.can_manage_group(group_id)) and created_by = (select auth.uid()));
create policy "invites_update_manager" on public.group_invites for update to authenticated
using ((select private.can_manage_group(group_id)))
with check ((select private.can_manage_group(group_id)) and created_by = (select auth.uid()));
create policy "invites_delete_manager" on public.group_invites for delete to authenticated
using ((select private.can_manage_group(group_id)));

create or replace function public.create_group_invite(
  target_group_id text,
  target_email text,
  invite_role text default 'member'
)
returns table(token uuid, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized_email text;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required';
  end if;

  if not (select private.can_manage_group(target_group_id)) then
    raise exception 'Only group owners and admins can create invites';
  end if;

  normalized_email := lower(trim(target_email));
  if normalized_email = '' or normalized_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'A valid email address is required';
  end if;

  if invite_role not in ('admin', 'member') then
    raise exception 'Invite role must be admin or member';
  end if;

  return query
  insert into public.group_invites (group_id, email, role, created_by)
  values (target_group_id, normalized_email, invite_role, (select auth.uid()))
  on conflict (group_id, email) do update
    set role = excluded.role,
        token = gen_random_uuid(),
        created_by = excluded.created_by,
        created_at = now(),
        expires_at = now() + interval '7 days',
        accepted_by = null,
        accepted_at = null
  returning group_invites.token, group_invites.expires_at;
end;
$$;

create or replace function public.accept_group_invite(invite_token uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  invite_row public.group_invites%rowtype;
  current_email text;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required';
  end if;

  select * into invite_row
  from public.group_invites
  where token = invite_token and accepted_at is null and expires_at > now()
  for update;

  if not found then
    raise exception 'Invite is invalid or expired';
  end if;

  current_email := lower(coalesce((select auth.jwt() ->> 'email'), ''));
  if current_email = '' or current_email <> lower(invite_row.email::text) then
    raise exception 'Invite email does not match this account';
  end if;

  insert into public.group_memberships (group_id, user_id, role)
  values (invite_row.group_id, (select auth.uid()), invite_row.role)
  on conflict (group_id, user_id) do update
    set role = excluded.role, updated_at = now();

  update public.group_invites
  set accepted_by = (select auth.uid()), accepted_at = now()
  where id = invite_row.id;

  return invite_row.group_id;
end;
$$;

revoke all on function public.create_group_invite(text, text, text) from public, anon;
grant execute on function public.create_group_invite(text, text, text) to authenticated;
revoke all on function public.accept_group_invite(uuid) from public, anon;
grant execute on function public.accept_group_invite(uuid) to authenticated;

grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.categories to authenticated;
grant select, insert, update, delete on public.expense_groups to authenticated;
grant select, insert, update, delete on public.group_memberships to authenticated;
grant select, insert, update, delete on public.recurring_schedules to authenticated;
grant select, insert, update, delete on public.expenses to authenticated;
grant select, insert, update, delete on public.group_invites to authenticated;
