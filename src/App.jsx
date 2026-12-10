import { useCallback, useEffect, useState } from 'react'
import { useAuth } from './auth/AuthContext'
import { Loading } from './components/States'
import Login from './components/pages/Login'
import Settings from './components/pages/Settings'
import Sidebar from './components/Sidebar'
import Topbar from './components/Topbar'
import Overview from './components/pages/Overview'
import KpiTracker from './components/pages/KpiTracker'
import Budget from './components/pages/Budget'
import Pipeline from './components/pages/Pipeline'
import Campaigns from './components/pages/Campaigns'
import Channel from './components/pages/Channel'
import Seo from './components/pages/Seo'
import Email from './components/pages/Email'
import Events from './components/pages/Events'
import OutboundEmail from './components/pages/OutboundEmail'
import Board from './components/pages/Board'
import Salesforce from './components/pages/Salesforce'
import Export from './components/pages/Export'
import Requests from './components/pages/Requests'
import { RaiseRequestProvider } from './components/RaiseRequest'
import { useFilters } from './filters/FilterContext'
import { DEFAULT_PAGE, buildPath, parseLocation } from './lib/appLocation'
import { channelByPage } from './data/constants'

export default function App() {
  const { session, loading } = useAuth()
  const { filters, setYear, setRegion, setQuarter } = useFilters()
  // The page comes from the address bar (/?page=…), so a reload or a link from a
  // ticket in Slack opens the same view, filters included (FilterContext reads
  // year, region and quarter the same way). Read before the auth gate, so a link
  // survives signing in.
  const [active, setActive] = useState(() => parseLocation(window.location.search).page || DEFAULT_PAGE)
  const location = { page: active, year: filters.year, region: filters.region, quarter: filters.quarter }
  const path = buildPath(location)

  // Keep the address bar in step without adding history entries.
  useEffect(() => {
    if (`${window.location.pathname}${window.location.search}` !== path) window.history.replaceState(null, '', path)
  }, [path])

  /** Opens an app path such as a ticket's "Where" link, without a reload. */
  const openLocation = useCallback(
    (to) => {
      const loc = parseLocation(to)
      if (loc.year) setYear(loc.year) // before the quarter: a year switch may move the quarter
      if (loc.region) setRegion(loc.region)
      if (loc.quarter) setQuarter(loc.quarter)
      setActive(loc.page || DEFAULT_PAGE)
      window.scrollTo(0, 0)
    },
    [setYear, setRegion, setQuarter],
  )

  // Auth gate: resolve the stored session first, then either the login screen
  // (no session) or the dashboard. Every data read below runs as the
  // authenticated user, so this gate also gates the data.
  if (loading) return <Loading label="Loading…" />
  if (!session) return <Login />

  const renderPage = () => {
    switch (active) {
      case 'overview': return <Overview />
      case 'kpi': return <KpiTracker />
      case 'budget': return <Budget />
      case 'pipeline': return <Pipeline />
      case 'campaigns': return <Campaigns />
      case 'ch-outreach': return <OutboundEmail />
      case 'ch-seo': return <Seo />
      case 'ch-email': return <Email />
      case 'ch-events': return <Events />
      case 'board': return <Board />
      case 'salesforce': return <Salesforce />
      case 'export': return <Export />
      case 'requests': return <Requests onOpenLocation={openLocation} />
      case 'settings': return <Settings />
      default: {
        const ch = channelByPage(active)
        if (ch) return <Channel key={ch.page} channel={ch} />
        return <Overview />
      }
    }
  }

  return (
    // One "Raise a request" panel for the whole app; it knows where the person is.
    <RaiseRequestProvider location={location}>
      <div className="app">
        <Sidebar active={active} onNavigate={setActive} />
        <Topbar active={active} onNavigate={setActive} />
        <main className="main">
          <div className="content">
            {/* one page mounted at a time; `.page.active` keeps the fade-in animation */}
            <div className="page active">{renderPage()}</div>
          </div>
        </main>
      </div>
    </RaiseRequestProvider>
  )
}
