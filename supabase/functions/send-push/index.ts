// Supabase Edge Function "send-push".
//
// The app calls it right after a user saves a change. It picks up every task
// history entry that has not been announced yet (atomically, so two calls never
// send the same change twice), works out who should hear about it and sends a
// Web Push notification to each of their phones.
//
// {"action": "test"} sends a test notification to the caller's own devices.
//
// Secrets (Supabase -> Edge Functions -> Secrets, or set by the GitHub workflow):
//   VAPID_PRIVATE_KEY  required
//   VAPID_PUBLIC_KEY   optional, defaults to the key built into the app
//   VAPID_SUBJECT      optional, defaults to the app's address
// SUPABASE_URL and the service key (SUPABASE_SERVICE_ROLE_KEY, or SUPABASE_SECRET_KEYS
// in projects that use the new API keys) are provided by Supabase.

import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'
import { buildNotifications, type ActivityRow, type TaskInfo } from './notify.ts'

// Must match VAPID_PUBLIC_KEY in src/lib/push.ts.
const DEFAULT_PUBLIC_KEY = 'BD8DOJH3WB8-Kidt1OJ0Q4Llj8J8KL4RFZXLPHQWm519bSIFzl7wbXASkNkVdfgivtyOeA4O9ij_NeHhulrfgR8'
const DEFAULT_SUBJECT = 'https://updates00-jpg.github.io/imp-weekly-board/'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-retry-count, x-region',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

interface Subscription {
  id: number
  profile_id: string
  endpoint: string
  p256dh: string
  auth: string
}

interface Payload {
  title: string
  body: string
  tag: string
  url: string
}

/** Legacy service_role JWT, or the new secret key (sb_secret_...) when legacy keys are off. */
function serviceKey(): string | undefined {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (legacy) return legacy
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}') as Record<string, string>
    return keys.default || Object.values(keys)[0]
  } catch {
    return undefined
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  try {
    return await handle(req)
  } catch (error) {
    // Always answer with CORS headers, so the app can show what went wrong.
    console.error('send-push failed', error)
    return json({ error: `Server error: ${(error as Error)?.message || String(error)}` }, 500)
  }
})

async function handle(req: Request): Promise<Response> {
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY')
  if (!privateKey) return json({ error: 'VAPID_PRIVATE_KEY is not set' }, 500)
  webpush.setVapidDetails(
    Deno.env.get('VAPID_SUBJECT') || DEFAULT_SUBJECT,
    Deno.env.get('VAPID_PUBLIC_KEY') || DEFAULT_PUBLIC_KEY,
    privateKey,
  )

  const key = serviceKey()
  if (!key) return json({ error: 'No service key available to the function' }, 500)
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  // Only signed-in, active users may call the function.
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
  if (!token) return json({ error: 'Not signed in' }, 401)
  const { data: userData, error: userError } = await admin.auth.getUser(token)
  const user = userData?.user
  if (!user) return json({ error: `Not signed in${userError ? ` (${userError.message})` : ''}` }, 401)
  const { data: caller, error: callerError } = await admin.from('profiles').select('id, active').eq('id', user.id).maybeSingle()
  if (callerError) return json({ error: `Could not read profile: ${callerError.message}` }, 500)
  if (!caller?.active) return json({ error: 'Inactive user' }, 403)

  const body = await req.json().catch(() => ({})) as { action?: string }

  async function sendTo(subscriptions: Subscription[], payloadFor: (sub: Subscription) => Payload[]) {
    let sent = 0
    const gone: number[] = []
    const used: number[] = []
    await Promise.all(subscriptions.map(async (sub) => {
      for (const payload of payloadFor(sub)) {
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            JSON.stringify(payload),
            { TTL: 12 * 60 * 60, urgency: 'high' },
          )
          sent += 1
          used.push(sub.id)
        } catch (error) {
          const status = (error as { statusCode?: number }).statusCode
          // 404/410: the phone turned notifications off or the app was removed.
          if (status === 404 || status === 410) {
            gone.push(sub.id)
            return
          }
          console.error('push failed', status, (error as Error).message)
        }
      }
    }))
    if (gone.length) await admin.from('push_subscriptions').delete().in('id', gone)
    if (used.length) await admin.from('push_subscriptions').update({ last_used_at: new Date().toISOString() }).in('id', [...new Set(used)])
    return { sent, removed: gone.length }
  }

  if (body.action === 'test') {
    const { data: subs, error } = await admin.from('push_subscriptions').select('id, profile_id, endpoint, p256dh, auth').eq('profile_id', user.id)
    if (error) return json({ error: error.message }, 500)
    if (!subs?.length) return json({ sent: 0, removed: 0, devices: 0 })
    const result = await sendTo(subs, () => [{ title: 'IMP Board', body: 'Notifications are working on this phone.', tag: 'test', url: './' }])
    return json({ ...result, devices: subs.length })
  }

  // Claim every entry that has not been handled yet. Concurrent calls cannot claim
  // the same row: the update re-checks "notified_at is null" under a row lock.
  const { data: claimed, error: claimError } = await admin
    .from('activity_log')
    .update({ notified_at: new Date().toISOString() })
    .is('notified_at', null)
    .select('id, task_id, actor_id, action, old_data, new_data, created_at')
  if (claimError) return json({ error: claimError.message }, 500)

  const rows = (claimed || []) as ActivityRow[]
  const taskIds = [...new Set(rows.map((row) => row.task_id).filter((id): id is string => Boolean(id)))]
  if (!taskIds.length) return json({ claimed: rows.length, notifications: 0, sent: 0 })

  const [tasksResult, assigneesResult, profilesResult] = await Promise.all([
    admin.from('tasks').select('id, title, task_date, end_date, start_time, end_time, status, owner_id, deleted_at').in('id', taskIds),
    admin.from('task_assignees').select('task_id, profile_id').in('task_id', taskIds),
    admin.from('profiles').select('id, username, active'),
  ])
  if (tasksResult.error || assigneesResult.error || profilesResult.error) {
    return json({ error: (tasksResult.error || assigneesResult.error || profilesResult.error)!.message }, 500)
  }

  const tasks = new Map((tasksResult.data as TaskInfo[]).map((task) => [task.id, task]))
  const assignees = new Map<string, string[]>()
  for (const item of assigneesResult.data as { task_id: string; profile_id: string }[]) {
    assignees.set(item.task_id, [...(assignees.get(item.task_id) || []), item.profile_id])
  }
  const profiles = profilesResult.data as { id: string; username: string; active: boolean }[]
  const usernames = new Map(profiles.map((profile) => [profile.id, profile.username]))
  const activeIds = new Set(profiles.filter((profile) => profile.active).map((profile) => profile.id))

  const messages = buildNotifications({ rows, tasks, assignees, usernames, now: new Date() })
    .filter((message) => activeIds.has(message.profileId))
  if (!messages.length) return json({ claimed: rows.length, notifications: 0, sent: 0 })

  const recipientIds = [...new Set(messages.map((message) => message.profileId))]
  const { data: subs, error: subsError } = await admin
    .from('push_subscriptions')
    .select('id, profile_id, endpoint, p256dh, auth')
    .in('profile_id', recipientIds)
  if (subsError) return json({ error: subsError.message }, 500)

  const result = await sendTo(subs || [], (sub) =>
    messages
      .filter((message) => message.profileId === sub.profile_id)
      .map(({ title, body, tag, url }) => ({ title, body, tag, url })),
  )
  return json({ claimed: rows.length, notifications: messages.length, ...result })
}
