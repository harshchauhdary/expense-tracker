-- Retire both old entry points. Never turn a private invitation (including
-- a former admin invitation) into a reusable bearer credential.
drop function public.create_group_invite(text, text, text);
drop function public.accept_group_invite(uuid);
alter table public.group_invites set schema private;
alter table private.group_invites rename to legacy_group_invites;

-- This setting belongs to the group, not to the issuer or link. Keep it
-- separate from offline ledger upserts and preserve it across rotations.
create table private.approval_required (
  group_id text primary key references public.expense_groups(id) on delete cascade
);

create table private.invite_links (
  group_id text primary key references public.expense_groups(id) on delete cascade,
  -- 80 random bits, omitting both UUIDv4 version and variant fields.
  token text not null unique default upper(
    left(replace(gen_random_uuid()::text, '-', ''), 12) || right(gen_random_uuid()::text, 8)
  ),
  created_by uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null default (clock_timestamp() + interval '168 hours')
);

create table private.join_requests (
  id uuid primary key default gen_random_uuid(),
  group_id text not null references private.invite_links(group_id) on delete cascade,
  requester uuid not null references auth.users(id) on delete cascade,
  requested_at timestamptz not null default clock_timestamp(),
  denied boolean not null default false,
  unique(group_id, requester)
);

create table private.invite_attempts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  started_at timestamptz not null default clock_timestamp(),
  attempts integer not null default 1
);

alter table private.approval_required enable row level security;
alter table private.invite_links enable row level security;
alter table private.join_requests enable row level security;
alter table private.invite_attempts enable row level security;
revoke all on private.approval_required, private.invite_links, private.join_requests,
  private.invite_attempts, private.legacy_group_invites from public, anon, authenticated;

create function private.invite_actor() returns uuid
language plpgsql stable set search_path = '' as $$
begin
  if auth.uid() is null or auth.jwt()->>'is_anonymous' = 'true' then
    raise insufficient_privilege;
  end if;
  return auth.uid();
end;
$$;

-- Serialize policy changes, link rotation, reviews and redemption per ledger.
create function private.check_invite_manager(ledger text, owner_only boolean)
returns void language plpgsql set search_path = '' as $$
declare
  actor uuid := private.invite_actor();
begin
  perform 1 from public.expense_groups g
  where g.id = ledger and g.deleted_at is null
    and (g.owner_id = actor or (not owner_only and private.can_invite(ledger, actor, 'member')))
  for update;
  if not found then raise insufficient_privilege; end if;
end;
$$;

create function private.active_invite(ledger text) returns private.invite_links
language sql set search_path = '' as $$
  select l.* from private.invite_links l
  where l.group_id = ledger and l.expires_at > clock_timestamp()
    and private.can_invite(ledger, l.created_by, 'member');
$$;

create function private.invite_state(ledger text) returns jsonb
language plpgsql set search_path = '' as $$
declare
  link private.invite_links := private.active_invite(ledger);
  pending jsonb;
begin
  if link.token is not null and exists (
    select from public.expense_groups where id = ledger and owner_id = auth.uid()
  ) then
    select jsonb_agg(jsonb_build_object(
      'request_id', r.id, 'requested_at', r.requested_at,
      'requester_ref', upper(right(r.requester::text, 10)),
      -- Legacy profiles may have been seeded with the email's local part.
      'display_name', coalesce(case when p.display_name !~ '@'
        and lower(trim(p.display_name)) is distinct from lower(split_part(u.email, '@', 1))
        then nullif(left(trim(p.display_name), 60), '') end, 'Tallo member')
    ) order by r.requested_at)
    into pending from private.join_requests r
    join auth.users u on u.id = r.requester
    left join public.profiles p on p.id = r.requester
    where r.group_id = ledger and not r.denied;
  end if;
  return jsonb_build_object(
    'requires_approval', exists (select from private.approval_required where group_id = ledger),
    'token', link.token, 'expires_at', link.expires_at, 'requests', coalesce(pending, '[]')
  );
end;
$$;

