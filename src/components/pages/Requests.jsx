import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { I, Icon } from '../icons'
import { useAuth } from '../../auth/AuthContext'
import { useRaiseRequest, useSupportRequests } from '../RaiseRequest'
import {
  STATUS_LABEL,
  TYPE_LABEL,
  URGENCY_LABEL,
  countByStatus,
  statusChangeText,
  userDisplayName,
} from '../../lib/raiseRequest'
import { manageRequest, screenshotUrls } from '../../lib/supportRequestsApi'

// Requests: every ticket raised with "Raise a request", kept live (Realtime on
// support_requests), so a ticket raised or closed by someone else shows without
// a reload. Everyone signed in is an admin (decided 6 Dec 2026): they all see
// every ticket and can close or delete it. The server checks that again
// (public.is_admin() in the "manage" workflow), and row security on the table
// would show anyone who isn't an admin only their own tickets.

const FILTERS = ['open', 'fixed', 'wont_do', 'all']

const when = (iso) =>
  new Date(iso).toLocaleString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  })
const shortWhen = (iso) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

const STATUS_CHIP = { open: 'blue', fixed: 'green', wont_do: 'neu' }
const StatusChip = ({ status }) => <span className={`chip ${STATUS_CHIP[status] || 'neu'}`}>{STATUS_LABEL[status]}</span>
const UrgencyChip = ({ urgency }) => (
  <span className={`chip ${urgency === 'today' ? 'red' : urgency === 'week' ? 'amber' : 'neu'}`}>{URGENCY_LABEL[urgency]}</span>
)

