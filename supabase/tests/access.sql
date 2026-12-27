-- Run on a migrated disposable Supabase DB as postgres:
-- psql "$LOCAL_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/access.sql
begin;

create function pg_temp.require(ok boolean, label text) returns void
language plpgsql as $$
begin
  if ok is not true then raise exception 'Failed: %', label; end if;
end;
$$;

create function pg_temp.expect_denied(statement text, expected text default '42501')
returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when others then
    if sqlstate = expected then return; end if;
    raise;
  end;
  raise exception 'Unexpectedly allowed: %', statement;
end;
$$;

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-4000-8000-000000000001', 'owner@example.test', now()),
  ('00000000-0000-4000-8000-000000000002', 'member@example.test', null),
  ('00000000-0000-4000-8000-000000000003', 'other@example.test', now());

set local role anon;
select pg_temp.expect_denied('select * from public.expenses');
select pg_temp.expect_denied('select public.accept_group_invite(null)');
select pg_temp.expect_denied('select public.create_group_invite(null, null)');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001"}';
insert into public.expense_groups (id, owner_id, name, color, created_at, updated_at)
values ('test-ledger', auth.uid(), 'Test', '#123456', now(), now())
on conflict (id) do update set name = excluded.name returning id;
select pg_temp.require((select role = 'owner' from public.group_memberships
  where group_id = 'test-ledger' and user_id = auth.uid()), 'owner trigger');

insert into public.categories (id, owner_id, name, icon, color, created_at, updated_at)
values ('scheduled', auth.uid(), 'Rent', 'home', '#123456', now(), now()),
       ('private', auth.uid(), 'Private', 'home', '#123456', now(), now());
insert into public.recurring_schedules (id, owner_id, amount_minor, currency, category_id,
  group_id, frequency, start_date, next_occurrence, created_at, updated_at)
values ('test-schedule', auth.uid(), 500, 'CAD', 'scheduled', 'test-ledger',
  'weekly', current_date, current_date, now(), now());
insert into public.expenses (id, owner_id, amount_minor, currency, category_id, group_id,
  expense_date, created_at, updated_at)
values ('test-shared', auth.uid(), 500, 'CAD', 'food', 'test-ledger', current_date, now(), now()),
       ('test-personal', auth.uid(), 100, 'CAD', 'private', null, current_date, now(), now());

select pg_temp.expect_denied('select token from public.group_invites');
select pg_temp.expect_denied('update public.group_invites set accepted_at = null');
select pg_temp.expect_denied('delete from public.group_memberships');
select pg_temp.expect_denied('update public.group_memberships set role = ''admin''');
select set_config('test.old', token::text, true)
  from public.create_group_invite('test-ledger', 'member@example.test');
select set_config('test.invite', token::text, true)
  from public.create_group_invite('test-ledger', ' Member@Example.test ');
select pg_temp.require(current_setting('test.old') <> current_setting('test.invite'), 'rotation');
select public.accept_group_invite(token) from public.create_group_invite('test-ledger', 'owner@example.test');
select pg_temp.require((select role = 'owner' from public.group_memberships
  where group_id = 'test-ledger' and user_id = auth.uid()), 'owner not demoted');

-- The JWT here deliberately has the invited email, but the current account does not.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000003","email":"member@example.test"}';
select pg_temp.expect_denied($q$select public.accept_group_invite(current_setting('test.invite')::uuid)$q$, 'P0001');
select pg_temp.require(not exists (select from public.expenses), 'outsider isolation');
insert into public.expenses (id, owner_id, amount_minor, currency, category_id,
  expense_date, created_at, updated_at)
values ('other-expense', auth.uid(), 100, 'CAD', 'food', current_date, now(), now());
insert into public.recurring_schedules (id, owner_id, amount_minor, currency, category_id,
  frequency, start_date, next_occurrence, created_at, updated_at)
