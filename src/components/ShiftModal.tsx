import type { FormEvent } from 'react'
import { X } from 'lucide-react'
import { addIsoDays } from '../lib/tasks'
import type { Profile, ShiftFormData } from '../types'
import { Modal } from './ui'

export function ShiftModal({ form, setForm, profiles, editing, onClose, onSubmit, saving }: {
  form: ShiftFormData
  setForm: (next: ShiftFormData) => void
  profiles: Profile[]
  editing: boolean
  onClose: () => void
  onSubmit: (event: FormEvent) => void
  saving: boolean
}) {
  return <Modal onClose={onClose}>
    <form className="task-modal shift-modal" onSubmit={onSubmit}>
      <header><div><h2>{editing ? 'Edit Duty / Stand By' : 'Add Duty / Stand By'}</h2><p>Starts on the selected date and ends the next day.</p></div><button type="button" onClick={onClose} aria-label="Close"><X /></button></header>
      <label>Employee<select value={form.profile_id} onChange={(e) => setForm({ ...form, profile_id: e.target.value })} required>
        <option value="">Select employee</option>{profiles.map((item) => <option key={item.id} value={item.id}>{item.username}</option>)}
      </select></label>
      <div className="segmented shift-type-picker">
        <button type="button" className={form.shift_type === 'duty' ? 'active' : ''} aria-pressed={form.shift_type === 'duty'} onClick={() => setForm({ ...form, shift_type: 'duty' })}><i className="tag tag-duty">D</i> Duty</button>
        <button type="button" className={form.shift_type === 'standby' ? 'active' : ''} aria-pressed={form.shift_type === 'standby'} onClick={() => setForm({ ...form, shift_type: 'standby' })}><i className="tag tag-standby">SB</i> Stand By</button>
      </div>
      <div className="form-grid">
        <label>Start date<input type="date" value={form.start_date} onChange={(e) => { const start_date = e.target.value; setForm({ ...form, start_date, end_date: addIsoDays(start_date, 1) }) }} required /></label>
        <label>Start time<input type="time" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} required /></label>
        <label>Ends<input type="date" value={form.end_date} disabled /></label>
        <label>End time<input type="time" value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} required /></label>
      </div>
      <footer><button type="button" className="secondary-button" onClick={onClose} disabled={saving}>Cancel</button><button className="primary-button" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Save shift'}</button></footer>
    </form>
  </Modal>
}