export default function Requests({ onOpenLocation }) {
  const { items, loading, error, patch } = useSupportRequests()
  const { openRaiseRequest } = useRaiseRequest()
  const [filter, setFilter] = useState('open')
  const [openId, setOpenId] = useState(null)
  // After a delete the detail panel is gone, so its result is said on the page.
  const [pageNote, setPageNote] = useState(null)

  const counts = countByStatus(items)
  const shown = filter === 'all' ? items : items.filter((r) => r.status === filter)
  const selected = items.find((r) => r.id === openId) ?? null

  return (
    <>
      <div className="page-head">
        <div>
          <div className="page-title">Requests</div>
          <div className="page-sub">
            Bugs, changes and ideas raised with &ldquo;Raise a request&rdquo;. Each one also goes to the Braind team in
            Slack. Mark it fixed or not planned once it&apos;s dealt with.
          </div>
        </div>
        <div className="page-head-actions">
          <button className="btn primary" onClick={openRaiseRequest}>
            <Icon className="icon-sm icon">{I.lifebuoy}</Icon>
            Raise a request
          </button>
        </div>
      </div>

      {pageNote && (
        <div role={pageNote.ok ? 'status' : 'alert'} className={`auth-alert ${pageNote.ok ? 'notice' : 'error'}`}>
          {pageNote.text}
        </div>
      )}

      <div className="panel">
        <div className="panel-head">
          <div className="rq-filters" role="tablist" aria-label="Show requests">
            {FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                role="tab"
                aria-selected={filter === f}
                className={filter === f ? 'on' : ''}
                onClick={() => setFilter(f)}
              >
                {f === 'all' ? 'All' : STATUS_LABEL[f]}
                <span className="rq-count">{counts[f]}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="panel-body no-pad">
          {error && (
            <div className="auth-alert error" role="alert" style={{ margin: 16 }}>
              Couldn&apos;t load requests: {error}
            </div>
          )}
          {loading ? (
            <p className="rq-empty">Loading requests…</p>
          ) : shown.length === 0 ? (
            <div className="rq-empty">
              <Icon className="icon">{I.inbox}</Icon>
              <strong>{filter === 'open' ? 'Nothing open' : 'No requests here'}</strong>
              <span>{filter === 'open' ? 'Every request has been dealt with.' : 'Requests show here once they are raised.'}</span>
            </div>
          ) : (
            <table className="tbl rq-table">
              <thead>
                <tr>
                  <th style={{ width: 56 }}>#</th>
                  <th>Request</th>
                  <th>Urgency</th>
                  <th>Raised</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr
                    key={r.id}
                    tabIndex={0}
                    className="rq-row"
                    onClick={() => setOpenId(r.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        setOpenId(r.id)
                      }
                    }}
                  >
                    <td className="mono mono-d">{r.id}</td>
                    <td className="rq-what">
                      <span className="rq-type">{TYPE_LABEL[r.type]}</span>
                      <span className="rq-problem">{r.problem}</span>
                    </td>
                    <td>
                      <UrgencyChip urgency={r.urgency} />
                    </td>
                    <td className="rq-who">
                      <span>{r.reporter_name ?? r.reporter_email ?? 'Unknown'}</span>
                      <span className="rq-type">{shortWhen(r.created_at)}</span>
                    </td>
                    <td>
                      <StatusChip status={r.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <RequestDetail
        request={selected}
        onClose={() => setOpenId(null)}
        onChanged={patch}
        onDeleted={(id, warning) =>
          setPageNote({ ok: !warning, text: warning ? `Request #${id}: ${warning}` : `Request #${id} deleted.` })
        }
        onOpenLocation={(path) => {
          setOpenId(null)
          onOpenLocation(path)
        }}
      />
    </>
  )
}

function Row({ label, children }) {
  return (
    <div className="rq-detail-row">
      <div className="rr-label">{label}</div>
      <div>{children}</div>
    </div>
  )
}

/** One ticket in full, with its screenshots and the status actions. */
function RequestDetail({ request: r, onClose, onChanged, onDeleted, onOpenLocation }) {
  const { user } = useAuth()
  const [busy, setBusy] = useState(null) // 'fixed' | 'wont_do' | 'open' | 'delete'
  // Tied to the ticket it's about, so it doesn't show on the next one opened.
  const [noteFor, setNoteFor] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [shots, setShots] = useState(null)

  const requestId = r?.id
  const paths = r?.screenshots?.join('|') ?? ''
  const note = noteFor && noteFor.id === requestId ? noteFor : null
  const setNote = (n) => requestId != null && setNoteFor({ id: requestId, ...n })

  useEffect(() => {
    if (requestId == null || !paths) return
    let cancelled = false
    screenshotUrls(paths.split('|')).then((urls) => {
      if (!cancelled) setShots({ id: requestId, urls })
    })
    return () => {
      cancelled = true
    }
  }, [requestId, paths])
  const urls = shots && shots.id === requestId ? shots.urls : []

  useEffect(() => {
    if (requestId == null) return
    const onKey = (e) => e.key === 'Escape' && busy == null && (confirmDelete ? setConfirmDelete(false) : onClose())
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [requestId, busy, confirmDelete, onClose])

  if (!r) return null

  async function setStatus(status) {
    setBusy(status)
    const res = await manageRequest({ action: 'set_status', id: r.id, status })
    setBusy(null)
    if (!res.ok) {
      setNote({ ok: false, text: res.error })
      return
    }
    onChanged(r.id, {
      status,
      status_changed_at: new Date().toISOString(),
      status_changed_by: userDisplayName(user) || null,
      status_source: 'app',
    })
    setNote({ ok: !res.warning, text: res.warning ?? `Request #${r.id}: ${STATUS_LABEL[status]}` })
  }

  async function remove() {
    setBusy('delete')
    const res = await manageRequest({ action: 'delete', id: r.id })
    setBusy(null)
    setConfirmDelete(false)
    if (!res.ok) {
      setNote({ ok: false, text: res.error })
      return
    }
    onClose()
    onChanged(r.id, null)
    onDeleted(r.id, res.warning)
  }

  const changed = statusChangeText(r)

  return createPortal(
    <div className="sheet-backdrop" onMouseDown={busy == null ? onClose : undefined}>
      <aside
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rq-title"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="sheet-head">
          <div>
            <div className="sheet-title" id="rq-title">
              Request #{r.id}: {TYPE_LABEL[r.type]}
            </div>
            <div className="sheet-sub">
              Raised by {r.reporter_name ?? r.reporter_email ?? 'Unknown'} on {when(r.created_at)}
            </div>
          </div>
          <button className="modal-x" onClick={onClose} disabled={busy != null} aria-label="Close">
            ×
          </button>
        </div>

        <div className="sheet-body">
          <div className="rq-badges">
            <StatusChip status={r.status} />
            <UrgencyChip urgency={r.urgency} />
            {changed && r.status_changed_at && (
              <span className="rr-note">
                {changed} on {when(r.status_changed_at)}
              </span>
            )}
          </div>

          <Row label="What's the problem?">
            <p className="rq-text">{r.problem}</p>
          </Row>
          <Row label="What should happen instead?">
            <p className="rq-text">{r.wanted}</p>
          </Row>
          {r.example && <Row label="Example">{r.example}</Row>}
          <Row label="Where">
            {r.page_path ? (
              <a
                className="rq-link"
                href={r.page_path}
                onClick={(e) => {
                  e.preventDefault()
                  onOpenLocation(r.page_path)
                }}
              >
                {r.page_title ?? r.page_path}
              </a>
            ) : (
              <span className="rr-note">Not given</span>
            )}
          </Row>
          <Row label="Slack">
            {r.slack_url ? (
              <a className="rq-link" href={r.slack_url} target="_blank" rel="noreferrer">
                Open the message in #int-cwsi-mktg-dashboard <Icon className="icon-sm icon">{I.external}</Icon>
              </a>
            ) : r.slack_error ? (
              <span className="rq-error">Not posted: {r.slack_error}</span>
            ) : (
              <span className="rr-note">No link yet</span>
            )}
          </Row>

          {r.screenshots?.length > 0 && (
            <Row label={`Screenshots (${r.screenshots.length})`}>
              <div className="rr-shots">
                {urls.length === 0 && <span className="rr-note">Loading…</span>}
                {urls.map((url, i) => (
                  <a key={url} href={url} target="_blank" rel="noreferrer">
                    <img src={url} alt={`Screenshot ${i + 1}`} />
                  </a>
                ))}
              </div>
            </Row>
          )}

          {note && (
            <div role={note.ok ? 'status' : 'alert'} className={`auth-alert ${note.ok ? 'notice' : 'error'}`}>
              {note.text}
            </div>
          )}
        </div>

        <div className="sheet-foot rq-foot">
          <button className="btn rq-danger" disabled={busy != null} onClick={() => setConfirmDelete(true)}>
            <Icon className="icon-sm icon">{I.trash}</Icon>
            Delete
          </button>
          <div className="rq-foot-right">
            {r.status === 'open' ? (
              <>
                <button className="btn" disabled={busy != null} onClick={() => setStatus('wont_do')}>
                  <Icon className="icon-sm icon">{I.x}</Icon>
                  {busy === 'wont_do' ? 'Saving…' : 'Not planned'}
                </button>
                <button className="btn primary" disabled={busy != null} onClick={() => setStatus('fixed')}>
                  <Icon className="icon-sm icon">{I.check}</Icon>
                  {busy === 'fixed' ? 'Saving…' : 'Mark fixed'}
                </button>
              </>
            ) : (
              <button className="btn" disabled={busy != null} onClick={() => setStatus('open')}>
                <Icon className="icon-sm icon">{I.rotate}</Icon>
                {busy === 'open' ? 'Saving…' : 'Reopen'}
              </button>
            )}
          </div>
        </div>
      </aside>

      {confirmDelete && (
        <div className="modal-backdrop" onMouseDown={(e) => (e.stopPropagation(), busy == null && setConfirmDelete(false))}>
          <div className="modal" role="alertdialog" aria-labelledby="rq-del-title" onMouseDown={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <div className="modal-title" id="rq-del-title">
                  Delete request #{r.id}?
                </div>
                <div className="modal-sub">
                  It is removed from the dashboard with its screenshots, and its Slack message says it was deleted.
                  This can&apos;t be undone.
                </div>
              </div>
            </div>
            <div className="modal-foot">
              <button className="btn" disabled={busy != null} onClick={() => setConfirmDelete(false)}>
                Cancel
              </button>
              <button className="btn rq-danger-solid" disabled={busy != null} onClick={remove}>
                <Icon className="icon-sm icon">{I.trash}</Icon>
                {busy === 'delete' ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body,
  )
}
