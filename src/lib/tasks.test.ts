import { describe, expect, it } from 'vitest'
import type { Task } from '../types'
import {
  ACTIVE,
  NEXT_ACTION,
  addIsoDays,
  formatTaskTime,
  isMineTask,
  isOverdue,
  mapTaskRows,
  sortByStart,
  taskImagePaths,
  taskOccursOnDate,
} from './tasks'

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: 't1',
    title: 'Task',
    description: null,
    task_date: '2026-12-14',
    end_date: '2026-12-14',
    start_time: null,
    end_time: null,
    status: 'scheduled',
    priority: 'normal',
    task_kind: 'task',
    owner_id: null,
    created_by: 'p1',
    created_at: '',
    updated_at: '',
    deleted_at: null,
    image_path: null,
    image_paths: null,
    assignees: [],
    ...overrides,
  }
}

describe('addIsoDays', () => {
  it('crosses month and year boundaries', () => {
    expect(addIsoDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addIsoDays('2026-03-01', -1)).toBe('2026-02-28')
    expect(addIsoDays('2028-02-28', 1)).toBe('2028-02-29')
  })

  it('is not shifted by daylight saving changes', () => {
    // Europe/Warsaw switches to summer time on 2026-03-29 and back on 2026-10-25.
    expect(addIsoDays('2026-03-28', 1)).toBe('2026-03-29')
    expect(addIsoDays('2026-03-29', 1)).toBe('2026-03-30')
    expect(addIsoDays('2026-10-25', 1)).toBe('2026-10-26')
  })
})

describe('taskOccursOnDate', () => {
  it('shows an all-day task only on its own day', () => {
    const item = task()
    expect(taskOccursOnDate(item, '2026-12-13')).toBe(false)
    expect(taskOccursOnDate(item, '2026-12-14')).toBe(true)
    expect(taskOccursOnDate(item, '2026-12-15')).toBe(false)
  })

  it('shows a multi-day task on every day in its range', () => {
    const item = task({ task_date: '2026-12-14', end_date: '2026-12-16' })
    expect(['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17'].map((day) => taskOccursOnDate(item, day)))
      .toEqual([false, true, true, true, false])
  })

  it('shows an overnight task on both days', () => {
    const item = task({ task_date: '2026-12-14', end_date: '2026-12-15', start_time: '22:00:00', end_time: '04:00:00' })
    expect(taskOccursOnDate(item, '2026-12-14')).toBe(true)
    expect(taskOccursOnDate(item, '2026-12-15')).toBe(true)
    expect(taskOccursOnDate(item, '2026-12-16')).toBe(false)
  })

  it('does not spill into the next day when it ends exactly at midnight', () => {
    const item = task({ task_date: '2026-12-14', end_date: '2026-12-15', start_time: '20:00:00', end_time: '00:00:00' })
    expect(taskOccursOnDate(item, '2026-12-14')).toBe(true)
    expect(taskOccursOnDate(item, '2026-12-15')).toBe(false)
  })

  it('handles the short day when clocks go forward', () => {
    const item = task({ task_date: '2026-03-29', end_date: '2026-03-29', start_time: '01:00:00', end_time: '05:00:00' })
    expect(taskOccursOnDate(item, '2026-03-28')).toBe(false)
    expect(taskOccursOnDate(item, '2026-03-29')).toBe(true)
    expect(taskOccursOnDate(item, '2026-03-30')).toBe(false)
  })
})

