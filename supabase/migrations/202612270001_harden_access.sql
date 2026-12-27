-- Restrict the Data API as well as RLS. Invites and memberships are written
-- only by the owner trigger and the two authenticated invite RPCs.
revoke all on public.profiles, public.categories, public.expense_groups,
  public.group_memberships, public.recurring_schedules, public.expenses,
  public.group_invites from public, anon, authenticated;
grant select, update on public.profiles to authenticated;
grant select on public.group_memberships to authenticated;
grant select, insert, update on public.categories, public.expense_groups,
  public.recurring_schedules, public.expenses to authenticated;

drop policy "memberships_insert_manager" on public.group_memberships;
drop policy "memberships_update_manager" on public.group_memberships;
drop policy "memberships_delete_manager_or_self" on public.group_memberships;
drop policy "invites_select_manager_or_recipient" on public.group_invites;
drop policy "invites_insert_manager" on public.group_invites;
drop policy "invites_update_manager" on public.group_invites;
drop policy "invites_delete_manager" on public.group_invites;
drop policy "groups_delete_owner" on public.expense_groups;

-- Never allow a manager to transfer ownership through an update/upsert.
drop policy "groups_update_manager" on public.expense_groups;
create policy "groups_update_owner" on public.expense_groups for update to authenticated
using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- A schedule may be shared before its first expense has been generated.
create or replace function private.can_access_category(category_owner_id uuid, category_key text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select category_owner_id = (select auth.uid()) or exists (
    select 1 from public.expenses e
    where e.owner_id = category_owner_id and e.category_id = category_key
      and e.deleted_at is null and private.is_group_member(e.group_id)
  ) or exists (
    select 1 from public.recurring_schedules s
    where s.owner_id = category_owner_id and s.category_id = category_key
      and s.deleted_at is null and private.is_group_member(s.group_id)
  );
$$;

-- INSERT and UPDATE must validate the *new* group, including ON CONFLICT.
-- An occurrence must belong to the caller's schedule in the same ledger.
create function private.can_write_ledger(ledger_id text, schedule_id text default null)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select (ledger_id is null or exists (
    select 1 from public.expense_groups g where g.id = ledger_id
      and g.deleted_at is null and private.is_group_member(g.id)
  )) and (schedule_id is null or exists (
    select 1 from public.recurring_schedules s
    where s.id = schedule_id and s.owner_id = (select auth.uid())
      and s.group_id is not distinct from ledger_id
  ));
$$;
revoke all on function private.can_write_ledger(text, text) from public, anon;
grant execute on function private.can_write_ledger(text, text) to authenticated;

alter policy "recurring_insert_own" on public.recurring_schedules
with check (owner_id = (select auth.uid()) and private.can_write_ledger(group_id));
alter policy "recurring_update_own" on public.recurring_schedules
with check (owner_id = (select auth.uid()) and private.can_write_ledger(group_id));
alter policy "expenses_insert_own" on public.expenses
with check (owner_id = (select auth.uid()) and private.can_write_ledger(group_id, recurring_schedule_id));
alter policy "expenses_update_own" on public.expenses
with check (owner_id = (select auth.uid()) and private.can_write_ledger(group_id, recurring_schedule_id));

-- Keep shared records renderable by the native money and date formatters.
-- NOT VALID avoids rewriting or rejecting legacy data during upgrade.
alter table public.expenses add constraint expenses_renderable check (
  currency ~ '^[A-Z]{3}$' and char_length(title) <= 80
  and expense_date between date '0001-01-01' and date '9999-12-31'
) not valid;
alter table public.recurring_schedules add constraint schedules_renderable check (
  currency ~ '^[A-Z]{3}$' and char_length(title) <= 80
  and start_date between date '0001-01-01' and date '9999-12-31'
  and next_occurrence between date '0001-01-01' and date '9999-12-31'
  and (end_date is null or end_date between start_date and date '9999-12-31')
) not valid;

-- Check the issuer both when creating and redeeming an invitation. A removed
-- admin's outstanding token must not continue granting access.
drop function private.can_manage_group(text);
create function private.can_invite(ledger_id text, issuer uuid, requested_role text)
returns boolean
language sql stable set search_path = ''
as $$
  select exists (
    select 1 from public.expense_groups g
    join public.group_memberships m on m.group_id = g.id and m.user_id = issuer
    where g.id = ledger_id and g.deleted_at is null
      and (g.owner_id = issuer or (m.role = 'admin' and requested_role = 'member'))
  );
$$;
revoke all on function private.can_invite(text, uuid, text) from public, anon, authenticated;

create or replace function public.create_group_invite(
  target_group_id text, target_email text, invite_role text default 'member'
)
returns table(token uuid, expires_at timestamptz)
language plpgsql security definer set search_path = ''
as $$
declare
  issuer uuid := auth.uid();
  normalized_email text := lower(trim(target_email));
begin
  if issuer is null or not private.can_invite(target_group_id, issuer, invite_role) then
    raise exception 'Not authorized to issue this invitation';
  end if;
  if invite_role is null or invite_role not in ('admin', 'member') then
    raise exception 'Invite role must be admin or member';
  end if;
  if normalized_email is null or char_length(normalized_email) > 254
      or normalized_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'A valid email address is required';
  end if;

  return query
  insert into public.group_invites (group_id, email, role, created_by)
  values (target_group_id, normalized_email, invite_role, issuer)
  on conflict (group_id, email) do update
    set role = excluded.role, token = gen_random_uuid(), created_by = excluded.created_by,
        created_at = now(), expires_at = now() + interval '7 days',
        accepted_by = null, accepted_at = null
  returning group_invites.token, group_invites.expires_at;
end;
$$;

create or replace function public.accept_group_invite(invite_token uuid)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  recipient uuid := auth.uid();
  invitation public.group_invites%rowtype;
begin
  -- JWT email claims may still describe the account before an email change.
  -- Check the current, confirmed account and lock the token until consumed.
  select i.* into invitation
  from public.group_invites i
  join auth.users u on u.id = recipient
  where i.token = invite_token and i.accepted_at is null and i.expires_at > now()
    and i.created_at <= now() and i.created_at + interval '7 days' > now()
    and u.email_confirmed_at is not null and lower(u.email) = lower(i.email::text)
    and private.can_invite(i.group_id, i.created_by, i.role)
  for update of i;

  if not found then
    raise exception 'Invite invalid, expired, or not for your confirmed email';
  end if;

  -- Redemption may add a member or promote a member to admin, never demote
  -- an existing owner/admin (including an owner accepting a self-invite).
  insert into public.group_memberships as m (group_id, user_id, role)
  values (invitation.group_id, recipient, invitation.role)
  on conflict (group_id, user_id) do update set role = 'admin', updated_at = now()
    where m.role = 'member' and excluded.role = 'admin';

  update public.group_invites set accepted_by = recipient, accepted_at = now()
  where id = invitation.id;
  return invitation.group_id;
end;
$$;
