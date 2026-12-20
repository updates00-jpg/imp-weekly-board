import { Check, ChevronRight, Clock3, ArchiveRestore, UserRound } from 'lucide-react'
import { PRIORITY_LABELS, STATUS_LABELS } from '../lib/constants'
import { NEXT_ACTION, formatShortDate, formatTaskTime, isOverdue, taskImagePaths } from '../lib/tasks'
import type { Task, TaskStatus } from '../types'
import { TaskPhotoGallery } from './Photos'

export function TaskList({
  tasks,
  compact = false,
  selectedDate,
  showDate = false,
  todayIso,
  onEdit,
  onStatus,
}: {
  tasks: Task[]
  compact?: boolean
  selectedDate?: string
  showDate?: boolean
  todayIso: string
  onEdit: (task: Task) => void
  onStatus: (task: Task, status: TaskStatus) => void
}) {
  return (
    <div className={`task-list ${compact ? 'is-compact' : ''}`}>
      {tasks.map((task) => {
        const action = NEXT_ACTION[task.status]
        const overdue = isOverdue(task, todayIso)
        const photos = taskImagePaths(task)
        const people = task.assignees?.length ? task.assignees : task.owner ? [task.owner] : []
        const when = showDate
          ? `${formatShortDate(task.task_date)}${task.end_date !== task.task_date ? ` → ${formatShortDate(task.end_date)}` : ''}${task.start_time ? ` · ${task.start_time.slice(0, 5)}` : ''}`
          : formatTaskTime(task, selectedDate)
        return (
          <article className={`task-card status-${task.status} ${overdue ? 'is-overdue' : ''}`} key={task.id}>
            <button className="task-main" onClick={() => onEdit(task)} aria-label={`Open ${task.title}`}>
              <div className="task-topline">
                <span className="time"><Clock3 size={13} />{when}</span>
                {task.status !== 'scheduled' && <span className={`status-badge badge-${task.status}`}>{STATUS_LABELS[task.status]}</span>}
                {(task.priority === 'high' || task.priority === 'urgent') && <span className={`priority priority-${task.priority}`}>{PRIORITY_LABELS[task.priority]}</span>}
              </div>
              <h3>{task.title}</h3>
              {!compact && task.description && <p>{task.description}</p>}
              {photos.length > 0 && <TaskPhotoGallery paths={photos} compact={compact} />}
              <div className="task-meta">
                <UserRound size={13} />
                <span>{people.map((item) => item.username).join(', ') || 'Unassigned'}</span>
              </div>
            </button>
            {action && (
              <button className={`task-action action-${action.status}`} onClick={() => onStatus(task, action.status)} aria-label={`${action.label}: ${task.title}`}>
                {action.status === 'completed' ? <Check size={18} /> : action.status === 'in_progress' ? <ChevronRight size={18} /> : <ArchiveRestore size={16} />}
                <span>{action.label}</span>
              </button>
            )}
          </article>
        )
      })}
    </div>
  )
}
