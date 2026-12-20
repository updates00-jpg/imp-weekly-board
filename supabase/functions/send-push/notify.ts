// Pure logic of the send-push Edge Function: turns task history entries into
// notifications. No Deno or network APIs here, so it is unit-tested with Vitest
// (notify.test.ts) and runs unchanged in the Edge Function.

export interface ActivityRow {
  id: number
  task_id: string | null
  actor_id: string | null
  action: string
  old_data: Record<string, unknown> | null
  new_data: Record<string, unknown> | null
  created_at: string
}

export interface TaskInfo {
  id: string
  title: string
  task_date: string
  end_date: string | null
  start_time: string | null
  end_time: string | null
  status: string
  owner_id: string | null
  deleted_at: string | null
}

export interface PushMessage {
  profileId: string
  taskId: string
  title: string
  body: string
  /** Same tag = a newer notification replaces the older one on the phone. */
  tag: string
  /** Relative to the app's root. */
  url: string
}

export interface BuildInput {
  rows: ActivityRow[]
  tasks: Map<string, TaskInfo>
  /** Task id -> profile ids assigned to it (task_assignees). */
  assignees: Map<string, string[]>
  /** Profile id -> "IMP-3". */
  usernames: Map<string, string>
  now: Date
}

/** Changes older than this are never announced (e.g. after an outage). */
export const MAX_AGE_MS = 30 * 60 * 1000

const STATUS_TITLES: Record<string, string> = {
  scheduled: 'Task reopened',
  in_progress: 'Task started',
  completed: 'Task done',
  blocked: 'Task blocked',
  cancelled: 'Task cancelled',
}

// Higher wins when one save produced several entries for the same person and task.
const RANK = { assigned: 5, unassigned: 4, trashed: 4, rescheduled: 3, restored: 2, status: 1 } as const
type Kind = keyof typeof RANK

const text = (value: unknown) => (typeof value === 'string' && value ? value : null)

export function formatDay(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number)
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, month - 1, day, 12)))
    .replace(',', '')
}

/** "Thu 17 Dec, 08:00–10:00", "Thu 17 Dec, all day", "Thu 17 Dec 22:00 → Fri 18 Dec 06:00". */
export function formatWhen(entry: Pick<TaskInfo, 'task_date' | 'end_date' | 'start_time' | 'end_time'>): string {
  const start = entry.start_time?.slice(0, 5) || ''
  const end = entry.end_time?.slice(0, 5) || ''
  const endDate = entry.end_date || entry.task_date
  if (endDate === entry.task_date) {
    if (!start) return `${formatDay(entry.task_date)}, all day`
    return `${formatDay(entry.task_date)}, ${start}${end ? `–${end}` : ''}`
  }
  const from = `${formatDay(entry.task_date)}${start ? ` ${start}` : ''}`
  const to = `${formatDay(endDate)}${end ? ` ${end}` : ''}`
  return `${from} → ${to}`
}

const SCHEDULE_FIELDS = ['task_date', 'end_date', 'start_time', 'end_time'] as const

function scheduleFrom(data: Record<string, unknown>, fallback: TaskInfo) {
  return {
    task_date: text(data.task_date) || fallback.task_date,
    end_date: text(data.end_date) || fallback.end_date,
    start_time: text(data.start_time),
    end_time: text(data.end_time),
  }
}

interface Candidate {
  kind: Kind
  profileId: string
  title: string
  body: string
  at: number
}

export function buildNotifications({ rows, tasks, assignees, usernames, now }: BuildInput): PushMessage[] {
  const best = new Map<string, Candidate & { taskId: string }>()

  const offer = (taskId: string, candidate: Candidate) => {
    const key = `${candidate.profileId}|${taskId}`
    const current = best.get(key)
    if (!current || RANK[candidate.kind] > RANK[current.kind] || (RANK[candidate.kind] === RANK[current.kind] && candidate.at >= current.at)) {
      best.set(key, { ...candidate, taskId })
    }
  }

  for (const row of rows) {
    if (!row.task_id) continue
    const at = new Date(row.created_at).getTime()
    if (!Number.isFinite(at) || now.getTime() - at > MAX_AGE_MS) continue
    const task = tasks.get(row.task_id)
    if (!task) continue

    const by = row.actor_id && usernames.get(row.actor_id) ? ` · by ${usernames.get(row.actor_id)}` : ''
    const people = new Set<string>(assignees.get(task.id) || [])
    if (task.owner_id) people.add(task.owner_id)
    const recipients = (ids: Iterable<string>) => [...new Set(ids)].filter((id) => id && id !== row.actor_id)

    if (row.action === 'assigned' || row.action === 'unassigned') {
      const data = row.action === 'assigned' ? row.new_data : row.old_data
      const profileId = text(data?.profile_id)
      if (!profileId || profileId === row.actor_id) continue
      if (row.action === 'assigned') {
        // A task that is already in the trash is not worth a "new task" alert.
        if (task.deleted_at) continue
        offer(task.id, { kind: 'assigned', profileId, title: 'New task for you', body: `${task.title} · ${formatWhen(task)}${by}`, at })
      } else {
        offer(task.id, { kind: 'unassigned', profileId, title: 'Removed from task', body: `${task.title}${by}`, at })
      }
      continue
    }

    if (row.action !== 'updated' || !row.old_data || !row.new_data) continue
    const before = row.old_data
    const after = row.new_data
    const title = text(after.title) || task.title

    // Ownership can change in the same save; tell both the old and the new owner.
    const oldOwner = text(before.owner_id)
    const newOwner = text(after.owner_id)
    if (oldOwner) people.add(oldOwner)
    if (newOwner) people.add(newOwner)

    const trashedBefore = Boolean(before.deleted_at)
    const trashedAfter = Boolean(after.deleted_at)

    if (!trashedBefore && trashedAfter) {
      for (const profileId of recipients(people)) offer(task.id, { kind: 'trashed', profileId, title: 'Task moved to trash', body: `${title}${by}`, at })
      continue
    }
    if (trashedBefore && !trashedAfter) {
      for (const profileId of recipients(people)) offer(task.id, { kind: 'restored', profileId, title: 'Task restored', body: `${title} · ${formatWhen(scheduleFrom(after, task))}${by}`, at })
      continue
    }
    if (trashedAfter) continue

    const rescheduled = SCHEDULE_FIELDS.some((field) => (text(before[field]) || '') !== (text(after[field]) || ''))
    if (rescheduled) {
      for (const profileId of recipients(people)) offer(task.id, { kind: 'rescheduled', profileId, title: 'Task rescheduled', body: `${title} · now ${formatWhen(scheduleFrom(after, task))}${by}`, at })
    }

    const oldStatus = text(before.status)
    const newStatus = text(after.status)
    if (newStatus && oldStatus !== newStatus && STATUS_TITLES[newStatus]) {
      for (const profileId of recipients(people)) offer(task.id, { kind: 'status', profileId, title: STATUS_TITLES[newStatus], body: `${title}${by}`, at })
    }
  }

  return [...best.values()]
    .sort((a, b) => a.at - b.at)
    .map(({ profileId, taskId, title, body }) => ({ profileId, taskId, title, body, tag: `task-${taskId}`, url: `./?task=${taskId}` }))
}
