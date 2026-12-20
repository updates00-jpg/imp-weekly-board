import { useCallback, useState } from 'react'
import { Camera, ChevronDown, Image as ImageIcon, Trash2, X } from 'lucide-react'
import type { FormEvent } from 'react'
import { PRIORITY_LABELS, STATUS_LABELS } from '../lib/constants'
import { addIsoDays, taskImagePaths } from '../lib/tasks'
import type { Profile, Task, TaskFormData, TaskPriority, TaskStatus } from '../types'
import { LocalPhotoPreview, TaskPhoto } from './Photos'
import { TaskHistory } from './TaskHistory'
import { Modal } from './ui'

export function TaskModal({
  form,
  setForm,
  profiles,
  editing,
  onClose,
  onSubmit,
  onDelete,
  saving,
  photoFiles,
  setPhotoFiles,
  removedPhotoPaths,
  setRemovedPhotoPaths,
}: {
  form: TaskFormData
  setForm: (next: TaskFormData) => void
  profiles: Profile[]
  editing: Task | null
  onClose: () => void
  onSubmit: (event: FormEvent) => void
  onDelete?: () => void
  saving: boolean
  photoFiles: File[]
  setPhotoFiles: (files: File[]) => void
  removedPhotoPaths: string[]
  setRemovedPhotoPaths: (paths: string[]) => void
}) {
  const existingPhotoPaths = taskImagePaths(editing).filter((path) => !removedPhotoPaths.includes(path))
  const totalPhotos = existingPhotoPaths.length + photoFiles.length
  const remainingPhotoSlots = Math.max(0, 3 - totalPhotos)
  const orderedProfiles = [...profiles].sort((a, b) => Number(a.username.split('-')[1]) - Number(b.username.split('-')[1]))
  const [detailsOpen, setDetailsOpen] = useState(() => Boolean(form.description) || totalPhotos > 0)
  const safeClose = useCallback(() => { if (!saving) onClose() }, [saving, onClose])

  function addPhotoFiles(files: File[]) {
    if (!files.length || remainingPhotoSlots <= 0) return
    setPhotoFiles([...photoFiles, ...files.slice(0, remainingPhotoSlots)])
  }

  function toggleAssignee(id: string) {
    const included = form.assignee_ids.includes(id)
    setForm({
      ...form,
      assignee_ids: included
        ? form.assignee_ids.filter((item) => item !== id)
        : [...form.assignee_ids, id],
    })
  }

  return (
    <Modal onClose={safeClose}>
      <form className="task-modal" onSubmit={onSubmit} aria-label={editing ? 'Edit task' : 'New task'}>
        <header>
          <h2>{editing ? 'Edit task' : 'New task'}</h2>
          <button type="button" onClick={safeClose} aria-label="Close"><X /></button>
        </header>

        <label>
          What needs to be done?
          <input
            maxLength={60}
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            placeholder="e.g. Check pump on line 2"
            autoFocus={!editing}
            required
          />
          {form.title.length > 45 && <small>{form.title.length}/60</small>}
        </label>

        {editing && (
          <div className="field-group">
            <span className="field-label">Status</span>
            <div className="segmented status-picker">
              {(['scheduled', 'in_progress', 'blocked', 'completed', 'cancelled'] as TaskStatus[]).map((value) => (
                <button type="button" key={value} className={`${form.status === value ? 'active' : ''} pick-${value}`} aria-pressed={form.status === value} onClick={() => setForm({ ...form, status: value })}>{STATUS_LABELS[value]}</button>
              ))}
            </div>
          </div>
        )}

        <div className="field-group">
          <span className="field-label">When</span>
          <div className="when-grid">
            <label>
              <span className="sub-label">{form.multi_day ? 'Start date' : 'Date'}</span>
              <input
                type="date"
                value={form.task_date}
                onChange={(e) => {
                  const taskDate = e.target.value
                  setForm({ ...form, task_date: taskDate, end_date: form.end_date < taskDate ? taskDate : form.end_date })
                }}
                required
              />
            </label>
            <label>
              <span className="sub-label">From</span>
              <input type="time" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} />
            </label>
            <label>
              <span className="sub-label">To</span>
              <input type="time" value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} />
            </label>
          </div>
          {form.multi_day && (
            <label className="end-date-field">
              <span className="sub-label">End date</span>
              <input type="date" value={form.end_date} min={form.task_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} required />
            </label>
          )}
          <div className="when-options">
            <label className="switch-label">
              <input
                type="checkbox"
                checked={form.multi_day}
                onChange={(e) => setForm({ ...form, multi_day: e.target.checked, end_date: e.target.checked ? (form.end_date > form.task_date ? form.end_date : addIsoDays(form.task_date, 1)) : form.task_date })}
              />
              <span>Ends on a later day</span>
            </label>
            <span className="hint">{form.start_time ? '' : 'No time = all day'}</span>
          </div>
        </div>

        <div className="field-group">
          <span className="field-label">Assigned to <span className="hint">first selected = responsible</span></span>
          <div className="assignee-chips">
            {orderedProfiles.map((item) => {
              const position = form.assignee_ids.indexOf(item.id)
              return (
                <button type="button" key={item.id} className={`assignee-chip ${position >= 0 ? 'active' : ''} ${position === 0 ? 'is-owner' : ''}`} aria-pressed={position >= 0} onClick={() => toggleAssignee(item.id)}>
                  {item.username.replace('IMP-', '')}
                </button>
              )
            })}
          </div>
          <small className="assignee-summary">{form.assignee_ids.length ? form.assignee_ids.map((id) => profiles.find((item) => item.id === id)?.username).filter(Boolean).join(', ') : 'Nobody assigned'}</small>
        </div>

        <div className="field-group">
          <span className="field-label">Priority</span>
          <div className="segmented priority-picker">
            {(Object.keys(PRIORITY_LABELS) as TaskPriority[]).map((value) => (
              <button type="button" key={value} className={`${form.priority === value ? 'active' : ''} pick-${value}`} aria-pressed={form.priority === value} onClick={() => setForm({ ...form, priority: value })}>{PRIORITY_LABELS[value]}</button>
            ))}
          </div>
        </div>

        <button type="button" className={`details-toggle ${detailsOpen ? 'open' : ''}`} onClick={() => setDetailsOpen(!detailsOpen)} aria-expanded={detailsOpen}>
          <span>Description & photos {(form.description || totalPhotos) ? <em>{[form.description ? 'note' : '', totalPhotos ? `${totalPhotos} photo${totalPhotos > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ')}</em> : <em>optional</em>}</span>
          <ChevronDown size={18} />
        </button>

        {detailsOpen && (<>
          <label>
            Description
            <textarea
              maxLength={300}
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Details, location, part numbers…"
            />
            {form.description.length > 250 && <small>{form.description.length}/300</small>}
          </label>

          <section className="task-photo-editor" aria-label="Task photos">
            <div className="task-photo-editor-heading">
              <div><strong>Photos</strong><span>{totalPhotos}/3</span></div>
            </div>

            {(existingPhotoPaths.length > 0 || photoFiles.length > 0) && (
              <div className="task-photo-editor-grid">
                {existingPhotoPaths.map((path, index) => (
                  <div className="task-photo-editor-item" key={path}>
                    <TaskPhoto path={path} />
                    <button type="button" className="photo-item-remove" onClick={() => setRemovedPhotoPaths([...removedPhotoPaths, path])} aria-label={`Remove photo ${index + 1}`}>
                      <X size={16} />
                    </button>
                  </div>
                ))}
                {photoFiles.map((file, index) => (
                  <div className="task-photo-editor-item" key={`${file.name}-${file.lastModified}-${index}`}>
                    <LocalPhotoPreview file={file} />
                    <button type="button" className="photo-item-remove" onClick={() => setPhotoFiles(photoFiles.filter((_, itemIndex) => itemIndex !== index))} aria-label={`Remove new photo ${index + 1}`}>
                      <X size={16} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {remainingPhotoSlots > 0 && (
              <div className="task-photo-actions">
                <label className="photo-picker-button camera-button">
                  <Camera size={18} /><span>Take photo</span>
                  <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={(event) => {
                    addPhotoFiles(event.target.files ? Array.from(event.target.files) : [])
                    event.currentTarget.value = ''
                  }} />
                </label>
                <label className="photo-picker-button">
                  <ImageIcon size={18} /><span>Gallery</span>
                  <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => {
                    addPhotoFiles(event.target.files ? Array.from(event.target.files) : [])
                    event.currentTarget.value = ''
                  }} />
                </label>
              </div>
            )}

            {removedPhotoPaths.length > 0 && (
              <button type="button" className="restore-photo-button" onClick={() => setRemovedPhotoPaths([])}>Restore removed photos</button>
            )}
          </section>
        </>)}

        {editing && <TaskHistory taskId={editing.id} version={editing.updated_at} profiles={profiles} />}

        <footer className={onDelete ? 'has-delete' : ''}>
          {onDelete && <button type="button" className="delete-button" onClick={onDelete} disabled={saving} aria-label="Move task to trash"><Trash2 size={18} /></button>}
          <button type="button" className="secondary-button" onClick={safeClose} disabled={saving}>Cancel</button>
          <button className="primary-button" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Create task'}</button>
        </footer>
      </form>
    </Modal>
  )
}
