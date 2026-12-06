import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { I, Icon } from './icons'
import { useAuth } from '../auth/AuthContext'
import { buildPath, locationTitle } from '../lib/appLocation'
import {
  IMAGE_TYPES,
  MAX,
  TYPE_LABEL,
  URGENCY_LABEL,
  checkForm,
  emptyForm,
  imageProblem,
  newRequestId,
  onThisPageLabel,
  pastedImageName,
  userDisplayName,
} from '../lib/raiseRequest'
import { fetchSupportRequests, sendRequest, subscribeToSupportRequests } from '../lib/supportRequestsApi'

// ─────────────────────────────────────────────────────────────────────────────
// "Raise a request": one right-hand panel for the whole app, opened from the
// sidebar and the topbar. It stays mounted, so what's typed survives closing
// it, until it's sent or the page is reloaded.
//
// The provider also holds the live list of tickets (Realtime on
// support_requests), shared by the sidebar's open count and the Requests page.
// ─────────────────────────────────────────────────────────────────────────────
const RaiseRequestContext = createContext(null)
const SupportRequestsContext = createContext(null)

export function useRaiseRequest() {
  const ctx = useContext(RaiseRequestContext)
  if (!ctx) throw new Error('useRaiseRequest must be used inside <RaiseRequestProvider>')
  return ctx
}

export function useSupportRequests() {
  const ctx = useContext(SupportRequestsContext)
  if (!ctx) throw new Error('useSupportRequests must be used inside <RaiseRequestProvider>')
  return ctx
}

/**
 * Every ticket the signed-in person may read (everyone is an admin today, so
 * all of them), kept live: a ticket raised or changed by someone else shows
 * without a reload.
 */
