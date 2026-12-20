import { ArchiveRestore, Trash2, X } from 'lucide-react'
import { formatShortDate } from '../lib/tasks'
import type { Task } from '../types'
import { EmptyState, Modal } from './ui'

export function ArchiveModal({
  tasks,
  onClose,
  onRestore,
  onDelete,
}: {
  tasks: Task[]
  onClose: () => void
  onRestore: (task: Task) => void
  onDelete: (task: Task) => void
}) {
  return (
    <Modal onClose={onClose} dismissOnBackdrop>
      <section className="task-modal archive-modal" role="dialog" aria-modal="true" aria-label="Trash">
        <header>
          <div>
            <h2>Trash</h2>
            <p>Deleted tasks can be restored or removed permanently.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close"><X /></button>
        </header>
        <div className="archive-list">
          {tasks.length ? tasks.map((task) => (
            <article className="archive-item" key={task.id}>
              <div>
                <strong>{task.title}</strong>
                <span>{formatShortDate(task.task_date)} · {task.owner?.username || 'No owner'}</span>
              </div>
              <div className="archive-actions">
                <button className="restore-button" onClick={() => onRestore(task)}><ArchiveRestore size={16} /> Restore</button>
                <button className="delete-forever" onClick={() => onDelete(task)}><Trash2 size={16} /> Delete</button>
              </div>
            </article>
          )) : <EmptyState text="Trash is empty." />}
        </div>
      </section>
    </Modal>
  )
}
