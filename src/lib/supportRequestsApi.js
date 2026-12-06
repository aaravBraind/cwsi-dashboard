import { supabase } from './supabaseClient'

// The calls behind "Raise a request" and the Requests page: the n8n workflows
// "CWSI Dashboard requests - raise" and "- manage"
// (scripts/build_support_request_workflows.py), the support_requests table
// (supabase/migrations/20261206000000_support_requests.sql) and its private
// screenshot bucket.
//
// The webhooks are open and their URLs ship in this bundle; what protects them
// is the caller's own session token, which the workflows ask Supabase Auth to
// validate (and public.is_admin(), for manage). The URL is not a secret, so it
// has a default here; VITE_N8N_WEBHOOK_BASE overrides it (e.g. for a test copy).

const WEBHOOK_BASE = (import.meta.env.VITE_N8N_WEBHOOK_BASE || 'https://cwsisecurity.app.n8n.cloud/webhook').replace(
  /\/+$/,
  '',
)
const RAISE_WEBHOOK = 'cwsi-raise-request'
const MANAGE_WEBHOOK = 'cwsi-manage-request'

const SEND_FAILED = "Couldn't send your request. Please try again; if it keeps failing, email the Braind team."
const SAVE_FAILED = "Couldn't save that. Please try again."

/**
 * Posts to a workflow with the caller's session token. A refusal comes back as
 * `{ ok: false, error }` in plain words; anything else (n8n's own "Error in
 * workflow", a network failure) becomes `fallback`.
 */
async function callWorkflow(path, body, fallback, json) {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) return { ok: false, error: 'Please sign in again.' }
  let res
  try {
    res = await fetch(`${WEBHOOK_BASE}/${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, ...(json ? { 'Content-Type': 'application/json' } : {}) },
      body,
    })
  } catch {
    return { ok: false, error: fallback }
  }
  const reply = await res.json().catch(() => null)
  const result = Array.isArray(reply) ? reply[0] : reply
  if (result?.ok === true && res.ok) return { ...result, ok: true, error: '' }
  const error = typeof result?.error === 'string' && result.error ? result.error : fallback
  return { ok: false, error }
}

/**
 * Sends the form to "CWSI Dashboard requests - raise", which saves it and posts
 * it to Slack. `requestId` stays the same for retries of one form.
 * `page` is { path, title } or null (the "this page" toggle turned off).
 * @returns {Promise<{ ok: true, ticket: string } | { ok: false, error: string }>}
 */
export async function sendRequest(f, { requestId, page }) {
  const body = new FormData()
  body.append(
    'payload',
    JSON.stringify({
      request_id: requestId,
      type: f.type,
      problem: f.problem.trim(),
      wanted: f.wanted.trim(),
      example: f.example.trim(),
      urgency: f.urgency,
      page,
    }),
  )
  // One field per file (screenshot_0 … screenshot_4), so n8n keeps each one.
  f.files.forEach((file, i) => body.append(`screenshot_${i}`, file, file.name))

  const r = await callWorkflow(RAISE_WEBHOOK, body, SEND_FAILED, false)
  if (r.ok && typeof r.ticket === 'string') return { ok: true, ticket: r.ticket }
  return { ok: false, error: r.ok ? SEND_FAILED : r.error }
}

/**
 * Changes a ticket's status or deletes it; its Slack message follows. Admins only.
 * body: { action: 'set_status', id, status } | { action: 'delete', id }
 * @returns {Promise<{ ok: true, warning: string|null } | { ok: false, error: string }>}
 */
export async function manageRequest(body) {
  const r = await callWorkflow(MANAGE_WEBHOOK, JSON.stringify(body), SAVE_FAILED, true)
  if (r.ok) return { ok: true, warning: typeof r.warning === 'string' ? r.warning : null }
  return { ok: false, error: r.error }
}

/** Signed links to a ticket's screenshots, for an hour. Admins only (storage policy). */
export async function screenshotUrls(paths) {
  if (!paths.length) return []
  const { data } = await supabase.storage.from('request-screenshots').createSignedUrls(paths, 3600)
  return (data ?? []).map((d) => d.signedUrl).filter(Boolean)
}

/** Every ticket the caller may read (admins: all), newest first. */
export async function fetchSupportRequests() {
  const { data, error } = await supabase
    .from('support_requests')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(500)
  if (error) return { items: [], error: error.message }
  return { items: data ?? [], error: null }
}

/**
 * Live changes to support_requests: a change by another admin, or a ticket
 * just raised, shows without a reload. Realtime keeps row security.
 * onChange gets { type: 'upsert', row } or { type: 'delete', id }.
 */
export function subscribeToSupportRequests(onChange) {
  // A fresh topic per subscription: realtime-js hands back an existing channel
  // with the same name, and React StrictMode subscribes, removes (async) and
  // subscribes again, which would add callbacks to an already-joined channel.
  const channel = supabase
    .channel(`support-requests-${Math.random().toString(36).slice(2)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'support_requests' }, (payload) => {
      if (payload.eventType === 'DELETE') {
        const id = payload.old?.id
        if (typeof id === 'number') onChange({ type: 'delete', id })
        return
      }
      onChange({ type: 'upsert', row: payload.new })
    })
    .subscribe()
  return () => {
    supabase.removeChannel(channel)
  }
}
