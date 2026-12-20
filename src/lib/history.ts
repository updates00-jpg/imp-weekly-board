import type { ActivityEntry, TaskPriority, TaskStatus } from '../types'
import { PRIORITY_LABELS, STATUS_LABELS } from './constants'
import { formatShortDate } from './tasks'

export interface HistoryItem {
  key: string
  actorId: string | null
  at: string
  changes: string[]
}

type Data = Record<string, unknown>
type NameOf = (profileId: string | null | undefined) => string

/** Entries by the same person this close together are one save (task row, people and photos are written separately). */
const GROUP_WINDOW_MS = 60_000

const str = (value: unknown) => (typeof value === 'string' && value !== '' ? value : null)
const time = (value: unknown) => str(value)?.slice(0, 5) || null

/** "Mon 14 Dec, all day", "Mon 14 Dec 08:00–10:00", "Mon 14 Dec 22:00 → Tue 15 Dec 04:00". */
export function formatWhen(data: Data): string {
  const startDate = str(data.task_date)
  if (!startDate) return '—'
  const endDate = str(data.end_date) || startDate
  const start = time(data.start_time)
  const end = time(data.end_time)
  if (endDate === startDate) {
    if (!start) return `${formatShortDate(startDate)}, all day`
    return `${formatShortDate(startDate)} ${start}${end ? `–${end}` : ''}`
  }
  return `${formatShortDate(startDate)}${start ? ` ${start}` : ''} → ${formatShortDate(endDate)}${end ? ` ${end}` : ''}`
}

function formatTimes(data: Data): string {
  const start = time(data.start_time)
  const end = time(data.end_time)
  return start ? `${start}${end ? `–${end}` : ''}` : 'all day'
}

function photoCount(data: Data): number {
  if (Array.isArray(data.image_paths) && data.image_paths.length) return data.image_paths.filter(Boolean).length
  return str(data.image_path) ? 1 : 0
}

const changed = (before: Data, after: Data, key: string) => JSON.stringify(before[key] ?? null) !== JSON.stringify(after[key] ?? null)

/** Human-readable lines for one update; an empty list means nothing a person would care about changed. */
export function describeUpdate(before: Data, after: Data, nameOf: NameOf): string[] {
  const lines: string[] = []

  if (changed(before, after, 'deleted_at')) {
    lines.push(after.deleted_at ? 'Moved to trash' : 'Restored from trash')
  }
  if (changed(before, after, 'title')) {
    lines.push(`Renamed to “${str(after.title) || ''}”`)
  }
  if (changed(before, after, 'status')) {
    lines.push(`Status: ${STATUS_LABELS[before.status as TaskStatus] || before.status} → ${STATUS_LABELS[after.status as TaskStatus] || after.status}`)
  }
  const datesChanged = ['task_date', 'end_date'].some((key) => changed(before, after, key))
  const timesChanged = ['start_time', 'end_time'].some((key) => changed(before, after, key))
  const singleDay = (data: Data) => (str(data.end_date) || str(data.task_date)) === str(data.task_date)
  if (!datesChanged && timesChanged && singleDay(before) && singleDay(after)) {
    lines.push(`Time: ${formatTimes(before)} → ${formatTimes(after)}`)
  } else if (datesChanged || timesChanged) {
    lines.push(`When: ${formatWhen(before)} → ${formatWhen(after)}`)
  }
  if (changed(before, after, 'owner_id')) {
    lines.push(`Responsible: ${before.owner_id ? nameOf(before.owner_id as string) : 'nobody'} → ${after.owner_id ? nameOf(after.owner_id as string) : 'nobody'}`)
  }
  if (changed(before, after, 'priority')) {
    lines.push(`Priority: ${PRIORITY_LABELS[before.priority as TaskPriority] || before.priority} → ${PRIORITY_LABELS[after.priority as TaskPriority] || after.priority}`)
  }
  if (changed(before, after, 'description')) {
    if (!str(before.description)) lines.push('Added a description')
    else if (!str(after.description)) lines.push('Removed the description')
    else lines.push('Edited the description')
  }
  const photosBefore = photoCount(before)
  const photosAfter = photoCount(after)
  if (photosBefore !== photosAfter) {
    lines.push(photosAfter > photosBefore
      ? `Added ${photosAfter - photosBefore} photo${photosAfter - photosBefore > 1 ? 's' : ''}`
      : `Removed ${photosBefore - photosAfter} photo${photosBefore - photosAfter > 1 ? 's' : ''}`)
  } else if (changed(before, after, 'image_paths')) {
    lines.push('Replaced photos')
  }
  return lines
}

interface Group {
  actorId: string | null
  first: ActivityEntry
  last: ActivityEntry
  created: boolean
  lines: string[]
  added: string[]
  removed: string[]
}

/** Turn raw log rows (any order) into grouped, readable history items, newest first. */
export function buildHistory(entries: ActivityEntry[], nameOf: NameOf): HistoryItem[] {
  const ordered = [...entries].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id)
  const groups: Group[] = []

  for (const entry of ordered) {
    const previous = groups[groups.length - 1]
    const sameSave = previous
      && previous.actorId === entry.actor_id
      && new Date(entry.created_at).getTime() - new Date(previous.last.created_at).getTime() <= GROUP_WINDOW_MS
    const group: Group = sameSave ? previous : { actorId: entry.actor_id, first: entry, last: entry, created: false, lines: [], added: [], removed: [] }
    if (!sameSave) groups.push(group)
    group.last = entry

    const person = str((entry.new_data || entry.old_data)?.profile_id)
    if (entry.action === 'created') group.created = true
    else if (entry.action === 'deleted') group.lines.push('Deleted permanently')
    else if (entry.action === 'assigned' && person) {
      if (group.removed.includes(person)) group.removed = group.removed.filter((id) => id !== person)
      else group.added.push(person)
    } else if (entry.action === 'unassigned' && person) {
      if (group.added.includes(person)) group.added = group.added.filter((id) => id !== person)
      else group.removed.push(person)
    } else if (entry.action === 'updated' && entry.old_data && entry.new_data) {
      for (const line of describeUpdate(entry.old_data, entry.new_data, nameOf)) {
        if (!group.lines.includes(line)) group.lines.push(line)
      }
    }
  }

  return groups
    .map((group) => {
      const people = (ids: string[]) => ids.map((id) => nameOf(id)).join(', ')
      const changes = [
        ...(group.created ? ['Created the task'] : []),
        ...(group.added.length ? [`${group.created ? 'Assigned to' : 'Added'} ${people(group.added)}`] : []),
        ...(group.removed.length ? [`Removed ${people(group.removed)}`] : []),
        // Edits made in the same minute as creation are part of creating it (e.g. photos uploaded after the insert).
        ...(group.created ? group.lines.filter((line) => line === 'Moved to trash' || line === 'Deleted permanently') : group.lines),
      ]
      return { key: String(group.first.id), actorId: group.actorId, at: group.last.created_at, changes }
    })
    .filter((item) => item.changes.length > 0)
    .reverse()
}

/** "Today 14:20", "Yesterday 09:05", "Fri 18 Dec 16:40", with the year only when it differs. */
export function formatHistoryTime(isoTimestamp: string, now = new Date()): string {
  const at = new Date(isoTimestamp)
  const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }).format(at)
  const dayKey = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  if (dayKey(at) === dayKey(now)) return `Today ${clock}`
  if (dayKey(at) === dayKey(yesterday)) return `Yesterday ${clock}`
  const date = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).format(at)
  const year = at.getFullYear() !== now.getFullYear() ? ` ${at.getFullYear()}` : ''
  return `${date}${year} ${clock}`
}
