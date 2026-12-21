import { supabase } from '../supabase'

// Public half of the VAPID key pair. The private half lives only in the
// send-push Edge Function's secrets. Must match DEFAULT_PUBLIC_KEY there.
export const VAPID_PUBLIC_KEY = 'BD8DOJH3WB8-Kidt1OJ0Q4Llj8J8KL4RFZXLPHQWm519bSIFzl7wbXASkNkVdfgivtyOeA4O9ij_NeHhulrfgR8'

const NOT_SET_UP = 'Notifications are not set up on the server yet. Ask an admin.'

export type PushState =
  | 'unsupported'   // this browser cannot receive push at all
  | 'needs-install' // iPhone/iPad: only works after "Add to Home Screen"
  | 'denied'        // the user blocked notifications in the browser/phone settings
  | 'off'
  | 'on'

export function isIos(userAgent = navigator.userAgent, maxTouchPoints = navigator.maxTouchPoints): boolean {
  // iPadOS reports itself as a Mac, but with a touch screen.
  return /iPad|iPhone|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)
}

export function isStandalone(): boolean {
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
}

function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

export function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(padded)
  const bytes = new Uint8Array(new ArrayBuffer(raw.length))
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index)
  return bytes
}

async function registration(): Promise<ServiceWorkerRegistration> {
  // "ready" never settles if the service worker failed to install; do not hang the UI.
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error('The app is still installing. Try again in a moment.')), 8000)),
  ])
}

export async function getPushState(): Promise<PushState> {
  if (!pushSupported()) return isIos() && !isStandalone() ? 'needs-install' : 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  const subscription = await (await registration()).pushManager.getSubscription()
  return subscription && Notification.permission === 'granted' ? 'on' : 'off'
}

async function saveSubscription(subscription: PushSubscription) {
  const data = subscription.toJSON()
  const { error } = await supabase.rpc('save_push_subscription', {
    p_endpoint: subscription.endpoint,
    p_p256dh: data.keys?.p256dh,
    p_auth: data.keys?.auth,
    p_user_agent: navigator.userAgent,
  })
  if (error) {
    // PGRST202: the function does not exist yet (migration v3.4 not run).
    if (error.code === 'PGRST202') throw new Error(NOT_SET_UP)
    throw error
  }
}

/** Must be called from a tap (iOS only shows the permission prompt then). */
export async function enablePush(): Promise<PushState> {
  if (!pushSupported()) return getPushState()
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'off'

  const reg = await registration()
  let subscription = await reg.pushManager.getSubscription()
  if (!subscription) {
    subscription = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    })
  }
  await saveSubscription(subscription)
  return 'on'
}

/** Also used before signing out, so the next person on this phone does not get your alerts. */
export async function disablePush(): Promise<PushState> {
  if (!pushSupported()) return getPushState()
  const subscription = await (await registration()).pushManager.getSubscription()
  if (subscription) {
    await supabase.from('push_subscriptions').delete().eq('endpoint', subscription.endpoint)
    await subscription.unsubscribe()
  }
  return getPushState()
}

/**
 * The phone may renew its subscription on its own; re-save it on every start so
 * the server always has the current one and it belongs to whoever is signed in.
 */
export async function syncPushSubscription(): Promise<void> {
  if (!pushSupported() || Notification.permission !== 'granted') return
  const subscription = await (await registration()).pushManager.getSubscription()
  if (subscription) await saveSubscription(subscription)
}

/** Turns a functions.invoke error into a message that says what actually failed. */
async function describeFunctionError(error: unknown): Promise<string> {
  console.warn('send-push failed:', error)
  const context = (error as { context?: unknown })?.context
  if (context instanceof Response) {
    let detail = ''
    try {
      const body = await context.clone().json()
      detail = typeof body?.error === 'string' ? body.error : typeof body?.message === 'string' ? body.message : ''
    } catch {
      detail = await context.text().catch(() => '')
    }
    if (context.status === 404) return 'Notifications are not set up on the server yet (send-push not found).'
    return `Notification server error ${context.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`
  }
  return 'Could not reach the notification server. Check your connection and try again.'
}

export async function sendTestPush(): Promise<number> {
  const { data, error } = await supabase.functions.invoke('send-push', { body: { action: 'test' } })
  if (error) throw new Error(await describeFunctionError(error))
  return Number((data as { sent?: number })?.sent || 0)
}

let flushTimer: number | undefined
let warned = false

/**
 * Ask the server to announce changes that were just saved. Debounced, so one
 * save that writes several rows triggers a single call. Never throws: a missing
 * or failing function must not get in the way of using the board.
 */
export function flushPushNotifications(delayMs = 800): void {
  window.clearTimeout(flushTimer)
  flushTimer = window.setTimeout(() => {
    supabase.functions.invoke('send-push', { body: { action: 'flush' } }).then(({ error }) => {
      if (error && !warned) {
        warned = true
        console.warn('Push notifications are not available:', error.message)
      }
    }).catch(() => undefined)
  }, delayMs)
}
