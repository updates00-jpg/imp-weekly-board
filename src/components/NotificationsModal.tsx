import { useEffect, useState } from 'react'
import { BellOff, BellRing, Share, SquarePlus, X } from 'lucide-react'
import { disablePush, enablePush, getPushState, sendTestPush, type PushState } from '../lib/push'
import { Modal } from './ui'

const WHAT_YOU_GET = [
  'A task is assigned to you or you are removed from one',
  'The date or time of your task changes',
  'Someone else starts, finishes, blocks or trashes your task',
]

export function NotificationsModal({ onClose, onState, showSuccess, showError }: {
  onClose: () => void
  onState: (state: PushState) => void
  showSuccess: (text: string) => void
  showError: (text: string) => void
}) {
  const [state, setState] = useState<PushState | 'loading'>('loading')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    getPushState().then(setState).catch(() => setState('unsupported'))
  }, [])

  function update(next: PushState) {
    setState(next)
    onState(next)
  }

  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    try {
      await action()
    } catch (error) {
      showError(error instanceof Error ? error.message : 'Something went wrong.')
    } finally {
      setBusy(false)
    }
  }

  const turnOn = () => run(async () => {
    const next = await enablePush()
    update(next)
    if (next === 'on') showSuccess('Notifications are on for this phone.')
  })

  const turnOff = () => run(async () => {
    update(await disablePush())
    showSuccess('Notifications are off for this phone.')
  })

  const test = () => run(async () => {
    const sent = await sendTestPush()
    if (sent) showSuccess('Test sent. It should arrive in a few seconds.')
    else showError('No test was sent. Turn notifications off and on again.')
  })

  return <Modal onClose={onClose} dismissOnBackdrop>
    <div className="task-modal notifications-modal" role="dialog" aria-labelledby="notifications-title">
      <header>
        <div><h2 id="notifications-title">Notifications</h2><p>For this phone only.</p></div>
        <button type="button" onClick={onClose} aria-label="Close"><X /></button>
      </header>

      {state === 'loading' && <p className="push-status">Checking…</p>}

      {state === 'needs-install' && <div className="push-steps">
        <p><strong>On iPhone, notifications work only in the installed app.</strong></p>
        <ol>
          <li>Open this page in <strong>Safari</strong>.</li>
          <li>Tap <Share size={16} aria-label="Share" /> <strong>Share</strong>, then <SquarePlus size={16} aria-label="Add" /> <strong>Add to Home Screen</strong>.</li>
          <li>Open IMP Board from the Home Screen and come back here.</li>
        </ol>
      </div>}

      {state === 'unsupported' && <p className="push-status">This browser cannot show notifications. Try Chrome on Android, or the installed app on iPhone (iOS 16.4 or newer).</p>}

      {state === 'denied' && <div className="push-steps">
        <p><strong>Notifications are blocked for IMP Board.</strong></p>
        <p>Allow them in your phone settings (iPhone: Settings → Notifications → IMP Board; Android: long-press the app icon → App info → Notifications), then reopen the app.</p>
      </div>}

      {(state === 'on' || state === 'off') && <>
        <div className={`push-status push-${state}`}>
          {state === 'on' ? <BellRing size={20} /> : <BellOff size={20} />}
          <span>{state === 'on' ? 'On' : 'Off'}</span>
        </div>
        <p className="push-intro">You will be notified when:</p>
        <ul className="push-list">{WHAT_YOU_GET.map((item) => <li key={item}>{item}</li>)}</ul>
        <p className="push-note">Changes you make yourself never notify you.</p>
        <footer>
          {state === 'on'
            ? <>
              <button type="button" className="secondary-button" onClick={turnOff} disabled={busy}>Turn off</button>
              <button type="button" className="primary-button" onClick={test} disabled={busy}>{busy ? 'Sending…' : 'Send test'}</button>
            </>
            : <>
              <button type="button" className="secondary-button" onClick={onClose} disabled={busy}>Not now</button>
              <button type="button" className="primary-button" onClick={turnOn} disabled={busy}>{busy ? 'Turning on…' : 'Turn on'}</button>
            </>}
        </footer>
      </>}
    </div>
  </Modal>
}
