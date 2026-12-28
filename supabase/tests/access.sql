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
  ('00000000-0000-4000-8000-000000000003', 'other@example.test', now()),
  ('00000000-0000-4000-8000-000000000004', 'fourth@example.test', now()),
  ('00000000-0000-4000-8000-000000000005', 'fifth@example.test', now());

select pg_temp.require(to_regprocedure('public.accept_group_invite(uuid)') is null
  and to_regprocedure('public.create_group_invite(text,text,text)') is null, 'legacy RPCs removed');

set local role anon;
select pg_temp.expect_denied('select * from public.expenses');
select pg_temp.expect_denied('select public.accept_group_invite(null)');
select pg_temp.expect_denied('select public.create_group_invite(null)');
select pg_temp.expect_denied('select public.get_group_invite(null)');
select pg_temp.expect_denied('select public.set_group_invite_approval(null, true)');
select pg_temp.expect_denied('select public.review_group_join_request(null, null, true)');
select pg_temp.expect_denied('select public.revoke_group_invite(null)');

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

select pg_temp.expect_denied('select token from private.legacy_group_invites');
select pg_temp.expect_denied('select token from private.invite_links');
select pg_temp.expect_denied('delete from private.approval_required');
select pg_temp.expect_denied('update private.join_requests set denied = false');
select pg_temp.expect_denied('delete from private.invite_attempts');
select pg_temp.expect_denied('delete from public.group_memberships');
select pg_temp.expect_denied($q$insert into public.group_memberships(group_id, user_id, role)
  values ('test-ledger', '00000000-0000-4000-8000-000000000003', 'admin')$q$);
select pg_temp.expect_denied('update public.group_memberships set role = ''admin''');
select pg_temp.require(public.get_group_invite('test-ledger') =
  '{"requires_approval":false,"token":null,"expires_at":null,"requests":[]}'::jsonb, 'direct by default');
select set_config('test.old', public.create_group_invite('test-ledger')->>'token', true);
select set_config('test.invite', public.create_group_invite('test-ledger')->>'token', true);
select pg_temp.require(current_setting('test.invite') ~ '^[0-9A-F]{20}$', '80 bit invitation code');
select pg_temp.require((public.get_group_invite('test-ledger')->>'expires_at')::timestamptz
  between now() + interval '167 hours' and now() + interval '169 hours', 'seven days');
select pg_temp.require(current_setting('test.old') <> current_setting('test.invite'), 'rotation');
select pg_temp.require(public.accept_group_invite(current_setting('test.invite'))->>'status' =
  'already_member', 'owner redemption');
select pg_temp.require((select role = 'owner' from public.group_memberships
  where group_id = 'test-ledger' and user_id = auth.uid()), 'owner not demoted');

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000003","is_anonymous":true}';
select pg_temp.expect_denied($q$select public.accept_group_invite(current_setting('test.invite'))$q$);
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000003"}';
select pg_temp.expect_denied($q$select public.get_group_invite('test-ledger')$q$);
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

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000002"}';
select pg_temp.require(public.accept_group_invite(current_setting('test.old'))->>'status' = 'invalid', 'old link');
select pg_temp.require(public.accept_group_invite('00000000-0000-4000-8000-000000000003')->>'status'
  = 'invalid', 'legacy format');
select pg_temp.require(public.accept_group_invite(lower(left(current_setting('test.invite'), 4)) || ' - ' ||
  right(current_setting('test.invite'), 16)) = '{"status":"joined","group_id":"test-ledger"}'::jsonb, 'direct redemption');
select pg_temp.require(public.accept_group_invite(current_setting('test.invite'))->>'status' =
  'already_member', 'replay');
select pg_temp.expect_denied($q$select public.create_group_invite('test-ledger')$q$);
select pg_temp.expect_denied($q$select public.get_group_invite('test-ledger')$q$);
select pg_temp.expect_denied($q$select public.revoke_group_invite('test-ledger')$q$);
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

