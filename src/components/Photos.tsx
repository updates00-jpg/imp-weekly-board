import { useEffect, useState } from 'react'
import { Image as ImageIcon, X } from 'lucide-react'
import { createPortal } from 'react-dom'
import { supabase } from '../supabase'

export function TaskPhoto({ path, compact = false }: { path: string; compact?: boolean }) {
  const [url, setUrl] = useState<string>('')
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let active = true
    supabase.storage.from('task-images').createSignedUrl(path, 60 * 60).then(({ data, error }) => {
      if (!active) return
      if (!error && data?.signedUrl) setUrl(data.signedUrl)
    })
    return () => { active = false }
  }, [path])

  useEffect(() => {
    if (!open) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      // Capture phase + stopPropagation: close only the photo, not the sheet behind it.
      event.stopPropagation()
      setOpen(false)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [open])

  if (!url) return <div className={`task-photo-placeholder ${compact ? 'compact' : ''}`}><ImageIcon size={20} /></div>

  return (
    <>
      <img
        className={`task-photo ${compact ? 'compact' : ''}`}
        src={url}
        alt="Task attachment"
        loading="lazy"
        role="button"
        tabIndex={0}
        aria-label="Open task photo full screen"
        onClick={(event) => {
          event.preventDefault()
          event.stopPropagation()
          setOpen(true)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            event.stopPropagation()
            setOpen(true)
          }
        }}
      />
      {open && createPortal(
        <div
          className="photo-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="Task photo"
          onClick={() => setOpen(false)}
        >
          <button
            type="button"
            className="photo-lightbox-close"
            aria-label="Close photo"
            onClick={(event) => {
              event.stopPropagation()
              setOpen(false)
            }}
          >
            <X size={25} />
          </button>
          <img
            className="photo-lightbox-image"
            src={url}
            alt="Task attachment full size"
            onClick={(event) => event.stopPropagation()}
          />
          <div className="photo-lightbox-hint">Tap outside the photo to close</div>
        </div>,
        document.body,
      )}
    </>
  )
}

export function LocalPhotoPreview({ file }: { file: File }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const objectUrl = URL.createObjectURL(file)
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [file])
  return url ? <img className="task-photo-editor-preview" src={url} alt="Selected task photo" /> : null
}

export function TaskPhotoGallery({ paths, compact = false }: { paths: string[]; compact?: boolean }) {
  return (
    <div className={`task-photo-gallery ${compact ? 'compact' : ''}`}>
      {paths.slice(0, 3).map((path) => <TaskPhoto key={path} path={path} compact={compact} />)}
    </div>
  )
}
