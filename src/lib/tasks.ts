import type { Task, TaskFormData, TaskStatus } from '../types'
import { toIsoDate } from '../date'

export const ACTIVE = (task: Task) => task.status !== 'completed' && task.status !== 'cancelled'
export const isMineTask = (task: Task, profileId?: string) => Boolean(profileId) && (task.owner_id === profileId || Boolean(task.assignees?.some((item) => item.id === profileId)))
/** Still open and its last day is already in the past. */
export const isOverdue = (task: Task, todayIso: string) => ACTIVE(task) && task.end_date < todayIso
export const sortByStart = (a: Task, b: Task) => `${a.task_date} ${a.start_time || '00:00'}`.localeCompare(`${b.task_date} ${b.start_time || '00:00'}`)

export function mapTaskRows(rows: any[] | null): Task[] {
  return (rows || []).map((row: any) => ({
    ...row,
    assignees: (row.task_assignees || []).map((item: any) => item.profile).filter(Boolean),
  })) as Task[]
}

export function formatShortDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number)
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(year, month - 1, day, 12))
}

export function addIsoDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split('-').map(Number)
  return toIsoDate(new Date(year, month - 1, day + days, 12))
}

export function localTimestamp(date: string, time: string, endBoundary = false): number {
  const [year, month, day] = date.split('-').map(Number)
  const normalizedTime = time || (endBoundary ? '23:59:59' : '00:00:00')
  const [hour = 0, minute = 0, second = 0] = normalizedTime.split(':').map(Number)
  return new Date(year, month - 1, day, hour, minute, second, endBoundary && !time ? 999 : 0).getTime()
}

export function intervalFor(entry: Pick<Task, 'task_date' | 'end_date' | 'start_time' | 'end_time'> | TaskFormData) {
  const start = localTimestamp(entry.task_date, entry.start_time || '', false)
  let end = localTimestamp(entry.end_date || entry.task_date, entry.end_time || '', true)
  // A zero-length explicit interval is invalid, but keep comparisons stable while editing.
  if (end < start) end = start
  return { start, end }
}

export function taskOccursOnDate(task: Task, isoDate: string): boolean {
  const [year, month, day] = isoDate.split('-').map(Number)
  const dayStart = new Date(year, month - 1, day, 0, 0, 0, 0).getTime()
  const nextDayStart = new Date(year, month - 1, day + 1, 0, 0, 0, 0).getTime()
  const interval = intervalFor(task)
  return interval.start < nextDayStart && interval.end > dayStart
}

export function taskImagePaths(task: Pick<Task, 'image_path' | 'image_paths'> | null | undefined): string[] {
  if (!task) return []
  if (Array.isArray(task.image_paths) && task.image_paths.length) return task.image_paths.filter(Boolean).slice(0, 3)
  return task.image_path ? [task.image_path] : []
}

export function formatTaskTime(task: Task, day?: string) {
  const start = task.start_time?.slice(0, 5)
  const end = task.end_time?.slice(0, 5)
  if (!day || task.task_date === task.end_date) return start ? `${start}${end ? `–${end}` : ''}` : 'All day'
  const until = task.end_date === addIsoDays(task.task_date, 1) ? 'next day' : formatShortDate(task.end_date)
  if (day === task.task_date) return start ? `${start} → ${until}` : `Until ${formatShortDate(task.end_date)}`
  if (day === task.end_date) return end ? `Until ${end}` : 'Last day'
  return 'Continues'
}

export const NEXT_ACTION: Record<TaskStatus, { status: TaskStatus; label: string } | null> = {
  scheduled: { status: 'in_progress', label: 'Start' },
  blocked: { status: 'in_progress', label: 'Start' },
  in_progress: { status: 'completed', label: 'Done' },
  completed: { status: 'scheduled', label: 'Reopen' },
  cancelled: null,
}
