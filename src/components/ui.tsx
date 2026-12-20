import { useEffect } from 'react'
import { Search, X } from 'lucide-react'
import type { ReactNode } from 'react'

/** Backdrop + Escape handling shared by every sheet. Forms opt out of backdrop dismissal so typed data is not lost by a stray tap. */
export function Modal({ onClose, dismissOnBackdrop = false, children }: { onClose: () => void; dismissOnBackdrop?: boolean; children: ReactNode }) {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onClose])
  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (dismissOnBackdrop && event.target === event.currentTarget) onClose() }}>
      {children}
    </div>
  )
}

export function EmptyState({ text, action }: { text: string; action?: ReactNode }) {
  return <div className="empty-state"><span>{text}</span>{action}</div>
}

export function TaskSection({ title, count, tone, children }: { title: string; count?: number; tone?: 'danger'; children: ReactNode }) {
  return (
    <section className={`task-section ${tone ? `tone-${tone}` : ''}`}>
      <h2 className="section-title"><span>{title}</span>{count !== undefined && <span className="section-count">{count}</span>}</h2>
      {children}
    </section>
  )
}

export function TaskToolbar({ query, setQuery, scope, setScope }: {
  query: string
  setQuery: (value: string) => void
  scope?: 'all' | 'mine'
  setScope?: (value: 'all' | 'mine') => void
}) {
  return (
    <section className="task-tools" aria-label="Task filters">
      <label className="search-box">
        <Search size={18} />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search tasks or IMP…" aria-label="Search tasks" />
        {query && <button type="button" onClick={() => setQuery('')} aria-label="Clear search"><X size={16} /></button>}
      </label>
      {scope && setScope && (
        <div className="segmented scope-switch" aria-label="Show tasks for">
          <button type="button" className={scope === 'all' ? 'active' : ''} aria-pressed={scope === 'all'} onClick={() => setScope('all')}>Everyone</button>
          <button type="button" className={scope === 'mine' ? 'active' : ''} aria-pressed={scope === 'mine'} onClick={() => setScope('mine')}>Mine</button>
        </div>
      )}
    </section>
  )
}