values ('other-schedule', auth.uid(), 100, 'CAD', 'food', 'daily', current_date, current_date, now(), now());
select pg_temp.expect_denied($q$update public.expenses set currency = 'invalid'$q$, '23514');
select pg_temp.expect_denied($q$update public.recurring_schedules set next_occurrence = 'infinity'$q$, '23514');
select pg_temp.expect_denied($q$update public.expenses set group_id = 'test-ledger'$q$);
select pg_temp.expect_denied($q$update public.recurring_schedules set group_id = 'test-ledger'$q$);
insert into public.expenses (id, owner_id, amount_minor, currency, category_id, expense_date,
  recurring_schedule_id, recurrence_occurrence_date, created_at, updated_at)
values ('other-expense', auth.uid(), 100, 'CAD', 'food', current_date, 'other-schedule',
  current_date, now(), now())
on conflict (id) do update set recurring_schedule_id = excluded.recurring_schedule_id,
  recurrence_occurrence_date = excluded.recurrence_occurrence_date;

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000002","email":"member@example.test"}';
select pg_temp.expect_denied($q$select public.accept_group_invite(current_setting('test.invite')::uuid)$q$, 'P0001');
reset role;
update auth.users set email_confirmed_at = now() where id = '00000000-0000-4000-8000-000000000002';
set local role authenticated;
select pg_temp.expect_denied($q$select public.accept_group_invite(current_setting('test.old')::uuid)$q$, 'P0001');
select pg_temp.require(public.accept_group_invite(current_setting('test.invite')::uuid) = 'test-ledger', 'redemption');
select pg_temp.expect_denied($q$select public.accept_group_invite(current_setting('test.invite')::uuid)$q$, 'P0001');
select pg_temp.expect_denied($q$select public.create_group_invite('test-ledger', 'other@example.test')$q$, 'P0001');
select pg_temp.require((select count(*) = 1 and min(id) = 'test-shared' from public.expenses), 'shared expenses only');
select pg_temp.require((select count(*) = 1 and min(id) = 'scheduled' from public.categories), 'scheduled category only');

insert into public.expenses (id, owner_id, amount_minor, currency, category_id, group_id,
  expense_date, created_at, updated_at)
values ('member-expense', auth.uid(), 100, 'CAD', 'food', 'test-ledger', current_date, now(), now());
select pg_temp.expect_denied($q$update public.expenses set recurring_schedule_id = 'test-schedule',
  recurrence_occurrence_date = current_date where id = 'member-expense'$q$);
update public.expenses set amount_minor = 200;
select pg_temp.require((select amount_minor = 500 from public.expenses where id = 'test-shared'), 'owner write isolation');
select pg_temp.require((select amount_minor = 200 from public.expenses where id = 'member-expense'), 'member update');

-- Only owners can promote admins. Admins may invite members, not transfer
-- ownership. Expired tokens and tokens from removed issuers must not work.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001"}';
select set_config('test.admin', token::text, true)
  from public.create_group_invite('test-ledger', 'member@example.test', 'admin');
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000002"}';
select public.accept_group_invite(current_setting('test.admin')::uuid);
update public.expense_groups set owner_id = auth.uid() where id = 'test-ledger';
select pg_temp.require((select owner_id <> auth.uid() from public.expense_groups
  where id = 'test-ledger'), 'admin cannot take ownership');
select pg_temp.expect_denied($q$select public.create_group_invite('test-ledger', 'other@example.test', 'admin')$q$, 'P0001');
select set_config('test.from_admin', token::text, true)
  from public.create_group_invite('test-ledger', 'other@example.test');
reset role;
update public.group_invites set expires_at = now() - interval '1 minute'
  where token = current_setting('test.from_admin')::uuid;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000003"}';
select pg_temp.expect_denied($q$select public.accept_group_invite(current_setting('test.from_admin')::uuid)$q$, 'P0001');
reset role;
update public.group_invites set expires_at = now() + interval '1 day'
  where token = current_setting('test.from_admin')::uuid;
delete from public.group_memberships where group_id = 'test-ledger' and role = 'admin';
set local role authenticated;
select pg_temp.expect_denied($q$select public.accept_group_invite(current_setting('test.from_admin')::uuid)$q$, 'P0001');

rollback;