describe('formatTaskTime', () => {
  it('formats single-day times', () => {
    expect(formatTaskTime(task())).toBe('All day')
    expect(formatTaskTime(task({ start_time: '08:00:00' }))).toBe('08:00')
    expect(formatTaskTime(task({ start_time: '08:00:00', end_time: '10:30:00' }))).toBe('08:00–10:30')
  })

  it('describes each day of an overnight task', () => {
    const item = task({ task_date: '2026-12-14', end_date: '2026-12-15', start_time: '22:00:00', end_time: '04:00:00' })
    expect(formatTaskTime(item, '2026-12-14')).toBe('22:00 → next day')
    expect(formatTaskTime(item, '2026-12-15')).toBe('Until 04:00')
  })

  it('names the end date for tasks longer than one night', () => {
    const item = task({ task_date: '2026-12-14', end_date: '2026-12-17', start_time: '09:00:00', end_time: '12:00:00' })
    expect(formatTaskTime(item, '2026-12-14')).toBe('09:00 → Thu 17 Dec')
    expect(formatTaskTime(item, '2026-12-15')).toBe('Continues')
    expect(formatTaskTime(item, '2026-12-17')).toBe('Until 12:00')
  })
})

describe('status helpers', () => {
  it('treats completed and cancelled tasks as closed', () => {
    expect(ACTIVE(task({ status: 'scheduled' }))).toBe(true)
    expect(ACTIVE(task({ status: 'in_progress' }))).toBe(true)
    expect(ACTIVE(task({ status: 'blocked' }))).toBe(true)
    expect(ACTIVE(task({ status: 'completed' }))).toBe(false)
    expect(ACTIVE(task({ status: 'cancelled' }))).toBe(false)
  })

  it('marks open tasks whose last day has passed as overdue', () => {
    const today = '2026-12-20'
    expect(isOverdue(task({ end_date: '2026-12-19' }), today)).toBe(true)
    expect(isOverdue(task({ end_date: '2026-12-20' }), today)).toBe(false)
    expect(isOverdue(task({ end_date: '2026-12-19', status: 'completed' }), today)).toBe(false)
    // A multi-day task that started earlier but still runs today is not overdue.
    expect(isOverdue(task({ task_date: '2026-12-15', end_date: '2026-12-21' }), today)).toBe(false)
  })

  it('offers one clear next step for each status', () => {
    expect(NEXT_ACTION.scheduled?.status).toBe('in_progress')
    expect(NEXT_ACTION.blocked?.status).toBe('in_progress')
    expect(NEXT_ACTION.in_progress?.status).toBe('completed')
    expect(NEXT_ACTION.completed?.status).toBe('scheduled')
    expect(NEXT_ACTION.cancelled).toBeNull()
  })
})

describe('isMineTask', () => {
  const me = { id: 'p7', username: 'IMP-7', role: 'member' as const, active: true }

  it('matches the owner or any assignee', () => {
    expect(isMineTask(task({ owner_id: 'p7' }), 'p7')).toBe(true)
    expect(isMineTask(task({ assignees: [me] }), 'p7')).toBe(true)
    expect(isMineTask(task({ owner_id: 'p1' }), 'p7')).toBe(false)
  })

  it('never matches without a signed-in profile', () => {
    expect(isMineTask(task({ owner_id: null }), undefined)).toBe(false)
  })
})

describe('sortByStart', () => {
  it('orders by date, then time, with all-day tasks first', () => {
    const items = [
      task({ id: 'c', task_date: '2026-12-15', start_time: '08:00:00' }),
      task({ id: 'b', task_date: '2026-12-14', start_time: '09:00:00' }),
      task({ id: 'a', task_date: '2026-12-14' }),
    ]
    expect(items.sort(sortByStart).map((item) => item.id)).toEqual(['a', 'b', 'c'])
  })
})

describe('mapTaskRows and taskImagePaths', () => {
  it('flattens joined assignees and drops missing profiles', () => {
    const [row] = mapTaskRows([{ id: 't1', task_assignees: [{ profile: { id: 'p1' } }, { profile: null }] }])
    expect(row.assignees).toEqual([{ id: 'p1' }])
    expect(mapTaskRows(null)).toEqual([])
  })

  it('prefers the photo list and falls back to the legacy single photo', () => {
    expect(taskImagePaths(task({ image_paths: ['a', 'b', 'c', 'd'] }))).toEqual(['a', 'b', 'c'])
    expect(taskImagePaths(task({ image_paths: [], image_path: 'old' }))).toEqual(['old'])
    expect(taskImagePaths(null)).toEqual([])
  })
})
