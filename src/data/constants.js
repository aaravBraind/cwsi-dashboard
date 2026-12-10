// Fixed, closed dimension sets (verified against the live dims) and the
// active reporting year. Quarter/region/channel/pillar are real columns on
// v_fact_enriched; everything else the UI shows is presentational.

// ---- Reporting year (year picker) ------------------------------------------
// The dashboard shows ONE calendar year at a time (client rule: no mixing years).
// Which year is chosen in the year picker next to the quarter pills; every figure,
// quarter pill and "to date" cap is scoped to it.
//
// To open another year, add it here. Ingestion already pulls everything from
// 2026-01-01 onward, so a new year's rows arrive without workflow changes.
export const REPORTING_YEARS = [2026, 2027]

// The year a fresh visit lands on: the current calendar year, clamped to the
// supported range (so 2027 becomes the default on 1 Jan 2027 with no deploy).
export function defaultReportingYear(now = new Date()) {
  const y = now.getUTCFullYear()
  const min = Math.min(...REPORTING_YEARS)
  const max = Math.max(...REPORTING_YEARS)
  return y < min ? min : y > max ? max : y
}

// These three are LIVE bindings: ES modules export the variable, not a copy of its
// value, so every module that imports REPORTING_YEAR reads the year currently set by
// setReportingYear(). That is what lets the ~300 existing reads follow the picker.
// Only FilterContext calls setReportingYear (when the picker changes). Never copy
// these into a module-level const: the copy would freeze at load time.
//   REPORTING_YEAR      the selected year
//   HISTORY_START_YEAR  start of "YTD" — the same year (one year at a time)
//   REPORTING_END_ISO   the year's last day; to-date reads cap at min(today, this)
export let REPORTING_YEAR = defaultReportingYear()
export let HISTORY_START_YEAR = REPORTING_YEAR
export let REPORTING_END_ISO = `${REPORTING_YEAR}-12-31`

export function setReportingYear(year) {
  const y = Number(year)
  if (!REPORTING_YEARS.includes(y)) return
  REPORTING_YEAR = y
  HISTORY_START_YEAR = y
  REPORTING_END_ISO = `${y}-12-31`
}

// What the KPI targets of the selected year are, in words: 2026's came from CWSI's Aug 2026
// reforecast; a later year's are whatever CWSI enters for it.
export const targetsBasis = () =>
  REPORTING_YEAR === 2026 ? 'CWSI FY26 quarterly reforecast' : `CWSI FY${String(REPORTING_YEAR).slice(2)} targets`

export const isReportingYear = (y) => REPORTING_YEARS.includes(Number(y))

// The quarter to land on for a year: the quarter in progress for the current year,
// Q4 for a finished year, Q1 for a year that has not started yet.
export function defaultQuarterFor(year, now = new Date()) {
  const y = Number(year)
  const cy = now.getUTCFullYear()
  if (y < cy) return 'q4'
  if (y > cy) return 'q1'
  return `q${Math.floor(now.getUTCMonth() / 3) + 1}`
}

// True when a quarter of a year has not started yet (nothing can be in it).
export function isFutureQuarter(year, quarter, now = new Date()) {
  if (!quarter || quarter === 'ytd') return Number(year) > now.getUTCFullYear()
  const n = Number(String(quarter).replace('q', ''))
  return new Date(Date.UTC(Number(year), (n - 1) * 3, 1)) > now
}

// Region tabs -> region_code on the views. "all" applies no predicate, so it
// INCLUDES Unassigned (UNASSIGNED) — documented in MAPPING.md. region_id is the
// dim_region key (1 UKI, 2 BeLux, 3 NL, 4 UNASSIGNED).
export const REGIONS = [
  { key: 'all', label: 'All Regions', code: null, region_id: null },
  { key: 'UKI', label: 'UKI', code: 'UKI', region_id: 1 },
  { key: 'BeLux', label: 'BeLux', code: 'BeLux', region_id: 2 },
  { key: 'NL', label: 'NL', code: 'NL', region_id: 3 },
]

// fact_marketing_spend.quarter is stored as text 'Q1 2026' / 'Q1 2027'.
// Map the shared quarter filter to that literal (within the selected year).
export function quarterLabel(quarter) {
  if (!quarter || quarter === 'ytd') return null
  const n = String(quarter).replace('q', '')
  return `Q${n} ${REPORTING_YEAR}`
}

// channel_name values exactly as they appear in v_fact_enriched / dim_channel.
export const CHANNELS = [
  { id: 1, name: 'Events & Webinars', page: 'ch-events' },
  { id: 2, name: 'LinkedIn Paid', page: 'ch-linkedin' },
  { id: 3, name: 'Paid Search', page: 'ch-search' },
  { id: 4, name: 'Organic SEO', page: 'ch-seo' },
  { id: 5, name: 'Email', page: 'ch-email' },
  { id: 6, name: 'Outreach', page: 'ch-outreach' },
]

export const channelByPage = (page) => CHANNELS.find((c) => c.page === page)

// Quarter pills — quarters of the SELECTED year. Every to-date read is capped at
// min(today, REPORTING_END_ISO), so future-dated rows (e.g. lost opps with a stale
// future CloseDate) never leak in, and a quarter that has not started shows empty.
export const QUARTER_PILLS = [
  { q: 'q1', label: 'Q1' },
  { q: 'q2', label: 'Q2' },
  { q: 'q3', label: 'Q3' },
  { q: 'q4', label: 'Q4' },
  { q: 'ytd', label: 'YTD' },
]


// Sentinel used by the pillar filter for the null ("Unmapped") bucket.
export const PILLAR_UNMAPPED = '__unmapped__'

// Fixed practice pillars (dim_practice_pillar). Used by the Outreach
// practice-area filter and to order the Region × Practice-Area grid.
export const PILLARS = [
  'Secure AI',
  'Secure Data',
  'Secure Endpoints',
  'Secure Identity',
  'Secure Operations',
]

// Region display order for grouped grids (includes UNASSIGNED, which has no tab).
export const REGION_ORDER = ['UKI', 'BeLux', 'NL', 'UNASSIGNED']

// Marks a measure the store cannot serve yet. Components render an explicit
// "not available yet" state instead of a fabricated 0.
export const NA = Symbol('not-available-yet')
export const isNA = (v) => v === NA

// ---- Search Console properties -------------------------------------------
// insights.cwsisecurity.com got its own property on 24 Aug 2026. IMPORTANT: the primary
// property is a DOMAIN property (sc-domain:), which already covers every subdomain — so it
// ALREADY includes insights. The second property does not add traffic; it lets the campaign
// site be reported separately. Summing the two would double-count insights, so every read
// scopes to ONE property: the domain one for totals, the other for the split.
export const GSC_PRIMARY_SITE = 'sc-domain:cwsisecurity.com'
export const GSC_INSIGHTS_SITE = 'https://insights.cwsisecurity.com/'
