-- Tallo: devices sync only their own ledger. Family reads use the RPCs below.
begin;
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

create table public.recurring_schedules (
  id text not null,
  owner_id uuid not null references auth.users(id) on delete cascade,
  amount_minor integer not null check (amount_minor > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  title text check (char_length(title) <= 80),
  category_id text not null,
  shared_with_family boolean not null default false,
  family_membership_id uuid,
  frequency text not null check (frequency in ('daily', 'weekly', 'monthly', 'yearly')),
  interval_count integer not null default 1 check (interval_count > 0),
  start_date date not null check (start_date between date '0001-01-01' and date '9999-12-31'),
  next_occurrence date not null check (next_occurrence between date '0001-01-01' and date '9999-12-31'),
  end_date date check (end_date between start_date and date '9999-12-31'),
  paused boolean not null default false,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now(),
  primary key (owner_id, id)
);

create table public.expenses (
  id text not null,
  owner_id uuid not null references auth.users(id) on delete cascade,
  amount_minor integer not null check (amount_minor > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  title text check (char_length(title) <= 80),
  category_id text not null,
  shared_with_family boolean not null default false,
  family_membership_id uuid,
  expense_date date not null check (expense_date between date '0001-01-01' and date '9999-12-31'),
  recurring_schedule_id text,
  recurrence_occurrence_date date,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now(),
  server_created_at timestamptz not null default now(),
  primary key (owner_id, id),
  foreign key (owner_id, recurring_schedule_id) references public.recurring_schedules(owner_id, id),
  unique (owner_id, recurring_schedule_id, recurrence_occurrence_date)
);

create index categories_sync on public.categories(owner_id, server_updated_at);
create index schedules_sync on public.recurring_schedules(owner_id, server_updated_at);
create index expenses_sync on public.expenses(owner_id, server_updated_at);
create index expenses_report on public.expenses(family_membership_id, expense_date)
  where shared_with_family and deleted_at is null;

create function private.create_profile_for_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(id,display_name) values (new.id,new.raw_user_meta_data->>'display_name');
  return new;
end;
$$;
create trigger auth_user_profile after insert on auth.users
for each row execute function private.create_profile_for_user();
insert into public.profiles(id,display_name)
  select id,raw_user_meta_data->>'display_name' from auth.users on conflict do nothing;

-- A pending request reserves the applicant's single slot but confers no access.
-- Approval creates no grants. Membership IDs are never reused across joins.
create table private.families (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid unique not null references auth.users on delete cascade,
  time_zone text not null,
  name text not null check (char_length(name) between 1 and 60),
  token text unique,
  expires_at timestamptz
);

create table private.family_members (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique not null references auth.users on delete cascade,
  family_id uuid not null references private.families on delete cascade,
  requested_at timestamptz not null default clock_timestamp(),
  joined_at timestamptz,
  visibility text not null check (visibility in ('totals','categories','details')),
  share_by_default boolean not null,
  paused boolean not null default false
);
create index family_roster on private.family_members(family_id);

create table private.detail_grants (
  sharer uuid references private.family_members on delete cascade,
  viewer uuid references private.family_members on delete cascade,
  primary key (sharer, viewer)
);

alter table private.families enable row level security;
alter table private.family_members enable row level security;
alter table private.detail_grants enable row level security;
revoke all on private.families, private.family_members, private.detail_grants from public, anon, authenticated;

-- No hard deletes from devices. The composite schedule FK also prevents
-- attaching an occurrence to a schedule in a different account.
alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.recurring_schedules enable row level security;
alter table public.expenses enable row level security;
revoke all on public.profiles, public.categories, public.recurring_schedules, public.expenses
  from public, anon, authenticated;
grant select, update on public.profiles to authenticated;
grant select, insert, update on public.categories, public.recurring_schedules, public.expenses to authenticated;

create policy profiles_own on public.profiles for all to authenticated
  using ((select auth.uid()) = id and (select auth.jwt()->>'is_anonymous') is distinct from 'true');
create policy categories_own on public.categories for all to authenticated
  using ((select auth.uid()) = owner_id and (select auth.jwt()->>'is_anonymous') is distinct from 'true');
create policy schedules_own on public.recurring_schedules for all to authenticated
  using ((select auth.uid()) = owner_id and (select auth.jwt()->>'is_anonymous') is distinct from 'true');
create policy expenses_own on public.expenses for all to authenticated
  using ((select auth.uid()) = owner_id and (select auth.jwt()->>'is_anonymous') is distinct from 'true');

create function private.touch_server_timestamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.server_updated_at := statement_timestamp();
  return new;
end;
$$;
create trigger profiles_touch_server before update on public.profiles
for each row execute function private.touch_server_timestamp();
create trigger categories_touch_server before insert or update on public.categories
for each row execute function private.touch_server_timestamp();

create function private.check_sharing() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if old.deleted_at is not null then
      new := old;
    elsif tg_table_name = 'expenses' then
      -- A second device may have independently generated this occurrence.
      -- A retry must not reset an explicit privacy edit to the schedule default.
      if new.deleted_at is null and ((old.updated_at > new.updated_at and new.shared_with_family)
        or (old.recurring_schedule_id is not null and new.created_at = new.updated_at)) then
        new := old;
      end if;
      new.updated_at := greatest(old.updated_at, new.updated_at);
    elsif old.updated_at > new.updated_at then
      new.shared_with_family := old.shared_with_family and new.shared_with_family;
      new.family_membership_id := old.family_membership_id;
      new.updated_at := old.updated_at;
    end if;
    new.created_at := old.created_at;
  end if;
  if tg_table_name = 'expenses' then
    new.server_created_at := case when tg_op = 'INSERT' then clock_timestamp() else old.server_created_at end;
    if tg_op = 'INSERT' and new.recurring_schedule_id is not null and new.created_at = new.updated_at
       and not exists (select from public.recurring_schedules s where s.id = new.recurring_schedule_id
         and s.owner_id = new.owner_id and s.family_membership_id = new.family_membership_id
         and s.shared_with_family and s.deleted_at is null) then
      new.shared_with_family := false;
    end if;
  end if;
  if new.shared_with_family then
    perform from private.family_members m
    where m.id = new.family_membership_id and m.user_id = new.owner_id and m.joined_at is not null
    for key share;
    if not found then
      new.shared_with_family := false;
      new.updated_at := greatest(new.updated_at, statement_timestamp());
    end if;
  end if;
  if not new.shared_with_family then new.family_membership_id := null; end if;
  new.server_updated_at := statement_timestamp();
  return new;
end;
$$;
create trigger recurring_touch_server before insert or update on public.recurring_schedules
for each row execute function private.check_sharing();
create trigger expenses_touch_server before insert or update on public.expenses
for each row execute function private.check_sharing();

create function private.reset_sharing() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.recurring_schedules set shared_with_family = false, updated_at = greatest(updated_at, clock_timestamp())
    where owner_id = old.user_id and family_membership_id = old.id;
  update public.expenses set shared_with_family = false, updated_at = greatest(updated_at, clock_timestamp())
    where owner_id = old.user_id and family_membership_id = old.id;
  return old;
end;
$$;
create trigger reset_sharing after delete on private.family_members
for each row when (old.joined_at is not null) execute function private.reset_sharing();

create function private.family_actor() returns uuid
language plpgsql stable set search_path = '' as $$
begin
  if auth.uid() is null or auth.jwt()->>'is_anonymous' = 'true' then
    raise insufficient_privilege;
  end if;
  return auth.uid();
end;
$$;

create function private.member_name(account uuid) returns text
language sql stable set search_path = '' as $$
  select coalesce(nullif(left(trim(p.display_name),60),''),'Tallo member')
    from public.profiles p where p.id = account and p.display_name !~ '@';
$$;

create function private.active_link(code text) returns private.families
language plpgsql set search_path = '' as $$
declare
  family private.families;
begin
  select * into family from private.families
  where token = upper(regexp_replace(code, '[-[:space:]]', '', 'g'))
    and expires_at > clock_timestamp() for update;
  if not found then raise exception 'Invite is invalid or expired.'; end if;
  return family;
end;
$$;

create function public.family_preview(token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.family_actor();
  return jsonb_build_object('name',(private.active_link(token)).name);
end;
$$;

-- Self can inspect their own level. Other viewers see only the level that
-- applies to them: a details preference alone confers totals, not categories.
create function private.visible_level(source private.family_members, viewer uuid) returns text
language sql stable set search_path = '' as $$
  select case when source.id = viewer then 'details'
    when source.visibility = 'details' and not exists (
      select from private.detail_grants where sharer = source.id and detail_grants.viewer = $2
    ) then 'totals'
    else source.visibility end;
$$;

create function public.family_state() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := private.family_actor();
  me private.family_members;
  home private.families;
  pending jsonb;
  family jsonb;
  roster jsonb;
  requests jsonb;
  invite jsonb;
  owner_member uuid;
begin
  select * into me from private.family_members where user_id = actor;
  select * into home from private.families where id = me.family_id;
  if me.joined_at is null then
    if home.expires_at > statement_timestamp() then
      pending := jsonb_build_object('id',me.id,'name',home.name,'requested_at',me.requested_at);
    end if;
  else
    select id into owner_member from private.family_members where user_id = home.owner_id;
    select jsonb_agg(jsonb_build_object(
      'id',m.id, 'name',coalesce(private.member_name(m.user_id),'Tallo member'),
      'joined_at',m.joined_at, 'self',m.id = me.id, 'paused',m.paused,
      'visibility',case when m.id = me.id then m.visibility else private.visible_level(m,me.id) end,
      'details_granted',exists (select from private.detail_grants where sharer = me.id and viewer = m.id)
    ) order by m.joined_at, m.id) into roster from private.family_members m
    where m.family_id = home.id and m.joined_at is not null;

    if home.owner_id = actor and home.expires_at > statement_timestamp() then
      invite := jsonb_build_object('token',home.token,'expires_at',home.expires_at);
      select jsonb_agg(jsonb_build_object(
        'id',m.id, 'name',coalesce(private.member_name(m.user_id),'Tallo member'),
        'requested_at',m.requested_at
      ) order by m.requested_at) into requests from private.family_members m
      where m.family_id = home.id and m.joined_at is null;
    end if;
    family := jsonb_build_object(
      'id',home.id,'name',home.name,'owner_id',owner_member,'invite',invite,
      'members',roster,'requests',coalesce(requests,'[]')
    );
  end if;
  return jsonb_build_object('family',family, 'pending',pending,
    'share_by_default',me.joined_at is not null and me.share_by_default);
end;
$$;

-- Every change locks the family row first, then checks current membership,
-- so approval cannot race rotation, transfer or dissolution.
create function public.family_action(action text, payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.family_actor();
  me private.family_members;
  target private.family_members;
  home private.families;
  level text := payload->>'visibility';
  sharing boolean := (payload->>'share_by_default')::boolean;
  zone text := payload->>'time_zone';
  label text := trim(payload->>'name');
begin
  if action in ('create','request','preferences') and
    (level is null or level not in ('totals','categories','details')
      or jsonb_typeof(payload->'share_by_default') is distinct from 'boolean') then
    raise exception 'Choose your sharing preferences.';
  end if;
  if action in ('create','rename') and (label is null or char_length(label) not between 1 and 60) then
    raise exception 'Enter a family name up to 60 characters.';
  end if;
  if action in ('create','request') then
    delete from private.family_members m using private.families f
      where m.user_id = actor and m.family_id = f.id and m.joined_at is null
        and f.expires_at <= clock_timestamp();
    if exists (select from private.family_members where user_id = actor) then
      raise exception 'You already have a family or a pending request.';
    end if;
    if action = 'create' then
      if not exists (select from pg_catalog.pg_timezone_names where name = zone) then
        raise exception 'Unknown family time zone.';
      end if;
      insert into private.families(owner_id,name,time_zone) values (actor,label,zone) returning * into home;
    else
      home := private.active_link(payload->>'token');
    end if;
    insert into private.family_members(user_id,family_id,visibility,share_by_default,joined_at)
      values (actor,home.id,level,sharing,case when action = 'create' then clock_timestamp() end);
    return public.family_state();
  end if;

  select f.* into home from private.families f join private.family_members m on m.family_id = f.id
    where m.user_id = actor for update of f;
  select * into me from private.family_members where family_id = home.id and user_id = actor;
  if me.id is null or (payload ? 'family_id' and payload->>'family_id' is distinct from home.id::text) then
    raise exception 'Family unavailable. Refresh and try again.';
  end if;
  if action = 'cancel' and me.joined_at is null then
    delete from private.family_members where id = me.id;
    return public.family_state();
  end if;
  if me.joined_at is null then raise exception 'Membership is pending.'; end if;

  if action in ('approve','deny','remove','grant','ungrant','transfer') then
    select * into target from private.family_members m
      where m.family_id = home.id and m.id = (payload->>'id')::uuid and m.id <> me.id;
    if not found or ((action in ('approve','deny')) <> (target.joined_at is null)) then
      raise exception 'Member or request unavailable.';
    end if;
  end if;

  if action = 'preferences' then
    if jsonb_typeof(payload->'paused') is distinct from 'boolean' then raise exception 'Choose a pause setting.'; end if;
    update private.family_members set visibility = level, share_by_default = sharing,
      paused = (payload->>'paused')::boolean where id = me.id;
    if level <> 'details' then delete from private.detail_grants where sharer = me.id; end if;
  elsif action = 'grant' then
    if me.visibility <> 'details' then raise exception 'Choose details first.'; end if;
    insert into private.detail_grants values (me.id,target.id) on conflict do nothing;
  elsif action = 'ungrant' then
    delete from private.detail_grants where sharer = me.id and viewer = target.id;
  elsif action = 'leave' then
    if actor = home.owner_id then raise exception 'Transfer ownership or dissolve the family first.'; end if;
    delete from private.family_members where id = me.id;
  elsif home.owner_id <> actor then
    raise insufficient_privilege;
  elsif action = 'rename' then
    update private.families set name = label where id = home.id;
  elsif action in ('revoke','rotate','transfer') then
    delete from private.family_members where family_id = home.id and joined_at is null;
    update private.families set
      owner_id = case when action = 'transfer' then target.user_id else actor end,
      -- 96 independent random bits, excluding UUID version/variant positions.
      token = case when action = 'rotate' then upper(left(replace(gen_random_uuid()::text,'-',''),12)
        || left(replace(gen_random_uuid()::text,'-',''),12)) end,
      expires_at = case when action = 'rotate' then clock_timestamp() + interval '168 hours' end
      where id = home.id;
  elsif action in ('approve','deny') then
    if home.expires_at is null or home.expires_at <= clock_timestamp() then raise exception 'Invite is invalid or expired.'; end if;
    if action = 'approve' then
      update private.family_members set joined_at = clock_timestamp() where id = target.id;
    else
      delete from private.family_members where id = target.id;
    end if;
  elsif action = 'remove' then
    delete from private.family_members where id = target.id;
  elsif action = 'dissolve' then
    delete from private.families where id = home.id;
  else
    raise exception 'Unknown family action.';
  end if;
  return public.family_state();
end;
$$;

-- Membership of the contributor, not the viewer's arrival, bounds sharing.
create function public.family_report(start_date date default null, end_date date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := private.family_actor();
  me private.family_members;
  zone text;
  today date;
begin
  select * into me from private.family_members where user_id = actor and joined_at is not null;
  if not found then raise insufficient_privilege; end if;
  select time_zone into zone from private.families where id = me.family_id;
  today := (statement_timestamp() at time zone zone)::date;
  if start_date is null and end_date is null then
    start_date := least(date_trunc('month',today::timestamp)::date, date_trunc('week',today::timestamp)::date);
    end_date := today;
  end if;
  if start_date is null or end_date is null or start_date < date '0001-01-01'
    or end_date > date '9999-12-31' or end_date < start_date or end_date - start_date > 365 then
    raise exception 'Choose a date range of 1 to 366 days.';
  end if;
  return (
    with sources as (
      select m.id, m.user_id, m.joined_at as since,
        private.visible_level(m,me.id) as access_level
      from private.family_members m
      where m.family_id = me.family_id and m.joined_at is not null and not m.paused
    ), defaults(id,name) as (values
      ('category_food','Food'), ('category_transport','Transport'), ('category_shopping','Shopping'),
      ('category_bills','Bills'), ('category_entertainment','Fun'), ('category_health','Health'),
      ('category_other','Other')
    ), shared as (
      -- Manual purchases represent instants. Recurrences represent scheduled
      -- calendar dates, even if the owner opens the app several days later.
      select m.id as member_id, m.access_level, e.*,
        case when e.recurring_schedule_id is null then (e.created_at at time zone zone)::date
          else e.expense_date end as family_date
      from sources m join public.expenses e on e.owner_id = m.user_id and e.family_membership_id = m.id
      where e.shared_with_family and e.deleted_at is null
        and e.server_created_at >= m.since and e.created_at >= m.since
        and e.expense_date >= (m.since at time zone 'UTC')::date - 1
    ), visible as materialized (
      select e.member_id, e.family_date as date, e.currency, e.amount_minor,
        case when e.access_level <> 'totals' then e.category_id end as category_id,
        case when e.access_level <> 'totals' then coalesce(c.name,d.name,'Other') end as name,
        case when e.access_level <> 'totals' then coalesce(c.is_default,d.id is not null) end as is_default,
        case when e.access_level = 'details' then e.id end as id,
        case when e.access_level = 'details' then e.title end as title
      from shared e
      left join public.categories c on c.owner_id = e.owner_id and c.id = e.category_id
        and e.access_level <> 'totals'
      left join defaults d on d.id = e.category_id and e.access_level <> 'totals'
      where e.family_date between start_date and least(end_date,today)
    ), totals as (
      select member_id,date,currency,sum(amount_minor) amount_minor,count(*) count
      from visible group by member_id,date,currency
    ), categories as (
      select member_id,date,currency,category_id,name,is_default,sum(amount_minor) amount_minor,count(*) count
      from visible where category_id is not null group by member_id,date,currency,category_id,name,is_default
    ), transactions as (
      select id,member_id,date,currency,amount_minor,title,category_id,name
      from visible where id is not null
    )
    select jsonb_build_object(
      'today',today, 'time_zone',zone,
      'first_date',(select min(family_date) from shared where family_date <= today),
      'totals',coalesce((select jsonb_agg(t order by t.date, t.member_id, t.currency) from totals t),'[]'),
      'categories',coalesce((select jsonb_agg(c order by c.date) from categories c),'[]'),
      'transactions',coalesce((select jsonb_agg(t order by t.date desc, t.id) from transactions t),'[]')
    )
  );
end;
$$;

revoke all on function private.create_profile_for_user(), private.touch_server_timestamp(),
  private.check_sharing(), private.reset_sharing(), private.family_actor(), private.member_name(uuid),
  private.active_link(text), private.visible_level(private.family_members,uuid)
  from public, anon, authenticated;
revoke all on function public.family_state(), public.family_preview(text), public.family_action(text,jsonb),
  public.family_report(date,date) from public, anon;
grant execute on function public.family_state(), public.family_preview(text), public.family_action(text,jsonb),
  public.family_report(date,date) to authenticated;

notify pgrst, 'reload schema';
commit;
