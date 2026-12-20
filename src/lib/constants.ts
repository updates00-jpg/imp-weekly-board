import type { TaskPriority, TaskStatus } from '../types'

export const USERS = Array.from({ length: 15 }, (_, index) => `IMP-${index + 1}`)

export const LEAVE_LABELS = { annual: 'Annual leave', sick: 'Sick leave', training: 'Training', other: 'Other absence' } as const

export const STATUS_LABELS: Record<TaskStatus, string> = {
  scheduled: 'Scheduled',
  in_progress: 'In Progress',
  completed: 'Completed',
  blocked: 'Blocked',
  cancelled: 'Cancelled',
}


export const PRIORITY_LABELS: Record<TaskPriority, string> = {
  low: 'Low',
  normal: 'Normal',
  high: 'High',
  urgent: 'Urgent',
}
