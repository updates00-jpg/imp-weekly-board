import type { FormEvent } from 'react'
import { Lock, Plus, Pencil, Trash2, Palmtree, X } from 'lucide-react'
import { toIsoDate } from '../date'
import { LEAVE_LABELS } from '../lib/constants'
import { canManageLeave, leaveLabel } from '../lib/leave'
import { formatShortDate } from '../lib/tasks'
import type { LeaveFormData, LeavePeriod, Profile } from '../types'
import { EmptyState, Modal } from './ui'

export function LeavePage({ leaves, viewer, onAdd, onEdit, onDelete }: {
  leaves: LeavePeriod[]
  viewer: Profile | null
  onAdd: () => void
  onEdit: (leave: LeavePeriod) => void
  onDelete: (leave: LeavePeriod) => void
}) {
  const today = toIsoDate(new Date())
  const activeAndUpcoming = [...leaves]
    .filter((leave) => leave.end_date >= today)
    .sort((a, b) => a.start_date.localeCompare(b.start_date))
  const past = [...leaves]
    .filter((leave) => leave.end_date < today)
    .sort((a, b) => b.end_date.localeCompare(a.end_date))
  const listProps = { viewer, onEdit, onDelete }

  return <section className="leave-page">
    <div className="leave-page-header">
      <p>{viewer?.role === 'admin' ? 'Current, upcoming and previous absences.' : 'Who is away and when. Leave type and notes are shown only for your own leave.'}</p>
      <button type="button" className="primary-button leave-add-button" onClick={onAdd}><Plus size={17} /> {viewer?.role === 'admin' ? 'Add leave' : 'Add my leave'}</button>
    </div>

    <div className="leave-section">
      <h3>Current & upcoming <span>{activeAndUpcoming.length}</span></h3>
      {activeAndUpcoming.length ? <LeaveList leaves={activeAndUpcoming} {...listProps} /> : <EmptyState text="No current or upcoming leave." />}
    </div>

    <div className="leave-section">
      <h3>Previous <span>{past.length}</span></h3>
      {past.length ? <LeaveList leaves={past} {...listProps} /> : <EmptyState text="No previous leave." />}
    </div>
  </section>
}

export function LeaveList({ leaves, viewer, onEdit, onDelete }: {
  leaves: LeavePeriod[]
  viewer: Profile | null
  onEdit: (leave: LeavePeriod) => void
  onDelete: (leave: LeavePeriod) => void
}) {
  if (!leaves.length) return null
  return <div className="leave-list">{leaves.map((leave) => {
    const canEdit = canManageLeave(leave, viewer)
    const hidden = leave.details_visible === false
    return <article className={`leave-card ${hidden ? 'is-private' : ''}`} key={leave.id}>
      <Palmtree size={18} />
      <div className="leave-card-content">
        <strong>{leave.profile?.username || 'Employee'} · {leaveLabel(leave)}</strong>
        <span>{formatShortDate(leave.start_date)} → {formatShortDate(leave.end_date)}{leave.note ? ` · ${leave.note}` : ''}</span>
      </div>
      {canEdit ? <div className="leave-card-actions">
        <button type="button" className="icon-action" onClick={() => onEdit(leave)} aria-label="Edit leave" title="Edit leave"><Pencil size={17} /></button>
        {viewer?.role === 'admin' && <button type="button" className="icon-action danger" onClick={() => onDelete(leave)} aria-label="Delete leave" title="Delete leave"><Trash2 size={17} /></button>}
      </div> : hidden && <Lock size={15} className="leave-lock" aria-label="Details are private" />}
    </article>
  })}</div>
}

export function LeaveModal({ form, setForm, profiles, viewer, editing, onClose, onSubmit, saving }: {
  form: LeaveFormData
  setForm: (next: LeaveFormData) => void
  profiles: Profile[]
  viewer: Profile | null
  editing: boolean
  onClose: () => void
  onSubmit: (event: FormEvent) => void
  saving: boolean
}) {
  const isAdmin = viewer?.role === 'admin'
  // Members may only record their own leave; the database enforces the same rule.
  const choices = isAdmin ? profiles : profiles.filter((item) => item.id === viewer?.id)
  return <Modal onClose={onClose}><form className="task-modal" onSubmit={onSubmit}>
    <header><div><h2>{editing ? 'Edit leave' : 'Add leave'}</h2><p>One entry can cover several days.</p></div><button type="button" onClick={onClose} aria-label="Close"><X /></button></header>
    <div className="form-grid">
      <label>Employee<select value={form.profile_id} onChange={(e) => setForm({ ...form, profile_id: e.target.value })} disabled={!isAdmin} required>
        {isAdmin && <option value="">Select employee</option>}
        {choices.map((item) => <option key={item.id} value={item.id}>{item.username}</option>)}
      </select></label>
      <label>Leave type<select value={form.leave_type} onChange={(e) => setForm({ ...form, leave_type: e.target.value as LeaveFormData['leave_type'] })}>{Object.entries(LEAVE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label>From<input type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value, end_date: form.end_date < e.target.value ? e.target.value : form.end_date })} required /></label>
      <label>To<input type="date" min={form.start_date} value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} required /></label>
    </div>
    <label>Note<textarea rows={3} maxLength={300} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></label>
    <p className="privacy-hint"><Lock size={14} /> Colleagues see only that this person is absent. Leave type and note are visible to admins and to the person on leave.</p>
    <footer><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Create leave'}</button></footer>
  </form></Modal>
}