-- Existing admins may share but can neither grant admin nor change policy.
reset role;
update public.group_memberships set role = 'admin'
  where group_id = 'test-ledger' and user_id = auth.uid();
set local role authenticated;
select pg_temp.expect_denied($q$select public.set_group_invite_approval('test-ledger', true)$q$);
select pg_temp.require(public.get_group_invite('test-ledger')->>'token' = current_setting('test.invite'), 'admin share');
update public.expense_groups set owner_id = auth.uid() where id = 'test-ledger';
select pg_temp.require((select owner_id <> auth.uid() from public.expense_groups
  where id = 'test-ledger'), 'admin cannot take ownership');

-- The policy changes after sharing the token, before it is redeemed.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001"}';
select pg_temp.require(public.set_group_invite_approval('test-ledger', true)->>'token' =
  current_setting('test.invite'), 'approval enabled without rotation');
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000003"}';
select pg_temp.require(public.accept_group_invite(current_setting('test.invite')) =
  '{"status":"pending","group_id":"test-ledger","requester_ref":"0000000003"}'::jsonb, 'pending');
select pg_temp.require(public.accept_group_invite(current_setting('test.invite'))->>'status' = 'pending', 'repeat pending');
select pg_temp.require(not exists (select from public.expense_groups), 'pending cannot see group');
select pg_temp.require(not exists (select from public.expenses where group_id = 'test-ledger'), 'pending cannot read');
select pg_temp.expect_denied($q$update public.expenses set group_id = 'test-ledger'$q$);

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001"}';
select pg_temp.require(jsonb_array_length(public.get_group_invite('test-ledger')->'requests') = 1,
  'pending deduplicated');
