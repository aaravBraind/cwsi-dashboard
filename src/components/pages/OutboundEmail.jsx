import { useState } from 'react'
import QuarterPills from '../QuarterPills'
import { Loading, ErrorState, EmptyState } from '../States'
import { useLemlist } from '../../hooks/useDashboardData'
import { useFilters } from '../../filters/FilterContext'
import { num } from '../../data/format'
import { REPORTING_YEAR } from '../../data/constants'
import OutreachSection from './Outreach'

// Outbound Email — one page, two tools, never mixed.
// CWSI sent outbound email from Outreach.io until 1 Dec 2026 and from lemlist after that.
// Each tool keeps its own figures and its own basis (Outreach = lifetime per-sequence snapshot,
// lemlist = dated daily activity), so the page switches between them instead of adding them up.
const SOURCES = [
  { key: 'lemlist', label: 'lemlist', sub: 'from Dec 2026' },
  { key: 'outreach', label: 'Outreach.io', sub: 'to 1 Dec 2026' },
]

export default function OutboundEmail() {
  const { filters } = useFilters()
  // 2026 is Outreach's year (lemlist only starts in December); from 2027 lemlist is the source.
  const [source, setSource] = useState(filters.year >= 2027 ? 'lemlist' : 'outreach')

  return (
    <>
      <div className="page-head">
        <div>
          <div className="page-title">Outbound <span className="accent">Email</span></div>
          <div className="page-sub">
            Outbound email campaigns · people reached, replies and the meetings that followed · FY{REPORTING_YEAR}
          </div>
        </div>
        <QuarterPills />
      </div>

      <div className="filters" style={{ marginBottom: 18 }}>
        <div className="filter" title="CWSI moved outbound email from Outreach.io to lemlist in December 2026. Each tool's figures are shown on their own and never added together.">
          <span className="label">Source</span>
          <div className="quarter-pills" role="group" aria-label="Outbound email tool">
            {SOURCES.map((s) => (
              <button key={s.key} type="button" className={source === s.key ? 'on' : ''} onClick={() => setSource(s.key)}>
                {s.label} <span style={{ opacity: 0.6, fontWeight: 400 }}>· {s.sub}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {source === 'outreach' ? <OutreachSection /> : <LemlistSection />}
    </>
  )
}

const rate = (n, d) => (d > 0 ? `${((n / d) * 100).toFixed(1)}%` : '—')

function LemlistSection() {
  const q = useLemlist()
  return (
    <>
      <div className="callout" style={{ marginBottom: 18 }}>
        <div className="callout-icn">
          <svg className="icon icon-lg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" /><line x1="12" y1="16" x2="12" y2="12" /><line x1="12" y1="8" x2="12.01" y2="8" /></svg>
        </div>
        <div className="callout-body">
          <strong>lemlist</strong> is CWSI's outbound email tool from December 2026 (Outreach.io history up to
          1 Dec 2026 is under the other source and is not added in here). Figures are <strong>dated activity</strong>,
          so they follow the quarter you select. Only CWSI's own campaigns are counted; staff drafts and test
          campaigns are left out. <strong>Opens and clicks are not tracked</strong> (tracking is switched off in
          lemlist), so the headline rate is <strong>replies</strong>. lemlist campaigns are named by language
          (EN / NL), not by region, so these figures are <strong>not split by region yet</strong>.
        </div>
      </div>

      {q.isLoading && <Loading label="Loading lemlist campaigns…" />}
      {q.isError && <ErrorState error={q.error} />}
      {q.data && <LemlistBody d={q.data} />}
    </>
  )
}

function LemlistBody({ d }) {
  if (d.regionScoped) {
    return <EmptyState message="lemlist figures are not split by region yet, so they show under All Regions only." />
  }
  if (!d.campaigns.length) return <EmptyState message="No lemlist campaigns loaded yet." />
  const t = d.total
  return (
    <>
      {!d.anySent && (
        <div className="callout" style={{ marginBottom: 18 }}>
          <div className="callout-body">
            <strong>Nothing has been sent from lemlist yet.</strong> {num(d.campaigns.length)} campaigns are set up
            and waiting to go live; figures appear here from the first send.
          </div>
        </div>
      )}

      <div className="kpis cols-4">
        <Kpi label="People reached" val={num(t.leads_reached)} sub={`${num(t.emails_sent)} emails sent`} />
        <Kpi label="Emails delivered" val={num(t.emails_delivered)} sub={`${num(t.emails_bounced)} bounced · ${rate(t.emails_bounced, t.emails_sent)} of sent`} />
        <Kpi label="People who replied" val={num(t.leads_replied)} sub={`${rate(t.leads_replied, t.leads_reached)} of people reached`} />
        <Kpi label="Unsubscribed" val={num(t.leads_unsubscribed)} sub={`${num(t.leads_interested)} marked interested`} />
      </div>

      <div className="panel">
        <div className="panel-head">
          <div className="left">
            <div className="panel-title">Campaigns</div>
            <div className="panel-sub">Selected period · people reached and replied are people, emails are messages · opens and clicks not tracked</div>
          </div>
          <span className="chip blue">{num(d.campaigns.length)} campaigns</span>
        </div>
        <div className="panel-body no-pad">
          <table className="tbl">
            <thead>
              <tr>
                <th>Campaign</th>
                <th>Language</th>
                <th>Status</th>
                <th className="r">People reached</th>
                <th className="r">Emails delivered</th>
                <th className="r">Replied</th>
                <th className="r">Reply rate</th>
                <th className="r">Bounced</th>
                <th className="r">Unsubscribed</th>
              </tr>
            </thead>
            <tbody>
              {d.campaigns.map((c) => (
                <tr key={c.campaign_id}>
                  <td>{c.campaign_name}</td>
                  <td>{c.language || '—'}</td>
                  <td style={{ textTransform: 'capitalize' }}>{c.status || '—'}</td>
                  <td className="r">{num(c.leads_reached)}</td>
                  <td className="r">{num(c.emails_delivered)}</td>
                  <td className="r">{num(c.leads_replied)}</td>
                  <td className="r">{rate(c.leads_replied, c.leads_reached)}</td>
                  <td className="r">{num(c.emails_bounced)}</td>
                  <td className="r">{num(c.leads_unsubscribed)}</td>
                </tr>
              ))}
              <tr style={{ fontWeight: 600 }}>
                <td colSpan={3}>Total</td>
                <td className="r">{num(t.leads_reached)}</td>
                <td className="r">{num(t.emails_delivered)}</td>
                <td className="r">{num(t.leads_replied)}</td>
                <td className="r">{rate(t.leads_replied, t.leads_reached)}</td>
                <td className="r">{num(t.emails_bounced)}</td>
                <td className="r">{num(t.leads_unsubscribed)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {d.steps.length > 0 && (
        <div className="panel">
          <div className="panel-head">
            <div className="left">
              <div className="panel-title">By sequence step</div>
              <div className="panel-sub">Selected period · each campaign's steps in order (emails and LinkedIn tasks)</div>
            </div>
          </div>
          <div className="panel-body no-pad">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Campaign</th>
                  <th className="r">Step</th>
                  <th>Type</th>
                  <th className="r">Sent</th>
                  <th className="r">Delivered</th>
                  <th className="r">Replied</th>
                  <th className="r">Bounced</th>
                  <th className="r">Unsubscribed</th>
                </tr>
              </thead>
              <tbody>
                {d.steps.map((s) => (
                  <tr key={`${s.campaign_id}-${s.step_index}`}>
                    <td>{s.campaign_name}</td>
                    <td className="r">{s.step_index}</td>
                    <td>{s.task_type === 'manual' ? 'LinkedIn task' : s.task_type || '—'}</td>
                    <td className="r">{num(s.sent)}</td>
                    <td className="r">{num(s.delivered)}</td>
                    <td className="r">{num(s.replied)}</td>
                    <td className="r">{num(s.bounced)}</td>
                    <td className="r">{num(s.unsubscribed)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  )
}

function Kpi({ label, val, sub }) {
  return (
    <div className="kpi">
      <div className="kpi-label">{label}</div>
      <div className="kpi-val">{val}</div>
      <div className="kpi-sub"><span className="kpi-target">{sub}</span></div>
    </div>
  )
}
