import { describe, expect, it } from 'vitest'
import type { ActivityEntry } from '../types'
import { buildHistory, describeUpdate, formatHistoryTime, formatWhen } from './history'

const names: Record<string, string> = { p1: 'IMP-1', p3: 'IMP-3', p4: 'IMP-4' }
const nameOf = (id: string | null | undefined) => (id && names[id]) || 'Unknown user'

const base = {
  title: 'Pump', description: null, task_date: '2026-12-14', end_date: '2026-12-14', start_time: null, end_time: null,
  status: 'scheduled', priority: 'normal', owner_id: 'p1', image_path: null, image_paths: [], deleted_at: null, updated_at: 'a',
}

let nextId = 1
function entry(action: string, at: string, extra: Partial<ActivityEntry> = {}): ActivityEntry {
  return { id: nextId++, task_id: 't1', actor_id: 'p3', action, old_data: null, new_data: null, created_at: at, ...extra }
}

describe('formatWhen', () => {
  it('describes all-day, timed and overnight ranges', () => {
    expect(formatWhen(base)).toBe('Mon 14 Dec, all day')
    expect(formatWhen({ ...base, start_time: '08:00:00', end_time: '10:00:00' })).toBe('Mon 14 Dec 08:00–10:00')
    expect(formatWhen({ ...base, end_date: '2026-12-15', start_time: '22:00:00', end_time: '04:00:00' })).toBe('Mon 14 Dec 22:00 → Tue 15 Dec 04:00')
  })
})

describe('describeUpdate', () => {
  it('names each meaningful change', () => {
    const after = { ...base, title: 'Pump line 2', status: 'completed', priority: 'high', owner_id: 'p4', description: 'Check seals', start_time: '08:00:00', updated_at: 'b' }
    expect(describeUpdate(base, after, nameOf)).toEqual([
      'Renamed to “Pump line 2”',
      'Status: Scheduled → Completed',
      'Time: all day → 08:00',
      'Responsible: IMP-1 → IMP-4',
      'Priority: Normal → High',
      'Added a description',
    ])
  })

  it('shows the full range when the date moves or the task spans days', () => {
    expect(describeUpdate(base, { ...base, task_date: '2026-12-15', end_date: '2026-12-15' }, nameOf)).toEqual(['When: Mon 14 Dec, all day → Tue 15 Dec, all day'])
    expect(describeUpdate({ ...base, start_time: '08:00:00' }, { ...base, start_time: '09:00:00', end_time: '11:00:00' }, nameOf)).toEqual(['Time: 08:00 → 09:00–11:00'])
  })

  it('ignores bookkeeping columns', () => {
    expect(describeUpdate(base, { ...base, updated_at: 'later', deleted_by: 'p1' }, nameOf)).toEqual([])
  })

  it('reports trash and restore', () => {
    expect(describeUpdate(base, { ...base, deleted_at: '2026-12-20T10:00:00Z' }, nameOf)).toEqual(['Moved to trash'])
    expect(describeUpdate({ ...base, deleted_at: '2026-12-20T10:00:00Z' }, base, nameOf)).toEqual(['Restored from trash'])
  })

  it('counts photos, including the legacy single photo column', () => {
    expect(describeUpdate(base, { ...base, image_paths: ['a', 'b'] }, nameOf)).toEqual(['Added 2 photos'])
    expect(describeUpdate({ ...base, image_path: 'old' }, { ...base, image_path: null }, nameOf)).toEqual(['Removed 1 photo'])
    expect(describeUpdate({ ...base, image_paths: ['a'] }, { ...base, image_paths: ['b'] }, nameOf)).toEqual(['Replaced photos'])
  })

  it('distinguishes adding, editing and removing a description', () => {
    expect(describeUpdate({ ...base, description: 'x' }, { ...base, description: 'y' }, nameOf)).toEqual(['Edited the description'])
    expect(describeUpdate({ ...base, description: 'x' }, { ...base, description: null }, nameOf)).toEqual(['Removed the description'])
  })
})

describe('buildHistory', () => {
  it('merges one save (task row, people, photos) into a single item', () => {
    const items = buildHistory([
      entry('created', '2026-12-20T08:00:00Z', { new_data: base }),
      entry('assigned', '2026-12-20T08:00:01Z', { new_data: { profile_id: 'p3' } }),
      entry('assigned', '2026-12-20T08:00:01Z', { new_data: { profile_id: 'p4' } }),
      entry('updated', '2026-12-20T08:00:03Z', { old_data: base, new_data: { ...base, image_paths: ['a'] } }),
    ], nameOf)
    expect(items).toHaveLength(1)
    expect(items[0].changes).toEqual(['Created the task', 'Assigned to IMP-3, IMP-4'])
  })

  it('lists separate saves newest first and keeps different people apart', () => {
    const items = buildHistory([
      entry('created', '2026-12-20T08:00:00Z', { new_data: base }),
      entry('updated', '2026-12-20T09:30:00Z', { old_data: base, new_data: { ...base, status: 'in_progress' } }),
      entry('updated', '2026-12-20T09:30:20Z', { actor_id: 'p1', old_data: { ...base, status: 'in_progress' }, new_data: { ...base, status: 'completed' } }),
    ], nameOf)
    expect(items.map((item) => [item.actorId, item.changes])).toEqual([
      ['p1', ['Status: In Progress → Completed']],
      ['p3', ['Status: Scheduled → In Progress']],
      ['p3', ['Created the task']],
    ])
  })

  it('shows people added and removed in one edit', () => {
    const items = buildHistory([
      entry('unassigned', '2026-12-20T10:00:00Z', { old_data: { profile_id: 'p4' } }),
      entry('assigned', '2026-12-20T10:00:00Z', { new_data: { profile_id: 'p1' } }),
    ], nameOf)
    expect(items[0].changes).toEqual(['Added IMP-1', 'Removed IMP-4'])
  })

  it('drops saves that changed nothing visible', () => {
    expect(buildHistory([entry('updated', '2026-12-20T10:00:00Z', { old_data: base, new_data: { ...base, updated_at: 'x' } })], nameOf)).toEqual([])
  })

  it('accepts entries in any order', () => {
    const later = entry('updated', '2026-12-20T12:00:00Z', { old_data: base, new_data: { ...base, priority: 'urgent' } })
    const earlier = entry('created', '2026-12-20T08:00:00Z', { new_data: base })
    expect(buildHistory([later, earlier], nameOf).map((item) => item.changes[0])).toEqual(['Priority: Normal → Urgent', 'Created the task'])
  })
})

describe('formatHistoryTime', () => {
  const now = new Date(2026, 11, 20, 15, 0)
  it('uses Today and Yesterday when it can', () => {
    expect(formatHistoryTime(new Date(2026, 11, 20, 9, 5).toISOString(), now)).toBe('Today 09:05')
    expect(formatHistoryTime(new Date(2026, 11, 19, 23, 50).toISOString(), now)).toBe('Yesterday 23:50')
  })
  it('falls back to the date, adding the year only when needed', () => {
    expect(formatHistoryTime(new Date(2026, 11, 18, 16, 40).toISOString(), now)).toBe('Fri 18 Dec 16:40')
    expect(formatHistoryTime(new Date(2025, 11, 31, 8, 0).toISOString(), now)).toBe('Wed 31 Dec 2025 08:00')
  })
})