function useLiveSupportRequests() {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    let cancelled = false
    fetchSupportRequests().then((res) => {
      if (cancelled) return
      setItems(res.items)
      setError(res.error)
      setLoading(false)
    })
    const unsubscribe = subscribeToSupportRequests((change) => {
      if (change.type === 'delete') {
        setItems((prev) => prev.filter((r) => r.id !== change.id))
        return
      }
      setItems((prev) =>
        [change.row, ...prev.filter((r) => r.id !== change.row.id)].sort((a, b) =>
          b.created_at.localeCompare(a.created_at),
        ),
      )
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  /** Applies a change on screen before Realtime confirms it (null: deleted). */
  const patch = useCallback((id, change) => {
    setItems((prev) => (change ? prev.map((r) => (r.id === id ? { ...r, ...change } : r)) : prev.filter((r) => r.id !== id)))
  }, [])

  return { items, loading, error, patch }
}

/** `location` is where the person is now: { page, region, quarter }. */
export function RaiseRequestProvider({ location, children }) {
  const [open, setOpen] = useState(false)
  const openRaiseRequest = useCallback(() => setOpen(true), [])
  const close = useCallback(() => setOpen(false), [])
  const value = useMemo(() => ({ openRaiseRequest }), [openRaiseRequest])
  const requests = useLiveSupportRequests()
  return (
    <RaiseRequestContext.Provider value={value}>
      <SupportRequestsContext.Provider value={requests}>
        {children}
        <RaiseRequestPanel open={open} onClose={close} location={location} />
      </SupportRequestsContext.Provider>
    </RaiseRequestContext.Provider>
  )
}

/** A row of mutually exclusive choices. */
function Choice({ label, options, value, onChange }) {
  return (
    <fieldset className="rr-field">
      <legend className="rr-label">{label}</legend>
      <div className="rr-choice" role="radiogroup" aria-label={label}>
        {Object.keys(options).map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={value === k}
            className={value === k ? 'on' : ''}
            onClick={() => onChange(k)}
          >
            {options[k]}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

function RaiseRequestPanel({ open, onClose, location }) {
  const { user } = useAuth()
  const [form, setForm] = useState(emptyForm)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null) // { ok, text }
  // One id per form: a retry after a timeout or a double click never makes a second ticket.
  const [requestId, setRequestId] = useState(newRequestId)
  const fileInputRef = useRef(null)
  const panelRef = useRef(null)

  const senderName = userDisplayName(user)
  const pagePath = buildPath(location)
  const pageTitle = locationTitle(location)

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))

  // Focus moves into the panel when it opens (only then, never while typing).
  useEffect(() => {
    if (open) panelRef.current?.focus()
  }, [open])

  // Escape closes, but not while sending.
  useEffect(() => {
    if (!open) return
    const onKey = (e) => e.key === 'Escape' && !busy && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, busy, onClose])

  /** Adds images, skipping anything that isn't one and saying why. */
  const addFiles = (incoming) => {
    if (incoming.length === 0) return
    const room = MAX.images - form.files.length
    const accepted = []
    let problem = null
    incoming.forEach((file, i) => {
      const p = imageProblem(file)
      if (p) problem = p
      else if (accepted.length < room) {
        const named =
          file.name && file.name !== 'image.png'
            ? file
            : new File([file], pastedImageName(file.type, form.files.length + i), { type: file.type })
        accepted.push(named)
      } else problem = `Attach at most ${MAX.images} screenshots.`
    })
    if (accepted.length) set('files', [...form.files, ...accepted])
    setMsg(problem ? { ok: false, text: problem } : null)
  }

  const onPaste = (e) => {
    const images = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith('image/'))
    if (images.length === 0) return // plain text pastes as normal
    e.preventDefault()
    addFiles(images)
  }

  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    const problem = checkForm(form)
    if (problem) {
      setMsg({ ok: false, text: problem })
      return
    }
    setBusy(true)
    setMsg(null)
    const res = await sendRequest(form, {
      requestId,
      page: form.onThisPage ? { path: pagePath, title: pageTitle } : null,
    })
    setBusy(false)
    if (res.ok) {
      setMsg({ ok: true, text: `Request ${res.ticket} sent. The Braind team has it.` })
      setForm(emptyForm())
      setRequestId(newRequestId())
    } else {
      setMsg({ ok: false, text: res.error })
    }
  }

  if (!open) return null

  return createPortal(
    <div className="sheet-backdrop" onMouseDown={busy ? undefined : onClose}>
      <aside
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rr-title"
        tabIndex={-1}
        ref={panelRef}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="sheet-head">
          <div>
            <div className="sheet-title" id="rr-title">Raise a request</div>
            <div className="sheet-sub">
              Goes straight to the Braind team as a ticket. For something broken right now, also email us.
            </div>
          </div>
          <button className="modal-x" onClick={onClose} disabled={busy} aria-label="Close">
            ×
          </button>
        </div>

        <form id="raise-request-form" className="sheet-body" onSubmit={submit} onPaste={onPaste} noValidate>
          <Choice label="What kind of request?" options={TYPE_LABEL} value={form.type} onChange={(v) => set('type', v)} />

          <div className="rr-field">
            <label className="rr-label" htmlFor="rr-problem">
              What&apos;s the problem?
            </label>
            <div className="rr-textbox">
              <textarea
                id="rr-problem"
                rows={4}
                value={form.problem}
                maxLength={MAX.problem}
                onChange={(e) => set('problem', e.target.value)}
              />
              <div className="rr-textbox-bar">
                <button
                  type="button"
                  className="rr-attach"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={form.files.length >= MAX.images}
                >
                  <Icon className="icon-sm icon">{I.paperclip}</Icon>
                  Attach screenshot
                </button>
                <span className="rr-hint">
                  or paste with <kbd>Ctrl</kbd>+<kbd>V</kbd>
                </span>
              </div>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept={IMAGE_TYPES.join(',')}
              multiple
              hidden
              onChange={(e) => {
                addFiles(Array.from(e.target.files ?? []))
                e.target.value = ''
              }}
            />
            {form.files.length > 0 ? (
              <ScreenshotList files={form.files} onRemove={(i) => set('files', form.files.filter((_, j) => j !== i))} />
            ) : (
              <p className="rr-note">Screenshots help: PNG, JPG or WebP, up to 5 MB each.</p>
            )}
          </div>

          <div className="rr-field">
            <label className="rr-label" htmlFor="rr-wanted">
              What should happen instead?
            </label>
            <textarea
              id="rr-wanted"
              className="rr-input"
              rows={3}
              value={form.wanted}
              maxLength={MAX.wanted}
              onChange={(e) => set('wanted', e.target.value)}
            />
          </div>

          <div className="rr-field">
            <label className="rr-label" htmlFor="rr-example">
              Example <span className="rr-optional">(optional)</span>
            </label>
            <input
              id="rr-example"
              className="rr-input"
              value={form.example}
              maxLength={MAX.example}
              placeholder="A campaign, deal or figure that shows it"
              onChange={(e) => set('example', e.target.value)}
            />
          </div>

          <Choice label="How urgent?" options={URGENCY_LABEL} value={form.urgency} onChange={(v) => set('urgency', v)} />

          <div className="rr-toggle-row">
            <button
              id="rr-on-this-page"
              type="button"
              role="switch"
              aria-checked={form.onThisPage}
              className={`rr-switch${form.onThisPage ? ' on' : ''}`}
              onClick={() => set('onThisPage', !form.onThisPage)}
            >
              <span />
            </button>
            <div>
              <label className="rr-toggle-label" htmlFor="rr-on-this-page">
                {onThisPageLabel(form.type)}
              </label>
              <p className="rr-note">{form.onThisPage ? pageTitle : "The page won't be sent."}</p>
            </div>
          </div>

          {senderName && <p className="rr-note">Sent as {senderName}</p>}

          {msg && (
            <div role={msg.ok ? 'status' : 'alert'} className={`auth-alert ${msg.ok ? 'notice' : 'error'}`}>
              {msg.text}
            </div>
          )}
        </form>

        <div className="sheet-foot">
          <button className="btn" type="button" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn primary" type="submit" form="raise-request-form" disabled={busy}>
            <Icon className="icon-sm icon">{I.send}</Icon>
            {busy ? 'Sending…' : 'Send request'}
          </button>
        </div>
      </aside>
    </div>,
    document.body,
  )
}

