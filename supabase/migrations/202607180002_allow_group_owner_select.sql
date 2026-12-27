-- Owners must be able to read an inserted group before its AFTER INSERT
-- membership trigger becomes visible to PostgREST's upsert response.
drop policy if exists "groups_select_member" on public.expense_groups;

create policy "groups_select_member" on public.expense_groups for select to authenticated
using (owner_id = (select auth.uid()) or (select private.is_group_member(id)));
