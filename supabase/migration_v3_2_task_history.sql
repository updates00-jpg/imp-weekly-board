-- v3.2: task history.
-- Run once in Supabase Dashboard -> SQL Editor. Safe to run again.
--
-- 1. Fix: permanently deleting a task from the trash failed, because the log
--    trigger wrote a row pointing at the task that was just deleted
--    (foreign key violation). The audit row is now kept without the link.
-- 2. Saves that change nothing are no longer logged.
-- 3. Adding or removing people on a task is logged, so the history shows it.

create or replace function public.log_task_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.activity_log(task_id, actor_id, action, new_data)
    values (new.id, auth.uid(), 'created', to_jsonb(new));
    return new;
  elsif tg_op = 'UPDATE' then
    if (to_jsonb(old) - 'updated_at') = (to_jsonb(new) - 'updated_at') then
      return new;
    end if;
    insert into public.activity_log(task_id, actor_id, action, old_data, new_data)
    values (new.id, auth.uid(), 'updated', to_jsonb(old), to_jsonb(new));
    return new;
  elsif tg_op = 'DELETE' then
    -- The task row is gone, so the log row cannot reference it; old_data keeps its id.
    insert into public.activity_log(task_id, actor_id, action, old_data)
    values (null, auth.uid(), 'deleted', to_jsonb(old));
    return old;
  end if;
  return null;
end;
$$;

create or replace function public.log_task_assignee_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.activity_log(task_id, actor_id, action, new_data)
    values (new.task_id, auth.uid(), 'assigned', jsonb_build_object('profile_id', new.profile_id));
    return new;
  elsif tg_op = 'DELETE' then
    -- Rows removed together with their task (cascade) are not worth logging.
    if exists (select 1 from public.tasks where id = old.task_id) then
      insert into public.activity_log(task_id, actor_id, action, old_data)
      values (old.task_id, auth.uid(), 'unassigned', jsonb_build_object('profile_id', old.profile_id));
    end if;
    return old;
  end if;
  return null;
end;
$$;

drop trigger if exists task_assignees_activity_log on public.task_assignees;
create trigger task_assignees_activity_log
after insert or delete on public.task_assignees
for each row execute function public.log_task_assignee_change();

create index if not exists activity_log_task_created_idx on public.activity_log(task_id, created_at desc);
