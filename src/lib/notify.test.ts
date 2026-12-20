import { describe, expect, it, vi } from 'vitest'
import { buildNotifications, formatWhen, MAX_AGE_MS, type ActivityRow, type TaskInfo } from '../../supabase/functions/send-push/notify'
// push.ts talks to Supabase; the helpers tested here do not.
vi.mock('../supabase', () => ({ supabase: {} }))

import { isIos, urlBase64ToUint8Array, VAPID_PUBLIC_KEY } from './push'

const NOW = new Date('2026-12-20T12:00:00Z')
const at = (secondsAgo: number) => new Date(NOW.getTime() - secondsAgo * 1000).toISOString()

const ADMIN = 'u-admin'
const ANNA = 'u-3'
const BEN = 'u-4'

const task: TaskInfo = {
  id: 't1', title: 'Engine check', task_date: '2026-12-21', end_date: '2026-12-21',
  start_time: '08:00:00', end_time: '10:00:00', status: 'scheduled', owner_id: ANNA, deleted_at: null,
}

const usernames = new Map([[ADMIN, 'IMP-1'], [ANNA, 'IMP-3'], [BEN, 'IMP-4']])

let nextId = 1
function row(partial: Partial<ActivityRow>): ActivityRow {
  return { id: nextId++, task_id: 't1', actor_id: ADMIN, action: 'updated', old_data: null, new_data: null, created_at: at(5), ...partial }
}

function build(rows: ActivityRow[], options: { tasks?: TaskInfo[]; assignees?: string[] } = {}) {
  const tasks = new Map((options.tasks || [task]).map((item) => [item.id, item]))
  return buildNotifications({ rows, tasks, assignees: new Map([['t1', options.assignees || [ANNA, BEN]]]), usernames, now: NOW })
}

const asTask = (changes: Partial<TaskInfo> = {}) => ({ ...task, ...changes }) as unknown as Record<string, unknown>

describe('formatWhen', () => {
  it('formats single-day, all-day and overnight tasks', () => {
    expect(formatWhen(task)).toBe('Mon 21 Dec, 08:00–10:00')
    expect(formatWhen({ ...task, start_time: null, end_time: null })).toBe('Mon 21 Dec, all day')
    expect(formatWhen({ ...task, end_date: '2026-12-22', start_time: '22:00', end_time: '06:00' })).toBe('Mon 21 Dec 22:00 → Tue 22 Dec 06:00')
  })
})

describe('buildNotifications', () => {
  it('tells each new assignee, but not the person who assigned', () => {
    const messages = build([
      row({ action: 'assigned', new_data: { profile_id: ANNA } }),
      row({ action: 'assigned', new_data: { profile_id: ADMIN } }),
    ])
    expect(messages).toEqual([{
      profileId: ANNA, taskId: 't1', title: 'New task for you',
      body: 'Engine check · Mon 21 Dec, 08:00–10:00 · by IMP-1', tag: 'task-t1', url: './?task=t1',
    }])
  })

  it('announces status changes to everyone on the task except the actor', () => {
    const messages = build([row({ actor_id: BEN, old_data: asTask(), new_data: asTask({ status: 'completed' }) })])
    expect(messages.map((item) => [item.profileId, item.title, item.body])).toEqual([[ANNA, 'Task done', 'Engine check · by IMP-4']])
  })

  it('announces a new date or time with the new schedule', () => {
    const messages = build([row({ old_data: asTask(), new_data: asTask({ start_time: '09:00:00', end_time: '11:00:00' }) })])
    expect(messages).toHaveLength(2)
    expect(messages[0].title).toBe('Task rescheduled')
    expect(messages[0].body).toBe('Engine check · now Mon 21 Dec, 09:00–11:00 · by IMP-1')
  })

  it('ignores edits that change neither status nor schedule', () => {
    expect(build([row({ old_data: asTask(), new_data: asTask({ description: 'more detail' } as Partial<TaskInfo>) })])).toEqual([])
  })

  it('sends one notification per person and task for a save that wrote several rows', () => {
    const messages = build([
      row({ old_data: asTask(), new_data: asTask({ task_date: '2026-12-22', end_date: '2026-12-22', status: 'in_progress' }) }),
      row({ action: 'assigned', new_data: { profile_id: BEN } }),
    ])
    expect(messages.map((item) => [item.profileId, item.title])).toEqual([[ANNA, 'Task rescheduled'], [BEN, 'New task for you']])
  })

  it('tells removed people, and people on a trashed or restored task', () => {
    expect(build([row({ action: 'unassigned', old_data: { profile_id: BEN } })]).map((item) => [item.profileId, item.title]))
      .toEqual([[BEN, 'Removed from task']])
    expect(build([row({ old_data: asTask(), new_data: asTask({ deleted_at: at(5) }) })]).map((item) => item.title))
      .toEqual(['Task moved to trash', 'Task moved to trash'])
    expect(build([row({ old_data: asTask({ deleted_at: at(60) }), new_data: asTask() })])[0].title).toBe('Task restored')
  })

  it('skips old entries, deleted tasks and edits inside the trash', () => {
    expect(build([row({ action: 'assigned', new_data: { profile_id: ANNA }, created_at: at(MAX_AGE_MS / 1000 + 1) })])).toEqual([])
    expect(build([row({ action: 'assigned', new_data: { profile_id: ANNA } })], { tasks: [] })).toEqual([])
    expect(build([row({ task_id: null, action: 'deleted', old_data: asTask() })])).toEqual([])
    const trashed = asTask({ deleted_at: at(60) })
    expect(build([row({ old_data: trashed, new_data: { ...trashed, status: 'completed' } })])).toEqual([])
    expect(build([row({ action: 'assigned', new_data: { profile_id: ANNA } })], { tasks: [{ ...task, deleted_at: at(60) }] })).toEqual([])
  })

  it('includes the old owner when the responsible person changes', () => {
    const messages = build(
      [row({ old_data: asTask({ owner_id: BEN }), new_data: asTask({ owner_id: ANNA, task_date: '2026-12-23', end_date: '2026-12-23' }) })],
      { assignees: [ANNA] },
    )
    expect(messages.map((item) => item.profileId).sort()).toEqual([ANNA, BEN])
  })
})

describe('push helpers', () => {
  it('decodes the VAPID key to an uncompressed P-256 point', () => {
    const bytes = urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
    expect(bytes).toHaveLength(65)
    expect(bytes[0]).toBe(4)
  })

  it('recognises iPhones and iPads', () => {
    expect(isIos('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5)).toBe(true)
    expect(isIos('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe(true)
    expect(isIos('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe(false)
    expect(isIos('Mozilla/5.0 (Linux; Android 15)', 5)).toBe(false)
  })
})
