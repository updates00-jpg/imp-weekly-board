-- v3.4: push notifications.
-- Run once in Supabase Dashboard -> SQL Editor, after v3.3. Safe to run again.
--
-- 1. push_subscriptions: one row per phone/browser that turned notifications on.
--    Each user sees and manages only their own rows.
-- 2. activity_log.notified_at: the send-push Edge Function marks every history
--    entry it has handled, so each change is announced at most once.

create table if not exists public.push_subscriptions (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

create index if not exists push_subscriptions_profile_idx on public.push_subscriptions(profile_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists "Users read own push subscriptions" on public.push_subscriptions;
create policy "Users read own push subscriptions"
on public.push_subscriptions for select
to authenticated
using (profile_id = (select auth.uid()));

drop policy if exists "Users delete own push subscriptions" on public.push_subscriptions;
create policy "Users delete own push subscriptions"
on public.push_subscriptions for delete
to authenticated
using (profile_id = (select auth.uid()));

-- Saving goes through a function: when another user signed in on the same phone
-- before, the browser keeps the same endpoint and the row must move to the new user.
create or replace function public.save_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_user_agent text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and active) then
    raise exception 'Inactive user';
  end if;
  if p_endpoint !~ '^https://' or length(p_endpoint) > 2048 then
    raise exception 'Invalid push endpoint';
  end if;

  insert into public.push_subscriptions(profile_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update
    set profile_id = excluded.profile_id,
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        user_agent = excluded.user_agent,
        created_at = now();
end;
$$;

revoke all on function public.save_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;

revoke all on public.push_subscriptions from anon;
grant select, delete on public.push_subscriptions to authenticated;

alter table public.activity_log add column if not exists notified_at timestamptz;

-- Older history is never announced.
update public.activity_log set notified_at = created_at where notified_at is null;

create index if not exists activity_log_unnotified_idx on public.activity_log(id) where notified_at is null;
