import { supabase } from '../supabase'
import { mapTaskRows } from '../lib/tasks'
import type { ActivityEntry, LeavePeriod, Profile, Shift, Task } from '../types'

const PROFILE_COLUMNS = 'id, username, role, active'
const TASK_SELECT = `
  *,
  owner:profiles!tasks_owner_id_fkey(${PROFILE_COLUMNS}),
  task_assignees(profile:profiles(${PROFILE_COLUMNS}))
`

export async function fetchProfiles(): Promise<Profile[]> {
  const { data, error } = await supabase.from('profiles').select(PROFILE_COLUMNS).eq('active', true).order('username')
  if (error) throw error
  return (data || []) as Profile[]
}

export async function fetchProfile(id: string): Promise<Profile> {
  const { data, error } = await supabase.from('profiles').select(PROFILE_COLUMNS).eq('id', id).single()
  if (error) throw error
  return data as Profile
}

/**
 * The single source of tasks for every view: all open tasks (whatever their date,
 * so nothing overdue is ever hidden) plus any task that ends on or after `fromIso`
 * (so finished work stays visible in the weeks being looked at).
 */
export async function fetchTasks(fromIso: string): Promise<Task[]> {
  const { data, error } = await supabase
    .from('tasks')
    .select(TASK_SELECT)
    .is('deleted_at', null)
    .or(`end_date.gte.${fromIso},status.in.(scheduled,in_progress,blocked)`)
    .order('task_date')
    .order('start_time', { nullsFirst: true })
  if (error) throw error
  return mapTaskRows(data)
}

export async function fetchArchivedTasks(): Promise<Task[]> {
  const { data, error } = await supabase
    .from('tasks')
    .select(TASK_SELECT)
    .not('deleted_at', 'is', null)
    .order('deleted_at', { ascending: false })
  if (error) throw error
  return mapTaskRows(data)
}

/** Shifts starting in [fromIso, toIso]. Callers pass the day before the week so an overnight shift into Monday is included. */
export async function fetchShifts(fromIso: string, toIso: string): Promise<Shift[]> {
  const { data, error } = await supabase
    .from('shifts')
    .select(`*, profile:profiles!shifts_profile_id_fkey(${PROFILE_COLUMNS})`)
    .gte('start_date', fromIso)
    .lte('start_date', toIso)
    .order('start_date')
    .order('start_time')
  if (error) throw error
  return (data || []) as Shift[]
}

/**
 * Every leave record (the Leave tab lists past ones too; day and week views filter locally).
 * Read from the `leave_calendar` view, which hides type and note from people who may not
 * see them. Until migration v3.3 has been run the view does not exist, so fall back to the
 * table to keep the app working during the rollout.
 */
export async function fetchLeavePeriods(): Promise<LeavePeriod[]> {
  const { data, error } = await supabase.from('leave_calendar').select('*').order('start_date')
  if (!error) return (data || []) as LeavePeriod[]
  const viewMissing = error.code === 'PGRST205' || error.code === '42P01' || /leave_calendar/.test(error.message || '')
  if (!viewMissing) throw error
  const fallback = await supabase
    .from('leave_periods')
    .select(`*, profile:profiles!leave_periods_profile_id_fkey(${PROFILE_COLUMNS})`)
    .order('start_date')
  if (fallback.error) throw fallback.error
  return (fallback.data || []) as LeavePeriod[]
}

/** The most recent log rows for one task; readable by every active user. */
export async function fetchTaskHistory(taskId: string, limit = 100): Promise<ActivityEntry[]> {
  const { data, error } = await supabase
    .from('activity_log')
    .select('id, task_id, actor_id, action, old_data, new_data, created_at')
    .eq('task_id', taskId)
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw error
  return (data || []) as ActivityEntry[]
}
