import { useEffect, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Clock3, Plus, Pencil, Trash2, X } from 'lucide-react'
import { addDays, formatLongDay, isSameDay, toIsoDate } from '../date'
import { STATUS_LABELS } from '../lib/constants'
import { leaveLabel } from '../lib/leave'
import { formatShortDate, formatTaskTime, taskOccursOnDate } from '../lib/tasks'
import type { LeavePeriod, Profile, Shift, Task } from '../types'
import { Modal } from './ui'

export type BoardCell = { profile: Profile; date: Date; tasks: Task[]; shifts: Shift[]; leave: LeavePeriod | null }

export function PlanningBoard({
  profiles,
  tasks,
  leaves,
  shifts,
  weekStart,
  onAssign,
  onAddShift,
  onEditShift,
  onDeleteShift,
  onEdit,
}: {
  profiles: Profile[]
  tasks: Task[]
  leaves: LeavePeriod[]
  shifts: Shift[]
  weekStart: Date
  onAssign: (profile: Profile, date: Date) => void
  onAddShift: (profile: Profile, date: Date) => void
  onEditShift: (shift: Shift) => void
  onDeleteShift: (shift: Shift) => Promise<boolean>
  onEdit: (task: Task) => void
}) {
  const [selected, setSelected] = useState<BoardCell | null>(null)
  const [boardMode, setBoardMode] = useState<'week' | 'day'>('week')
  const days = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index))
  const todayIso = toIsoDate(new Date())
  const todayIndex = days.findIndex((date) => toIsoDate(date) === todayIso)
  const [focusDayIndex, setFocusDayIndex] = useState(todayIndex >= 0 ? todayIndex : 0)
  const orderedProfiles = [...profiles].sort((a, b) => Number(a.username.split('-')[1]) - Number(b.username.split('-')[1]))

  useEffect(() => {
    const index = days.findIndex((date) => toIsoDate(date) === toIsoDate(new Date()))
    setFocusDayIndex(index >= 0 ? index : 0)
  }, [toIsoDate(weekStart)])

  function belongsTo(task: Task, profileId: string) {
    return task.owner_id === profileId || Boolean(task.assignees?.some((item) => item.id === profileId))
  }

  function cellFor(person: Profile, date: Date): BoardCell {
    const iso = toIsoDate(date)
    return {
      profile: person,
      date,
      tasks: tasks.filter((task) => belongsTo(task, person.id) && (task.task_kind || 'task') === 'task' && taskOccursOnDate(task, iso) && !['cancelled'].includes(task.status)),
      shifts: shifts.filter((shift) => shift.profile_id === person.id && shift.start_date === iso),
      leave: leaves.find((leave) => leave.profile_id === person.id && leave.start_date <= iso && leave.end_date >= iso) || null,
    }
  }

  function activeTaskCount(cell: BoardCell) {
    return cell.tasks.filter((task) => task.status !== 'completed' && task.status !== 'cancelled').length
  }

  function cellClass(cell: BoardCell) {
    const count = activeTaskCount(cell)
    if (cell.leave) return 'board-cell is-leave'
    if (count >= 5) return 'board-cell load-high'
    if (count >= 3) return 'board-cell load-medium'
    if (count >= 1) return 'board-cell load-low'
    return 'board-cell is-free'
  }

  function CellContent({ cell }: { cell: BoardCell }) {
    const shift = cell.shifts[0]
    const active = activeTaskCount(cell)
    const done = cell.tasks.length - active
    if (cell.leave) return <span className="board-icons"><i className="tag tag-leave">L</i></span>
    return <span className="board-icons">
      {shift && <i className={`tag tag-${shift.shift_type}`}>{shift.shift_type === 'duty' ? 'D' : 'SB'}</i>}
      {active > 0 && <i className="task-count">{active}</i>}
      {active === 0 && done > 0 && <i className="task-count is-done"><Check size={11} /></i>}
    </span>
  }

  function weeklyCount(person: Profile) {
    return new Set(days.flatMap((date) => cellFor(person, date).tasks.map((task) => task.id))).size
  }

  function openDay(index: number) {
    setFocusDayIndex(index)
    setBoardMode('day')
  }

  const focusedDate = days[focusDayIndex]
  const focusedCells = orderedProfiles.map((person) => cellFor(person, focusedDate))

  return <section className="planning-board" aria-label="Weekly planning board">
    <div className="board-toolbar">
      <div className="board-mode-switch" aria-label="Board view">
        <button type="button" className={boardMode === 'week' ? 'active' : ''} onClick={() => setBoardMode('week')}>Week</button>
        <button type="button" className={boardMode === 'day' ? 'active' : ''} onClick={() => setBoardMode('day')}>Day Focus</button>
      </div>
      {boardMode === 'day' && <button type="button" className="board-back-week" onClick={() => setBoardMode('week')}><ChevronLeft size={16} /> Week</button>}
    </div>

    <div className="board-legend" aria-label="Board legend">
      <span><i className="tag tag-duty">D</i> Duty</span>
      <span><i className="tag tag-standby">SB</i> Stand By</span>
      <span><i className="tag tag-leave">L</i> Leave</span>
      <span><i className="task-count">2</i> Open tasks</span>
      <span><i className="legend-empty" /> Free</span>
    </div>

    {boardMode === 'week' ? <>
      <p className="board-help">Tap a cell to see details or assign work. Tap a day for the list view.</p>
      <div className="board-week-wrap">
        <div className="board-grid board-grid-compact" style={{ gridTemplateColumns: `66px repeat(7, minmax(0, 1fr))` }}>
          <div className="board-corner">IMP</div>
          {days.map((date, index) => <button type="button" className={`board-day ${isSameDay(date, new Date()) ? 'is-today' : ''}`} key={toIsoDate(date)} onClick={() => openDay(index)}>
            <strong>{date.toLocaleDateString('en-GB', { weekday: 'narrow' })}</strong><small>{date.getDate()}</small>
          </button>)}
          {orderedProfiles.map((person, rowIndex) => {
            const cells = days.map((date) => cellFor(person, date))
            return <div className="board-row-contents" key={person.id} style={{ display: 'contents' }}>
              <div className={`board-person ${rowIndex % 2 ? 'is-alt' : ''}`}><span>{person.username}</span><small>{weeklyCount(person)}</small></div>
              {cells.map((cell) => <button type="button" className={`${cellClass(cell)} ${rowIndex % 2 ? 'is-alt-row' : ''} ${isSameDay(cell.date, new Date()) ? 'is-today-col' : ''}`} key={`${person.id}-${toIsoDate(cell.date)}`} onClick={() => setSelected(cell)} aria-label={`Open ${person.username}, ${formatLongDay(cell.date)}`}><CellContent cell={cell} /></button>)}
            </div>
          })}
        </div>
      </div>
    </> : <>
      <div className="board-day-picker" aria-label="Select day">
        {days.map((date, index) => <button type="button" className={`${focusDayIndex === index ? 'active' : ''} ${isSameDay(date, new Date()) ? 'is-today' : ''}`} key={toIsoDate(date)} onClick={() => setFocusDayIndex(index)}>
          <span>{date.toLocaleDateString('en-GB', { weekday: 'short' })}</span><strong>{date.getDate()}</strong>
        </button>)}
      </div>
      <div className="board-focus-heading"><div><span>DAY FOCUS</span><h3>{formatLongDay(focusedDate)}</h3></div><small>Tap a person to assign or review</small></div>
      <div className="board-focus-list">
        {focusedCells.map((cell) => {
          const shift = cell.shifts[0]
          const count = activeTaskCount(cell)
          return <button type="button" key={cell.profile.id} className={`board-focus-row ${cell.leave ? 'is-leave' : count === 0 && !shift ? 'is-free' : ''}`} onClick={() => setSelected(cell)}>
            <strong>{cell.profile.username}</strong>
            <span className="board-focus-status">
              {cell.leave ? <><i className="tag tag-leave">L</i> {leaveLabel(cell.leave)}</>
                : shift ? <><i className={`tag tag-${shift.shift_type}`}>{shift.shift_type === 'duty' ? 'D' : 'SB'}</i> {shift.shift_type === 'duty' ? 'Duty' : 'Stand By'}</>
                : count === 0 ? <span className="muted">Free</span> : null}
            </span>
            <span className="board-focus-count">{count ? `${count} open` : ''}</span>
            <ChevronRight size={18} />
          </button>
        })}
      </div>
    </>}

    {selected && <Modal onClose={() => setSelected(null)} dismissOnBackdrop>
      <section className="task-modal board-detail-modal" role="dialog" aria-modal="true" aria-label={`${selected.profile.username}, ${formatLongDay(selected.date)}`}>
        <header><div><h2>{selected.profile.username}</h2><p>{formatLongDay(selected.date)}</p></div><button type="button" onClick={() => setSelected(null)} aria-label="Close"><X /></button></header>
        {selected.leave && <div className="board-detail-status leave-status"><i className="tag tag-leave">L</i> {leaveLabel(selected.leave)} · {formatShortDate(selected.leave.start_date)} → {formatShortDate(selected.leave.end_date)}</div>}
        {selected.shifts.map((shift) => <div className="shift-detail shift-detail-managed" key={shift.id}>
          <i className={`tag tag-${shift.shift_type}`}>{shift.shift_type === 'duty' ? 'D' : 'SB'}</i>
          <div><strong>{shift.shift_type === 'duty' ? 'Duty' : 'Stand By'}</strong><small>{formatShortDate(shift.start_date)} {shift.start_time.slice(0, 5)} → {formatShortDate(shift.end_date)} {shift.end_time.slice(0, 5)}</small></div>
          <div className="shift-detail-actions">
            <button type="button" className="icon-action" aria-label="Edit shift" onClick={() => { setSelected(null); onEditShift(shift) }}><Pencil size={16} /></button>
            <button type="button" className="icon-action danger" aria-label="Delete shift" onClick={async () => { const deleted = await onDeleteShift(shift); if (deleted) setSelected((current) => current ? { ...current, shifts: current.shifts.filter((item) => item.id !== shift.id) } : current) }}><Trash2 size={16} /></button>
          </div>
        </div>)}
        {selected.tasks.length ? <div className="board-detail-list">{selected.tasks.map((task) => <button type="button" key={task.id} onClick={() => { setSelected(null); onEdit(task) }}><span className={`status-dot dot-${task.status}`} /><div><strong>{task.title}</strong><small>{formatTaskTime(task, toIsoDate(selected.date))} · {STATUS_LABELS[task.status]}</small></div><ChevronRight size={18} /></button>)}</div> : selected.shifts.length ? null : <div className="empty-state compact-empty"><span>No entries for this day.</span></div>}
        <footer className="board-action-footer">
          <button className="primary-button" type="button" onClick={() => { const { profile, date } = selected; setSelected(null); onAssign(profile, date) }}><Plus size={18} /> Add task</button>
          {!selected.leave && selected.shifts.length === 0 && <button className="secondary-button" type="button" onClick={() => { const { profile, date } = selected; setSelected(null); onAddShift(profile, date) }}><Clock3 size={18} /> Add shift</button>}
        </footer>
      </section>
    </Modal>}
  </section>
}