/** A stable key per attached file, so removing one doesn't remount the rest. */
const fileKeys = new WeakMap()
let nextFileKey = 0
const keyFor = (file) => {
  if (!fileKeys.has(file)) fileKeys.set(file, nextFileKey++)
  return fileKeys.get(file)
}

/** Thumbnails of the attached screenshots, each with a remove button. */
function ScreenshotList({ files, onRemove }) {
  return (
    <ul className="rr-shots" aria-label="Attached screenshots">
      {files.map((file, i) => (
        <li key={keyFor(file)}>
          <Thumbnail file={file} />
          <button type="button" className="rr-shot-x" onClick={() => onRemove(i)} aria-label={`Remove ${file.name}`}>
            <Icon className="icon-sm icon">{I.x}</Icon>
          </button>
        </li>
      ))}
    </ul>
  )
}

/**
 * One screenshot, opening full size in a new tab. The object URL is made and
 * revoked in the same effect, so StrictMode's double mount can't break it.
 */
function Thumbnail({ file }) {
  const linkRef = useRef(null)
  const imgRef = useRef(null)
  useEffect(() => {
    const url = URL.createObjectURL(file)
    if (linkRef.current) linkRef.current.href = url
    if (imgRef.current) imgRef.current.src = url
    return () => URL.revokeObjectURL(url)
  }, [file])
  return (
    <a ref={linkRef} target="_blank" rel="noreferrer" title={file.name}>
      <img ref={imgRef} alt={file.name} />
    </a>
  )
}
