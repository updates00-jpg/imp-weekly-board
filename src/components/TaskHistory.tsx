import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, History } from 'lucide-react'
import { fetchTaskHistory } from '../data/api'
import { buildHistory, formatHistoryTime } from '../lib/history'
import type { ActivityEntry, Profile } from '../types'

/**
 * Who changed what on a task. Loads once when the sheet opens (one small query),
 * shows the latest change in the collapsed header and the full list when expanded.
 * `version` (the task's updated_at) triggers a reload after the task changes.
 */
export function TaskHistory({ taskId, version, profiles }: { taskId: string; version: string; profiles: Profile[] }) {
  const [entries, setEntries] = useState<ActivityEntry[] | null>(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let active = true
    setError('')
    fetchTaskHistory(taskId)
      .then((rows) => { if (active) setEntries(rows) })
      .catch((reason) => { if (active) setError(reason?.message || 'Could not load history.') })
    return () => { active = false }
  }, [taskId, version])

  const items = useMemo(() => {
    const byId = new Map(profiles.map((item) => [item.id, item.username]))
    const nameOf = (id: string | null | undefined) => (id ? byId.get(id) || 'Former user' : 'System')
    return entries ? buildHistory(entries, nameOf).map((item) => ({ ...item, actor: nameOf(item.actorId) })) : []
  }, [entries, profiles])

  const latest = items[0]
  const summary = error
    ? 'unavailable'
    : entries === null ? 'loading…'
    : latest ? `${latest.actor} · ${formatHistoryTime(latest.at)}` : 'no changes recorded'

  return (
    <section className="task-history">
      <button type="button" className={`details-toggle ${open ? 'open' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open}>
        <span><History size={16} /> History <em>{summary}</em></span>
        <ChevronDown size={18} />
      </button>
      {open && (
        error ? <p className="history-empty">{error}</p>
        : !items.length ? <p className="history-empty">{entries === null ? 'Loading…' : 'No changes recorded yet. Changes made before history was switched on are not shown.'}</p>
        : (
          <ol className="history-list">
            {items.map((item) => (
              <li key={item.key}>
                <div className="history-head"><strong>{item.actor}</strong><time dateTime={item.at}>{formatHistoryTime(item.at)}</time></div>
                <ul>{item.changes.map((change) => <li key={change}>{change}</li>)}</ul>
              </li>
            ))}
          </ol>
        )
      )}
    </section>
  )
}
