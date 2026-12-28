-- Run as postgres in a disposable migrated database. Fixtures roll back.
begin;
create function pg_temp.require(ok boolean, label text) returns void
language plpgsql as $$
begin
  if ok is not true then raise exception 'Failed: %', label; end if;
end;
$$;
create function pg_temp.denied(statement text, expected text default '42501') returns void
language plpgsql as $$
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
create function pg_temp.login(account integer, anonymous boolean default false) returns void
language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub',lpad(account::text,32,'0')::uuid,'is_anonymous',anonymous
  )::text,true)::text;
$$;
create function pg_temp.act(action text, data jsonb default '{}') returns jsonb
language sql as $$ select public.family_action(action,data); $$;
create function pg_temp.member() returns uuid language sql as $$
  select (m->>'id')::uuid from jsonb_array_elements(public.family_state()#>'{family,members}') m
  where (m->>'self')::boolean;
$$;
create function pg_temp.report() returns jsonb language sql as $$
  select public.family_report(current_date - 7,current_date + 7);
$$;
create function pg_temp.apply_for_family() returns void language sql as $$
  select pg_temp.act('request',jsonb_build_object(
    'token',current_setting('test.token'),'visibility','details','share_by_default',true));
$$;
create function pg_temp.review(decision text default 'approve') returns void language sql as $$
  select pg_temp.act(decision,jsonb_build_object('id',public.family_state()#>>'{family,requests,0,id}'));
$$;
create function pg_temp.rotate() returns void language sql as $$
  select set_config('test.token',pg_temp.act('rotate')#>>'{family,invite,token}',true);
$$;
create function pg_temp.spend(key text, amount integer, category text default 'custom',
  shared boolean default true, day date default current_date, age interval default '0') returns void
language sql as $$
  insert into public.expenses(owner_id,id,amount_minor,currency,title,category_id,
    shared_with_family,family_membership_id,expense_date,created_at,updated_at)
  values (auth.uid(),key,amount,'CAD','Secret '||key,category,shared,pg_temp.member(),
    day,clock_timestamp()-age,clock_timestamp());
$$;

insert into auth.users(id,email)
  select lpad(i::text,32,'0')::uuid,'private'||i||'@example.invalid' from generate_series(1,5) i;
select pg_temp.require((select count(*) from public.profiles where display_name is null) >= 5,'no email fallback');
set local role anon;
select pg_temp.denied('select * from public.expenses');
select pg_temp.denied('select public.family_state()');
select pg_temp.denied('select public.family_action(null,null)');
select pg_temp.denied('select public.family_report(null,null)');
select pg_temp.denied('select public.family_preview(null)');
set local role authenticated;
select pg_temp.login(1,true);
select pg_temp.denied('select public.family_state()');
select pg_temp.require(not exists(select from public.profiles),'guest');
select pg_temp.login(1);
select pg_temp.denied('select * from private.family_members');
select pg_temp.denied('select private.member_name(auth.uid())');
select pg_temp.denied('select pg_temp.report()');
select pg_temp.denied('select pg_temp.act(''create'',''{"name":"A"}'')','P0001');
select pg_temp.act('create','{"name":"Home","visibility":"details","share_by_default":true}');
select set_config('test.owner',pg_temp.member()::text,true);
select pg_temp.denied('select pg_temp.act(''leave'')','P0001');
select pg_temp.denied('select pg_temp.act(''dissolve'',''{"family_id":null}'')','P0001');
select pg_temp.denied('select public.family_report(current_date-366,current_date)','P0001');
select pg_temp.rotate();
select pg_temp.require(length(current_setting('test.token')) = 24,'token');
select pg_temp.spend('before-member',1000);
insert into public.categories(owner_id,id,name,color,icon,created_at,updated_at)
  values(auth.uid(),'custom','Sushi','red','food',now(),now());
insert into public.recurring_schedules(id,owner_id,amount_minor,currency,category_id,frequency,
  start_date,next_occurrence,created_at,updated_at,shared_with_family,family_membership_id)
  values('schedule',auth.uid(),500,'CAD','custom','daily',current_date,current_date,now(),now(),true,pg_temp.member());

select pg_temp.login(2);
select pg_temp.require(public.family_preview(current_setting('test.token')) = '{"name":"Home"}','preview');
select pg_temp.apply_for_family();
select set_config('test.request',public.family_state()#>>'{pending,id}',true);
select pg_temp.require(public.family_state()->>'family' is null,'approval mandatory');
select pg_temp.denied('select pg_temp.report()');
select pg_temp.denied('select pg_temp.act(''rotate'')','P0001');
select pg_temp.denied('select pg_temp.apply_for_family()','P0001');
select pg_temp.act('cancel');
select pg_temp.apply_for_family();
select pg_temp.login(1);
select pg_temp.require(public.family_state()::text not like '%private2%', 'no email in pending');
select pg_temp.review('deny');
select pg_temp.login(2);
select pg_temp.require(public.family_state()->>'pending' is null, 'denied');
select pg_temp.apply_for_family();
select pg_temp.login(1);
select pg_temp.review();
select pg_temp.spend('visible',200);
select pg_temp.spend('old date',500,'custom',true,current_date-3);
select pg_temp.spend('offline before join',900,'custom',true,current_date,interval '1 hour');
select pg_temp.spend('unshared',2100,'custom',false);
select pg_temp.spend('deleted',400);
update public.expenses set deleted_at = now() where id = 'deleted';
update public.expenses set deleted_at = null where id = 'deleted';
select pg_temp.require((select deleted_at is not null from public.expenses where id='deleted'),'tombstone');
select pg_temp.login(2);
select set_config('test.viewer',pg_temp.member()::text,true);
select pg_temp.require(public.family_state()#>>'{family,invite}' is null
  and public.family_state()::text not like '%private1%' and (public.family_state()->>'share_by_default')::boolean,
  'member invite privacy and consent');
select pg_temp.require(not exists(select from public.categories) and not exists(select from public.expenses)
  and not exists(select from public.recurring_schedules) and (select count(*) from public.profiles)=1,'owner-only ledger');
select pg_temp.denied('delete from public.expenses');
select pg_temp.denied('select pg_temp.act(''rotate'')');
select pg_temp.denied('select pg_temp.act(''dissolve'')');
select pg_temp.denied('select pg_temp.act(''leave'',''{"family_id":"stale"}'')','P0001');
select pg_temp.denied($q$insert into public.expenses(id,owner_id,category_id,amount_minor,currency,
  recurring_schedule_id,expense_date,created_at,updated_at)
  values ('x',auth.uid(),'custom',100,'CAD','schedule',current_date,now(),now())$q$,'23503');
select pg_temp.require(pg_temp.report()#>>'{totals,0,amount_minor}'='200'
  and pg_temp.report()->'categories'='[]' and pg_temp.report()->'transactions'='[]','only approved dates, totals only');
select pg_temp.login(1);
select pg_temp.act('preferences','{"visibility":"categories","paused":false,"share_by_default":false}');
select pg_temp.login(2);
select pg_temp.require(pg_temp.report()#>>'{categories,0,name}'='Sushi'
  and pg_temp.report()->'transactions'='[]','categories without titles');
select pg_temp.login(1);
select pg_temp.act('preferences','{"visibility":"details","paused":false,"share_by_default":true}');
select pg_temp.act('grant',jsonb_build_object('id',current_setting('test.viewer')));
select pg_temp.login(2);
select pg_temp.require(pg_temp.report()#>>'{transactions,0,title}' = 'Secret visible'
  and jsonb_array_length(pg_temp.report()->'transactions')=1,'explicit grant');
select pg_temp.login(1);
select pg_temp.act('preferences','{"visibility":"details","paused":true,"share_by_default":true}');
select pg_temp.login(2);
select pg_temp.require(pg_temp.report()->'totals'='[]','pause');
select pg_temp.login(1);
select pg_temp.act('preferences','{"visibility":"details","paused":false,"share_by_default":true}');
select pg_temp.login(3);
select pg_temp.apply_for_family();
select pg_temp.login(1);
select pg_temp.review();
select pg_temp.spend('new',350);
select pg_temp.login(3);
select pg_temp.require(pg_temp.report()#>>'{totals,0,amount_minor}'='350'
  and pg_temp.report()->'transactions'='[]','new member limited to totals since join');
select pg_temp.act('leave');
select pg_temp.denied('select pg_temp.report()');

-- Returning after disconnect must never restore access to the prior window.
select pg_temp.apply_for_family();
select pg_temp.login(1);
select pg_temp.review();
select pg_temp.login(3);
select pg_temp.require(pg_temp.report()->'totals'='[]','no history on rejoin');
select pg_temp.login(1);
select pg_temp.spend('groceries',400,'category_food');
update public.categories set archived=true,deleted_at=clock_timestamp() where id='custom';
select pg_temp.login(2);
select pg_temp.require(pg_temp.report()->'categories' @> '[{"name":"Food","amount_minor":400}]'
  and pg_temp.report()->'categories' @> '[{"name":"Sushi"}]','local defaults and archived labels');
select pg_temp.spend('partner',120);
select pg_temp.login(1);
select pg_temp.require(pg_temp.report()->'totals' @> '[{"amount_minor":120}]','partner contribution');
select pg_temp.act('ungrant',jsonb_build_object('id',current_setting('test.viewer')));
select pg_temp.login(2);
select pg_temp.require(pg_temp.report()->'transactions' @> '[{"title":"Secret partner"}]'
  and jsonb_array_length(pg_temp.report()->'transactions')=1,'grant revoked');
select pg_temp.login(1);
select pg_temp.act('remove',jsonb_build_object('id',current_setting('test.viewer')));
select pg_temp.require(not (pg_temp.report()->'totals' @> '[{"amount_minor":120}]'),'removed contribution');
select pg_temp.login(2);
select pg_temp.denied('select pg_temp.report()');
select pg_temp.require((select not shared_with_family and family_membership_id is null from public.expenses where id='partner'),'preserve personal data');
select pg_temp.apply_for_family();
select pg_temp.login(1);
select pg_temp.act('revoke');
select pg_temp.login(2);
select pg_temp.denied('select pg_temp.apply_for_family()','P0001');
select pg_temp.require(public.family_state()->>'pending' is null,'revoke cancels requests');
select pg_temp.login(1);
select pg_temp.rotate();
select pg_temp.login(2);
select pg_temp.apply_for_family();
select pg_temp.login(1);
select pg_temp.review();
select pg_temp.login(2);
select pg_temp.require(pg_temp.member()::text <> current_setting('test.viewer'),'fresh membership');
select set_config('test.next_owner',pg_temp.member()::text,true);
update public.expenses set shared_with_family=true, family_membership_id=current_setting('test.viewer')::uuid where id='partner';
select pg_temp.require(not exists(select from public.expenses where shared_with_family),'stale membership upload private');
select pg_temp.login(1);
select pg_temp.act('transfer',jsonb_build_object('id',current_setting('test.next_owner')));
select pg_temp.denied('select pg_temp.act(''dissolve'')');
select pg_temp.login(2);
select pg_temp.require(public.family_state()#>>'{family,invite}' is null,'transfer clears invite');
select pg_temp.act('dissolve');
select pg_temp.denied('select pg_temp.report()');
select pg_temp.login(1);
select pg_temp.denied('select pg_temp.report()');
select pg_temp.require(not exists(select from public.expenses where shared_with_family)
  and (select not shared_with_family from public.recurring_schedules where id='schedule'),'disconnect clears schedule and purchase flags');
select pg_temp.require(exists(select from public.expenses where id='unshared'),'private purchase preserved');
rollback;
