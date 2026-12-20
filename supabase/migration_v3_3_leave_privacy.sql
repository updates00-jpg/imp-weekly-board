-- v3.3: leave privacy.
-- Run once in Supabase Dashboard -> SQL Editor. Safe to run again.
--
-- Everyone can still see WHO is absent and WHEN (needed for planning), but the
-- leave type (e.g. sick leave) and the note are visible only to admins and to
-- the person on leave. Members can add and edit only their own leave.
--
-- The app reads the calendar from the `leave_calendar` view below. The table
-- itself is now readable only by admins and by the person the leave belongs to.

-- Table access ---------------------------------------------------------------
drop policy if exists "Authenticated active users read leave" on public.leave_periods;
drop policy if exists "Admins and owners read leave" on public.leave_periods;
create policy "Admins and owners read leave"
on public.leave_periods for select to authenticated
using (exists (
  select 1 from public.profiles p
  where p.id = (select auth.uid()) and p.active = true
    and (p.role = 'admin' or p.id = leave_periods.profile_id)
));

drop policy if exists "Authenticated active users create leave" on public.leave_periods;
drop policy if exists "Admins and owners create leave" on public.leave_periods;
create policy "Admins and owners create leave"
on public.leave_periods for insert to authenticated
with check (
  created_by = (select auth.uid())
  and exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.active = true
      and (p.role = 'admin' or p.id = leave_periods.profile_id)
  )
);

drop policy if exists "Authenticated active users update leave" on public.leave_periods;
drop policy if exists "Admins and owners update leave" on public.leave_periods;
create policy "Admins and owners update leave"
on public.leave_periods for update to authenticated
using (exists (
  select 1 from public.profiles p
  where p.id = (select auth.uid()) and p.active = true
    and (p.role = 'admin' or p.id = leave_periods.profile_id)
))
with check (exists (
  select 1 from public.profiles p
  where p.id = (select auth.uid()) and p.active = true
    and (p.role = 'admin' or p.id = leave_periods.profile_id)
));
-- "Admins delete leave" from v2.4 stays as it is.

-- Shared calendar ------------------------------------------------------------
-- Runs with the view owner's rights (so it can list everyone's dates) and does
-- its own filtering: nothing for inactive or signed-out users, and type/note
-- only where the reader is an admin or the person on leave.
create or replace view public.leave_calendar
with (security_invoker = false)
as
with me as (
  select p.id, p.role from public.profiles p
  where p.id = auth.uid() and p.active = true
)
select
  l.id,
  l.profile_id,
  l.start_date,
  l.end_date,
  l.created_by,
  l.created_at,
  (me.role = 'admin' or l.profile_id = me.id) as details_visible,
  case when me.role = 'admin' or l.profile_id = me.id then l.leave_type end as leave_type,
  case when me.role = 'admin' or l.profile_id = me.id then l.note end as note
from public.leave_periods l
cross join me;

revoke all on public.leave_calendar from anon, public;
grant select on public.leave_calendar to authenticated;
