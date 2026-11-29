// Error monitoring (Sentry project "cwsi-dashboard", EU region).
//
// What is sent: uncaught errors, render crashes, failed data loads / saves (React Query)
// and failed exports, each tagged with the page area that failed. The signed-in staff
// email is attached so we know who hit it. Nothing else about the user is collected:
// no IP, cookies, headers, request/response bodies or URL query strings (Supabase
// queries carry their filters in the query string, so those are stripped everywhere).
//
// Active only in production builds, or locally with VITE_SENTRY_DEV=1 for testing.
// Every call is wrapped so monitoring can never break the dashboard.
import * as Sentry from '@sentry/react'

// Not a secret: a DSN only lets a browser send events to this one project.
const DSN = 'https://174d5b72a5cd9af771d8917de51df7c7@o4512259010658304.ingest.de.sentry.io/4512514867527760'

let started = false

function safeUrl(url) {
  try {
    const u = new URL(url, window.location.origin)
    return `${u.origin}${u.pathname}`
  } catch {
    return String(url).split('?')[0].split('#')[0]
  }
}

export function initSentry() {
  if (started) return
  if (!import.meta.env.PROD && import.meta.env.VITE_SENTRY_DEV !== '1') return
  started = true
  try {
    Sentry.init({
      dsn: DSN,
      // eslint-disable-next-line no-undef
      release: typeof __SENTRY_RELEASE__ === 'string' ? __SENTRY_RELEASE__ : undefined,
      environment: import.meta.env.PROD ? 'production' : 'development',
      dataCollection: {
        userInfo: false,
        cookies: false,
        httpHeaders: false,
        httpBodies: [],
        urlQueryParams: false,
        stackFrameVariables: false,
      },
      beforeBreadcrumb(b) {
        if (b.category === 'console') return null
        if ((b.category === 'fetch' || b.category === 'xhr') && typeof b.data?.url === 'string') {
          b.data.url = safeUrl(b.data.url)
        }
        if (b.category === 'navigation') {
          if (typeof b.data?.from === 'string') b.data.from = safeUrl(b.data.from)
          if (typeof b.data?.to === 'string') b.data.to = safeUrl(b.data.to)
        }
        return b
      },
      beforeSend(event) {
        if (event.request?.url) event.request.url = safeUrl(event.request.url)
        if (event.request) {
          delete event.request.query_string
          delete event.request.cookies
          delete event.request.headers
        }
        return event
      },
    })
    Sentry.setTag('host', window.location.host)
  } catch {
    /* monitoring must never break the app */
  }
}

// Signed-in staff member (email only), or null on sign-out.
export function setSentryUser(email) {
  if (!started) return
  try {
    Sentry.setUser(email ? { email } : null)
  } catch {
    /* ignore */
  }
}

function asError(err) {
  if (err instanceof Error) return err
  // Supabase/PostgREST errors can arrive as plain objects { message, code, details, hint }.
  const msg = (err && (err.message || err.error_description || err.error)) || String(err)
  const e = new Error(msg)
  if (err && err.code) e.code = err.code
  return e
}

function keyName(key) {
  const k = Array.isArray(key) ? key[0] : key
  return typeof k === 'string' ? k : 'unknown'
}

function scopeTags(key) {
  // Query keys carry the dashboard filters ({ region, quarter }) - useful, not sensitive.
  const out = {}
  for (const part of Array.isArray(key) ? key.slice(1) : []) {
    if (part && typeof part === 'object' && !Array.isArray(part)) {
      if (typeof part.region === 'string') out.region = part.region
      if (typeof part.quarter === 'string') out.quarter = part.quarter
    }
  }
  return out
}

// Report a handled failure with a readable title ("Data load failed: pipeline").
// kind: 'query' | 'mutation' | 'export'; name: what failed; extra: small, non-sensitive context.
export function reportError(kind, name, err, extra = {}) {
  if (!started) return
  try {
    const e = asError(err)
    const label = kind === 'query' ? 'Data load failed' : kind === 'mutation' ? 'Save failed' : 'Export failed'
    Sentry.withScope((scope) => {
      scope.setTag('failure', kind)
      scope.setTag('action', name)
      for (const [k, v] of Object.entries(extra.tags || {})) scope.setTag(k, v)
      if (e.code) scope.setTag('db_code', String(e.code))
      if (extra.context) scope.setContext('dashboard', extra.context)
      scope.setFingerprint([kind, name, e.code ? String(e.code) : e.message.slice(0, 80)])
      // Keep the real error (stack) but give the issue a readable title.
      const titled = new Error(e.message)
      titled.name = `${label}: ${name}`
      titled.stack = e.stack ? e.stack.replace(/^[^\n]*/, `${titled.name}: ${e.message}`) : undefined
      Sentry.captureException(titled)
    })
  } catch {
    /* ignore */
  }
}

// React Query hooks: every failed read or save in the dashboard passes through these.
export function onQueryError(error, query) {
  reportError('query', keyName(query?.queryKey), error, { tags: scopeTags(query?.queryKey) })
}
export function onMutationError(error, _vars, _ctx, mutation) {
  reportError('mutation', keyName(mutation?.options?.mutationKey), error)
}

export const SentryErrorBoundary = Sentry.ErrorBoundary
