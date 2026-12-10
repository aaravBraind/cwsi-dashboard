// Where someone is in the dashboard, as a URL: /?page=campaigns&year=2026&region=UKI&quarter=q4.
//
// The app has no router: pages switch through state in App. This keeps that
// state in the address bar (so a reload or a shared link opens the same view)
// and gives "Raise a request" a link that opens exactly what the person saw,
// filters included, since every figure depends on year, region and quarter.
//
// Every page's title lives here, in one lookup, so the topbar and the request
// form name pages the same way.
//
// Pure (only the constants module), so scripts/test-raise-request.mjs runs it.
import { REGIONS, QUARTER_PILLS, REPORTING_YEARS } from '../data/constants.js'

export const PAGE_TITLES = {
  overview: 'Overview',
  kpi: 'KPI Tracker',
  budget: 'Marketing Budget',
  pipeline: 'Pipeline Report',
  campaigns: 'Campaigns',
  'ch-linkedin': 'LinkedIn Paid',
  'ch-search': 'Paid Search',
  'ch-seo': 'Organic SEO',
  'ch-email': 'Email',
  'ch-outreach': 'Outbound Email',
  'ch-events': 'Events',
  board: 'Board Pack',
  salesforce: 'Salesforce Sync',
  export: 'Export',
  requests: 'Requests',
  settings: 'Account Settings',
}

export const DEFAULT_PAGE = 'overview'

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k)
const isRegion = (r) => REGIONS.some((x) => x.key === r)
const isQuarter = (q) => QUARTER_PILLS.some((x) => x.q === q)
const toYear = (y) => (REPORTING_YEARS.includes(Number(y)) ? Number(y) : null)

/** A page's title; unknown keys fall back to the Overview's. */
export const pageTitle = (page) => PAGE_TITLES[page] || PAGE_TITLES[DEFAULT_PAGE]

/**
 * Reads a location from a query string ("?page=…" or a full "/…?page=…" path).
 * Only known values are kept; anything else is left out (null) so the caller
 * keeps its default.
 */
export function parseLocation(search) {
  const s = String(search || '')
  const q = new URLSearchParams(s.includes('?') ? s.slice(s.indexOf('?') + 1) : s)
  const page = q.get('page')
  const region = q.get('region')
  const quarter = q.get('quarter')
  return {
    page: page && has(PAGE_TITLES, page) ? page : null,
    year: toYear(q.get('year')),
    region: region && isRegion(region) ? region : null,
    quarter: quarter && isQuarter(quarter) ? quarter : null,
  }
}

/** The app path for a location. Always "/" plus the query, so no host rewrite is needed. */
export function buildPath({ page, year, region, quarter }) {
  const q = new URLSearchParams()
  q.set('page', has(PAGE_TITLES, page) ? page : DEFAULT_PAGE)
  if (toYear(year)) q.set('year', String(toYear(year)))
  if (region && isRegion(region)) q.set('region', region)
  if (quarter && isQuarter(quarter)) q.set('quarter', quarter)
  return `/?${q.toString()}`
}

/** "Campaigns · UKI · Q4 2026": what a ticket says about where it was raised. */
export function locationTitle({ page, year, region, quarter }) {
  const parts = [pageTitle(page)]
  const r = REGIONS.find((x) => x.key === region)
  const p = QUARTER_PILLS.find((x) => x.q === quarter)
  if (r) parts.push(r.label)
  const y = toYear(year)
  if (p) parts.push(y ? `${p.label} ${y}` : p.label)
  else if (y) parts.push(String(y))
  return parts.join(' · ')
}
