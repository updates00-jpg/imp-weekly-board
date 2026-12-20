import { Check, ChevronRight, UsersRound, ArchiveRestore } from 'lucide-react'
import { formatShortDate } from '../lib/tasks'
import type { LeavePeriod, Profile, Shift, Task } from '../types'

export function TodaySummary({ openToday, overdue, doneToday, next, todayIso, onOpenMine, onOpenTask }: {
  openToday: number
  overdue: number
  doneToday: number
  next: Task | null
  todayIso: string
  onOpenMine: () => void
  onOpenTask: (task: Task) => void
}) {
  const nextWhen = next
    ? `${next.task_date <= todayIso ? 'Today' : formatShortDate(next.task_date)}${next.start_time ? ` · ${next.start_time.slice(0, 5)}` : ''}`
    : ''
  return (
    <section className="today-summary" aria-label="My day">
      <div className="summary-stats">
        <button type="button" onClick={onOpenMine}><strong>{openToday}</strong><span>To do today</span></button>
        <button type="button" className={overdue ? 'is-warning' : ''} onClick={onOpenMine}><strong>{overdue}</strong><span>Overdue</span></button>
        <button type="button" onClick={onOpenMine}><strong>{doneToday}</strong><span>Done today</span></button>
      </div>
      {next ? (
        <button type="button" className="summary-next" onClick={() => onOpenTask(next)}>
          <span className="summary-next-label">Next</span>
          <span className="summary-next-title">{next.title}</span>
          <span className="summary-next-when">{nextWhen}</span>
          <ChevronRight size={18} />
        </button>
      ) : (
        <div className="summary-next is-clear"><Check size={16} /> You have no open tasks.</div>
      )}
    </section>
  )
}

export function TeamStrip({ day, onOpen }: {
  day: { duty: Shift[]; standby: Shift[]; leave: LeavePeriod[]; present: number }
  onOpen: () => void
}) {
  const names = (items: { profile?: Profile | null }[]) => items.map((item) => item.profile?.username).filter(Boolean).join(', ')
  return (
    <button type="button" className="team-strip" onClick={onOpen} aria-label="Open team planning board">
      <span className="team-strip-item"><i className="tag tag-duty">D</i>{names(day.duty) || '—'}</span>
      <span className="team-strip-item"><i className="tag tag-standby">SB</i>{names(day.standby) || '—'}</span>
      <span className="team-strip-item"><i className="tag tag-leave">L</i>{names(day.leave) || '—'}</span>
      <span className="team-strip-present"><UsersRound size={15} />{day.present}</span>
      <ChevronRight size={17} />
    </button>
  )
}

export function AdminSummary({ stats, archivedCount, onOpenArchive }: {
  stats: { active: number; overdue: number; thisWeek: number }
  archivedCount: number
  onOpenArchive: () => void
}) {
  return (
    <section className="admin-summary" aria-label="Administrator summary">
      <div><strong>{stats.thisWeek}</strong><span>Open this week</span></div>
      <div><strong>{stats.active}</strong><span>Open total</span></div>
      <div className={stats.overdue ? 'is-warning' : ''}><strong>{stats.overdue}</strong><span>Overdue</span></div>
      <button type="button" onClick={onOpenArchive}><ArchiveRestore size={17} /><span>Trash{archivedCount ? ` (${archivedCount})` : ''}</span></button>
    </section>
  )
}
