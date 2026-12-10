import { I } from './icons'
import { useFilters } from '../filters/FilterContext'
import { useRaiseRequest, useSupportRequests } from './RaiseRequest'

const NAV = [
  { group: 'Performance' },
  { page: 'overview', label: 'Overview', icon: I.grid, badge: { kind: 'live', text: 'Live' } },
  { page: 'kpi', label: 'KPI Tracker', icon: I.chart, badge: { kind: 'num', text: '28' } },
  { page: 'budget', label: 'Marketing Budget', icon: I.euro },
  { page: 'pipeline', label: 'Pipeline Report', icon: I.target },
  { page: 'campaigns', label: 'Campaigns', icon: I.trend, badge: { kind: 'live', text: 'New' } },
  { divider: true },
  { group: 'Channels' },
  { page: 'ch-linkedin', label: 'LinkedIn Paid', icon: I.linkedin },
  { page: 'ch-search', label: 'Paid Search', icon: I.search },
  { page: 'ch-seo', label: 'Organic SEO', icon: I.globe },
  { page: 'ch-email', label: 'Email', icon: I.mail },
  { page: 'ch-outreach', label: 'Outbound Email', icon: I.eye, badge: { kind: 'live', text: 'New' } },
  { page: 'ch-events', label: 'Events', icon: I.calendar, badge: { kind: 'live', text: 'Live' } },
  { divider: true },
  { group: 'Reporting' },
  { page: 'board', label: 'Board Pack', icon: I.board },
  { page: 'salesforce', label: 'Salesforce Sync', icon: I.box },
  { page: 'export', label: 'Export', icon: I.download },
  // Badge = open tickets, filled in below from the live list.
  { page: 'requests', label: 'Requests', icon: I.inbox },
]

export default function Sidebar({ active, onNavigate }) {
  const { openRaiseRequest } = useRaiseRequest()
  const { items } = useSupportRequests()
  const { year } = useFilters().filters
  const openCount = items.filter((r) => r.status === 'open').length
  const badgeFor = (item) =>
    item.page === 'requests' ? (openCount ? { kind: 'num', text: String(openCount) } : null) : item.badge
  return (
    <aside className="sidebar">
      <div className="brand">
        <img
          src="https://cwsisecurity.com/wp-content/themes/bootscore-child/assets/img/logo/cwsi-logo.svg"
          alt="CWSI"
          onError={(e) => {
            e.currentTarget.style.display = 'none'
            e.currentTarget.nextElementSibling.style.display = 'block'
          }}
        />
        <div className="logo-fallback" style={{ display: 'none' }}>
          CWSI<span>.</span>
        </div>
        <div className="brand-tag">FY{String(year).slice(2)}</div>
      </div>

      <nav className="nav">
        {NAV.map((item, i) => {
          if (item.group) return <div className="nav-label" key={`g${i}`}>{item.group}</div>
          if (item.divider) return <div className="nav-divider" key={`d${i}`} />
          const badge = badgeFor(item)
          return (
            <div
              key={item.page}
              className={`nav-item${active === item.page ? ' active' : ''}`}
              onClick={() => onNavigate(item.page)}
            >
              <span className="nav-icon">
                <svg className="icon" viewBox="0 0 24 24">{item.icon}</svg>
              </span>
              <span>{item.label}</span>
              {badge && <span className={`nav-badge ${badge.kind}`}>{badge.text}</span>}
            </div>
          )
        })}
      </nav>

      {/* Always here, at the foot of the sidebar: the Braind team gets it as a ticket. */}
      <div className="sidebar-raise">
        <button type="button" className="nav-item nav-raise" onClick={openRaiseRequest}>
          <span className="nav-icon">
            <svg className="icon" viewBox="0 0 24 24">{I.lifebuoy}</svg>
          </span>
          <span>Raise a request</span>
        </button>
      </div>

      <div className="sidebar-foot">
        <div className="live-dot" />
        <div>Synced · <Timestamp /></div>
      </div>
    </aside>
  )
}

function Timestamp() {
  const t = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return <span id="ts">{t}</span>
}
