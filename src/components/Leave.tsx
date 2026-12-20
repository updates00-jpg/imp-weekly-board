import type { FormEvent } from 'react'
import { Plus, Pencil, Trash2, Palmtree, X } from 'lucide-react'
import { toIsoDate } from '../date'
import { LEAVE_LABELS } from '../lib/constants'
import { formatShortDate } from '../lib/tasks'
import type { LeaveFormData, LeavePeriod, Profile } from '../types'
import { EmptyState, Modal } from './ui'

export function LeavePage({ leaves, onAdd, onEdit, onDelete, canDelete }: { leaves: LeavePeriod[]; onAdd: () => void; onEdit: (leave: LeavePeriod) => void; onDelete: (leave: LeavePeriod) => void; canDelete: boolean }) {
  const today = toIsoDate(new Date())
  const activeAndUpcoming = [...leaves]
    .filter((leave) => leave.end_date >= today)
    .sort((a, b) => a.start_date.localeCompare(b.start_date))
  const past = [...leaves]
    .filter((leave) => leave.end_date < today)
    .sort((a, b) => b.end_date.localeCompare(a.end_date))

  return <section className="leave-page">
    <div className="leave-page-header">
      <p>Current, upcoming and previous absences.</p>
      <button type="button" className="primary-button leave-add-button" onClick={onAdd}><Plus size={17} /> Add leave</button>
    </div>

    <div className="leave-section">
      <h3>Current & upcoming <span>{activeAndUpcoming.length}</span></h3>
      {activeAndUpcoming.length ? <LeaveList leaves={activeAndUpcoming} onEdit={onEdit} onDelete={onDelete} canDelete={canDelete} /> : <EmptyState text="No current or upcoming leave." />}
    </div>

    <div className="leave-section">
      <h3>Previous <span>{past.length}</span></h3>
      {past.length ? <LeaveList leaves={past} onEdit={onEdit} onDelete={onDelete} canDelete={canDelete} /> : <EmptyState text="No previous leave." />}
    </div>
  </section>
}

export function LeaveList({ leaves, compact = false, onEdit, onDelete, canDelete = false }: { leaves: LeavePeriod[]; compact?: boolean; onEdit?: (leave: LeavePeriod) => void; onDelete?: (leave: LeavePeriod) => void; canDelete?: boolean }) {
  if (!leaves.length) return null
  return <div className="leave-list">{leaves.map((leave) => <article className="leave-card" key={leave.id}>
    <Palmtree size={18} />
    <div className="leave-card-content"><strong>{leave.profile?.username || 'Employee'} · {LEAVE_LABELS[leave.leave_type]}</strong>{!compact && <span>{formatShortDate(leave.start_date)} → {formatShortDate(leave.end_date)}{leave.note ? ` · ${leave.note}` : ''}</span>}</div>
    {!compact && onEdit && <div className="leave-card-actions">
      <button type="button" className="icon-action" onClick={() => onEdit(leave)} aria-label="Edit leave" title="Edit leave"><Pencil size={17} /></button>
      {canDelete && onDelete && <button type="button" className="icon-action danger" onClick={() => onDelete(leave)} aria-label="Delete leave" title="Delete leave"><Trash2 size={17} /></button>}
    </div>}
  </article>)}</div>
}

export function LeaveModal({ form, setForm, profiles, editing, onClose, onSubmit, saving }: { form: LeaveFormData; setForm: (next: LeaveFormData) => void; profiles: Profile[]; editing: boolean; onClose: () => void; onSubmit: (event: FormEvent) => void; saving: boolean }) {
  return <Modal onClose={onClose}><form className="task-modal" onSubmit={onSubmit}>
    <header><div><h2>{editing ? 'Edit leave' : 'Add leave'}</h2><p>One entry can cover several days.</p></div><button type="button" onClick={onClose} aria-label="Close"><X /></button></header>
    <div className="form-grid">
      <label>Employee *<select value={form.profile_id} onChange={(e) => setForm({...form, profile_id:e.target.value})} required><option value="">Select employee</option>{profiles.map((p)=><option key={p.id} value={p.id}>{p.username}</option>)}</select></label>
      <label>Leave Type<select value={form.leave_type} onChange={(e)=>setForm({...form, leave_type:e.target.value as LeaveFormData['leave_type']})}>{Object.entries(LEAVE_LABELS).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
      <label>From *<input type="date" value={form.start_date} onChange={(e)=>setForm({...form,start_date:e.target.value,end_date:form.end_date<e.target.value?e.target.value:form.end_date})} required /></label>
      <label>To *<input type="date" min={form.start_date} value={form.end_date} onChange={(e)=>setForm({...form,end_date:e.target.value})} required /></label>
    </div>
    <label>Note<textarea rows={3} maxLength={300} value={form.note} onChange={(e)=>setForm({...form,note:e.target.value})} /></label>
    <footer><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save Changes' : 'Create Leave'}</button></footer>
  </form></Modal>
}