create function public.get_group_invite(target_group_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_invite_manager(target_group_id, false);
  return private.invite_state(target_group_id);
end;
$$;

create function public.create_group_invite(target_group_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_invite_manager(target_group_id, false);
  -- Deleting the old link also cancels its outstanding requests.
  delete from private.invite_links where group_id = target_group_id;
  insert into private.invite_links(group_id, created_by) values (target_group_id, auth.uid());
  return private.invite_state(target_group_id);
end;
$$;

create function public.revoke_group_invite(target_group_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_invite_manager(target_group_id, false);
  delete from private.invite_links where group_id = target_group_id;
  return private.invite_state(target_group_id);
end;
$$;

create function public.set_group_invite_approval(target_group_id text, require_approval boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_invite_manager(target_group_id, true);
  if require_approval then
    insert into private.approval_required values (target_group_id) on conflict do nothing;
  elsif not require_approval then
    delete from private.approval_required where group_id = target_group_id;
  else
    raise exception 'Approval setting required';
  end if;
  return private.invite_state(target_group_id);
end;
$$;

create function public.review_group_join_request(target_group_id text, request_id uuid, approve boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  applicant uuid;
begin
  perform private.check_invite_manager(target_group_id, true);
  select r.requester into applicant from private.join_requests r
    where r.id = request_id and r.group_id = target_group_id and not r.denied
      and (private.active_invite(target_group_id)).token is not null
    for update;
  if not found or approve is null then raise exception 'Request unavailable'; end if;
  if approve then
    insert into public.group_memberships(group_id, user_id, role)
      values (target_group_id, applicant, 'member') on conflict do nothing;
    delete from private.join_requests where id = request_id;
  else
    update private.join_requests set denied = true where id = request_id;
  end if;
  return private.invite_state(target_group_id);
end;
$$;

create function public.accept_group_invite(invite_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  recipient uuid := private.invite_actor();
  code text := upper(regexp_replace(invite_token, '[-[:space:]]', '', 'g'));
  ledger text;
  blocked boolean;
begin
  -- Return invalid results instead of raising: exceptions roll back counters.
  insert into private.invite_attempts as a(user_id) values (recipient)
  on conflict (user_id) do update set
    attempts = case when a.started_at < clock_timestamp() - interval '1 minute'
      then 1 else a.attempts + 1 end,
    started_at = case when a.started_at < clock_timestamp() - interval '1 minute'
      then clock_timestamp() else a.started_at end
  where a.attempts < 20 or a.started_at < clock_timestamp() - interval '1 minute';
  if not found then return jsonb_build_object('status', 'rate_limited', 'group_id', null); end if;

  -- Recheck the link and policy *after* taking the same lock as managers.
  select g.id into ledger from public.expense_groups g
    join private.invite_links l on l.group_id = g.id
    where l.token = code and g.deleted_at is null for update of g;
  if not found or (private.active_invite(ledger)).token is distinct from code then
    return jsonb_build_object('status', 'invalid', 'group_id', null);
  end if;
  if private.is_group_member(ledger) then
    return jsonb_build_object('status', 'already_member', 'group_id', ledger);
  end if;
  select denied into blocked from private.join_requests where group_id = ledger and requester = recipient;
  if blocked then
    return jsonb_build_object('status', 'denied', 'group_id', ledger);
  end if;
  if exists (select from private.approval_required where group_id = ledger) then
    insert into private.join_requests(group_id, requester) values (ledger, recipient)
      on conflict do nothing;
    return jsonb_build_object('status', 'pending', 'group_id', ledger,
      'requester_ref', upper(right(recipient::text, 10)));
  end if;
  insert into public.group_memberships(group_id, user_id, role)
    values (ledger, recipient, 'member') on conflict do nothing;
  delete from private.join_requests where group_id = ledger and requester = recipient;
  return jsonb_build_object('status', 'joined', 'group_id', ledger);
end;
$$;

revoke all on function private.invite_actor(), private.check_invite_manager(text, boolean),
  private.active_invite(text), private.invite_state(text) from public, anon, authenticated;
revoke all on function public.get_group_invite(text), public.create_group_invite(text),
  public.revoke_group_invite(text), public.set_group_invite_approval(text, boolean),
  public.review_group_join_request(text, uuid, boolean), public.accept_group_invite(text)
  from public, anon;
grant execute on function public.get_group_invite(text), public.create_group_invite(text),
  public.revoke_group_invite(text), public.set_group_invite_approval(text, boolean),
  public.review_group_join_request(text, uuid, boolean), public.accept_group_invite(text)
  to authenticated;