select pg_temp.require(public.get_group_invite('test-ledger')#>>'{requests,0,display_name}' = 'Tallo member'
  and public.get_group_invite('test-ledger')#>>'{requests,0,requester_ref}' = '0000000003', 'private fallback');
select set_config('test.request', public.get_group_invite('test-ledger')#>>'{requests,0,request_id}', true);
insert into public.expense_groups(id, owner_id, name, color, created_at, updated_at)
  values ('other-ledger', auth.uid(), 'Other', '#123456', now(), now());
select pg_temp.expect_denied($q$select public.review_group_join_request(
  'other-ledger', current_setting('test.request')::uuid, true)$q$, 'P0001');

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000002"}';
select pg_temp.require(public.get_group_invite('test-ledger')->'requests' = '[]'::jsonb, 'owner only queue');
select pg_temp.expect_denied($q$select public.review_group_join_request(
  'test-ledger', current_setting('test.request')::uuid, true)$q$);
select pg_temp.expect_denied($q$select public.set_group_invite_approval('test-ledger', false)$q$);
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001"}';
select pg_temp.require(public.review_group_join_request('test-ledger', current_setting('test.request')::uuid,
  true)->'requests' = '[]'::jsonb, 'owner approval');
select pg_temp.expect_denied($q$select public.review_group_join_request(
  'test-ledger', current_setting('test.request')::uuid, true)$q$, 'P0001');
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000003"}';
select pg_temp.require((select role = 'member' from public.group_memberships
  where user_id = auth.uid() and group_id = 'test-ledger'), 'approval grants member only');
select pg_temp.require(exists (select from public.expenses where id = 'test-shared'), 'approved access');

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000002"}';
select set_config('test.from_admin', public.create_group_invite('test-ledger')->>'token', true);
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000004"}';
update public.profiles set display_name = 'Alice' where id = auth.uid();
select pg_temp.require(public.accept_group_invite(current_setting('test.from_admin'))->>'status' =
  'pending', 'admin regeneration cannot bypass policy');
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001"}';
select pg_temp.require(public.get_group_invite('test-ledger')#>>'{requests,0,display_name}' = 'Alice', 'name');
select set_config('test.request', public.get_group_invite('test-ledger')#>>'{requests,0,request_id}', true);
select public.review_group_join_request('test-ledger', current_setting('test.request')::uuid, false);
select pg_temp.require(public.get_group_invite('test-ledger')->'requests' = '[]'::jsonb, 'denied removed');
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000004"}';
select pg_temp.require(public.accept_group_invite(current_setting('test.from_admin'))->>'status' =
  'denied', 'denied replay');
select pg_temp.require(not exists (select from public.expense_groups), 'denied isolation');

-- Expired and removed issuers cannot admit members, even via a stale review.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000005"}';
select pg_temp.require(public.accept_group_invite(current_setting('test.from_admin'))->>'status' =
  'pending', 'second pending');
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001"}';
select set_config('test.request', public.get_group_invite('test-ledger')#>>'{requests,0,request_id}', true);
reset role;
update private.invite_links set expires_at = now() - interval '1 minute'
  where token = current_setting('test.from_admin');
set local role authenticated;
select pg_temp.expect_denied($q$select public.review_group_join_request(
  'test-ledger', current_setting('test.request')::uuid, true)$q$, 'P0001');
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000005"}';
select pg_temp.require(public.accept_group_invite(current_setting('test.from_admin'))->>'status' =
  'invalid', 'expired');
reset role;
update private.invite_links set expires_at = now() + interval '1 day'
  where token = current_setting('test.from_admin');
delete from public.group_memberships where group_id = 'test-ledger' and role = 'admin';
set local role authenticated;
select pg_temp.require(public.accept_group_invite(current_setting('test.from_admin'))->>'status' =
  'invalid', 'issuer removed');

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001"}';
select set_config('test.final', public.create_group_invite('test-ledger')->>'token', true);
select pg_temp.expect_denied($q$select public.review_group_join_request(
  'test-ledger', current_setting('test.request')::uuid, true)$q$, 'P0001');
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000005"}';
select pg_temp.require(public.accept_group_invite(current_setting('test.final'))->>'status' =
  'pending', 'new link still gated');
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001"}';
select set_config('test.request', public.get_group_invite('test-ledger')#>>'{requests,0,request_id}', true);
select pg_temp.require(public.revoke_group_invite('test-ledger') =
  '{"requires_approval":true,"token":null,"expires_at":null,"requests":[]}'::jsonb, 'revoke clears pending');
select pg_temp.expect_denied($q$select public.review_group_join_request(
  'test-ledger', current_setting('test.request')::uuid, true)$q$, 'P0001');
select public.set_group_invite_approval('test-ledger', false);
select set_config('test.direct', public.create_group_invite('test-ledger')->>'token', true);
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000005"}';
select pg_temp.require(public.accept_group_invite(current_setting('test.final'))->>'status' =
  'invalid', 'revoked');
select pg_temp.require(public.accept_group_invite(current_setting('test.direct'))->>'status' =
  'joined', 'direct after opt-out');
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000004"}';
select pg_temp.require(public.accept_group_invite(current_setting('test.direct'))->>'status' =
  'joined', 'reusable by another account');
select public.accept_group_invite('bad-code') from generate_series(1, 20);
select pg_temp.require(public.accept_group_invite(current_setting('test.direct'))->>'status' =
  'rate_limited', 'per-user attempt limit');
reset role;
update private.invite_attempts set started_at = now() - interval '2 minutes' where user_id = auth.uid();
set local role authenticated;
select pg_temp.require(public.accept_group_invite(current_setting('test.direct'))->>'status' =
  'already_member', 'budget recovers');

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001"}';
update public.expense_groups set deleted_at = now() where id = 'test-ledger';
select pg_temp.expect_denied($q$select public.create_group_invite('test-ledger')$q$);
select pg_temp.require(public.accept_group_invite(current_setting('test.direct'))->>'status' =
  'invalid', 'deleted group cannot be joined');

rollback;
