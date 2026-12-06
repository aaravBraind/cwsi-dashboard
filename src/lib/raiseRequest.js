// "Raise a request" (Braind dashboard-ticketing, 6 Dec 2026): anyone signed in
// to the CWSI dashboard sends a bug, change or idea, with screenshots and the
// page (with its region and quarter) it was on. It is saved in
// public.support_requests (supabase/migrations/20261206000000_support_requests.sql)
// and posted to #int-cwsi-mktg-dashboard as "CWSI Dashboard requests" through
// n8n's Slack bot. Tickets are seen and closed on the Requests page.
//
// Same form as Braind's other dashboards, so every one is triaged the same way.
// CWSI has no sign-off step (decided 6 Dec 2026).
//
// Pure: no Supabase import, so scripts/test-raise-request.mjs can run it.
// The calls to the n8n workflows are in ./supportRequestsApi.js.

export const TYPE_LABEL = {
  bug: "Something's wrong",
  change: 'Change something',
  idea: 'New idea',
}

export const URGENCY_LABEL = {
  today: 'Today',
  week: 'This week',
  whenever: 'When possible',
}

/** `wont_do` is the stored value; people see "Not planned". */
export const STATUS_LABEL = {
  open: 'Open',
  fixed: 'Fixed',
  wont_do: 'Not planned',
}

/**
 * @typedef {{ type: 'bug'|'change'|'idea'|null, problem: string, wanted: string, example: string,
 *   urgency: 'today'|'week'|'whenever'|null, files: File[], onThisPage: boolean }} RequestForm
 */

/** @returns {RequestForm} */
export const emptyForm = () => ({
  type: null,
  problem: '',
  wanted: '',
  example: '',
  urgency: null,
  files: [],
  // Send the page it was raised from. On by default.
  onThisPage: true,
})

export const MAX = { problem: 2000, wanted: 2000, example: 500, imageBytes: 5 * 1024 * 1024, images: 5 }
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp']

/** Why an image can't be attached, or null when it can. */
export function imageProblem(file) {
  if (!IMAGE_TYPES.includes(file.type)) return 'Screenshots must be PNG, JPG or WebP images.'
  if (file.size === 0) return 'That screenshot is empty.'
  if (file.size > MAX.imageBytes) return 'Each screenshot must be 5 MB or smaller.'
  return null
}

/** The first problem with the form in plain words, or null when it can be sent. */
export function checkForm(f) {
  const problem = f.problem.trim()
  const wanted = f.wanted.trim()
  if (!f.type) return 'Choose what kind of request it is.'
  if (!problem) return 'Describe the problem.'
  if (problem.length > MAX.problem) return `"What's the problem?" is too long (max ${MAX.problem} characters).`
  if (!wanted) return 'Say what should happen instead.'
  if (wanted.length > MAX.wanted) return `"What should happen instead?" is too long (max ${MAX.wanted} characters).`
  if (f.example.trim().length > MAX.example) return `"Example" is too long (max ${MAX.example} characters).`
  if (f.files.length > MAX.images) return `Attach at most ${MAX.images} screenshots.`
  for (const file of f.files) {
    const p = imageProblem(file)
    if (p) return p
  }
  if (!f.urgency) return 'Choose how urgent it is.'
  return null
}

/** A pasted image arrives as "image.png"; give it a name that says when. */
export function pastedImageName(type, index, now = new Date()) {
  const sub = type.split('/')[1]
  const ext = sub === 'jpeg' ? 'jpg' : sub || 'png'
  const stamp = now.toISOString().slice(0, 19).replace(/[:T]/g, '-')
  return `screenshot-${stamp}${index ? `-${index + 1}` : ''}.${ext}`
}

/**
 * The name shown for a signed-in person everywhere a ticket names someone:
 * their full name, else their name, else one made from the email
 * ("margot.vanlaet@x" → "Margot Vanlaet"). The n8n workflows use the same rule
 * (workflows/assets/support_requests.js), so the form's "Sent as" and an
 * admin's "Fixed by" match what Slack says.
 */
export function userDisplayName(user) {
  const meta = user?.user_metadata ?? {}
  for (const key of ['full_name', 'name']) {
    const v = meta[key]
    if (typeof v === 'string' && v.trim()) return v.trim()
  }
  return (user?.email ?? '')
    .split('@')[0]
    .split(/[._-]/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join(' ')
}

/** The toggle's label: errors happen on a page; changes and ideas are about one. */
export const onThisPageLabel = (type) =>
  type === 'bug' || !type ? 'The error was on this page' : "It's about this page"

/** A fresh id for one form, so a retry or double click never makes two tickets. */
export const newRequestId = () => crypto.randomUUID()

/**
 * Who last changed the status, as the Requests page says it. A change made in
 * Slack is the Braind team's; a Slack handle means nothing to CWSI.
 */
export function statusChangeText(r) {
  if (!r.status_changed_at) return null
  const what = r.status === 'open' ? 'Reopened' : STATUS_LABEL[r.status]
  const by =
    r.status_source === 'slack' ? ' by the Braind team' : r.status_changed_by ? ` by ${r.status_changed_by}` : ''
  return `${what}${by}`
}

/** Counts per filter for the Requests page. */
export function countByStatus(items) {
  const c = { open: 0, fixed: 0, wont_do: 0, all: items.length }
  for (const r of items) if (r.status in c) c[r.status] += 1
  return c
}
