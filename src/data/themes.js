// Quarterly campaign THEMES (Margot, 14 Jul 2026 — supersedes the earlier 5-theme model).
//
// Margot's 14.07 instruction: "All Q2 activities should be grouped under the
// Innovation Without Risk campaign. All Q1 activities should be grouped under the
// Data Is an Asset, Not a Liability campaign." So there are exactly TWO quarter
// umbrellas plus an "Other activities" catch-all — not the five narrative sub-themes
// we ran through 9 Jul.
//
// WHY BY QUARTER, DETERMINED FROM THE CAMPAIGN ITSELF:
// The old model classified a campaign by keyword-matching its NAME (date-blind) while
// the Campaigns page FILTERED rows by their activity date. Those two axes disagreed, so
// a Q2 campaign whose name matched a Q1 keyword (e.g. the May "Data That Moves" LinkedIn
// ad) surfaced under Q1, and Q1 campaigns with a stray Q2-dated opp appeared under Q2 —
// the "Q1 campaigns appearing in Q2 and vice versa" bug. We now derive a single quarter
// per campaign, and the page filters campaigns by THAT quarter (see getCampaignThemes).
//
// A campaign's quarter is resolved in priority order:
//   1. the dd.mm.yyyy date prefix in the campaign name (the curated 2026 campaigns carry
//      it, and it beats StartDate — which is null for ~26% of campaigns and sometimes
//      contradicts the event date, e.g. the 22.04 event whose StartDate is 16.03);
//   2. an explicit "Q1"/"Q2" token in the name;
//   3. a curated key / keyword hint for the named campaigns that carry no date;
//   4. Salesforce StartDate (in the selected year);
//   else → Other (earlier-year, always-on, list imports — no quarter of this year).
// Steps 2 (a bare "Q1") and 3 are the 2026 curation and only apply to 2026.
//
// Q3 and Q4 theme names supplied by the client on 20 Aug 2026 — the provisional Q3
// placeholder (and the on-page "name to be confirmed" notice) are retired.
//
// A per-campaign manual override (the "Theme" dropdown → campaign_overrides.theme,
// value 'q1' | 'q2' | 'q3' | 'q4' | 'other') still wins over this rule; NULL means "Auto"
// — but only for a campaign of the selected year (see getCampaignThemes).

// YEARS: the themes are per calendar year and follow the year picker. A year without
// client-supplied names gets "Q1 2027 theme (name to be confirmed)" placeholders: add the
// names to THEME_NAMES when the client sends them. Everything below reads the selected year
// at call time (REPORTING_YEAR is a live binding — see constants.js).

import { REPORTING_YEAR } from './constants'

const THEME_NAMES = {
  2026: {
    q1: {
      label: 'Data Is an Asset, Not a Liability',
      blurb: 'Q1 2026 quarterly campaign — the data-security narrative: the AI & data-security webinars, the “Data That Moves Your Business Forward” whitepaper, and the NL Samenwerkingsdag Zorg event.',
    },
    q2: {
      label: 'Innovation Without Risk',
      blurb: 'Q2 2026 quarterly campaign — the safe-AI-innovation narrative: the Protect Data, Power AI events, the Becoming Frontier / Agent 365 webinars & whitepaper, and the Microsoft E7 workflow.',
    },
    q3: {
      label: 'Build Trust in a Distrustful World',
      blurb: 'Q3 2026 quarterly campaign — the trust narrative: the Governance Gap whitepaper and the Microsoft 365 E3/E5 capabilities workflow.',
    },
    // Q4 opened on 1 Oct 2026; its quarter pill opened 26 Oct 2026.
    q4: {
      label: 'Cybersecurity. Safeguarding Business Growth.',
      blurb: 'Q4 2026 quarterly campaign — positioning cybersecurity as the enabler of business growth.',
    },
  },
}

// The 2026 curation (named-campaign keys, keywords, the bare "Q1" tokens and the
// client's pinned list) was built for 2026 campaigns only, so it applies to 2026 only.
export const CURATION_YEAR = 2026

function quarterTheme(key) {
  const n = key.replace('q', '')
  const named = THEME_NAMES[REPORTING_YEAR]?.[key]
  return {
    key,
    quarter: `Q${n}`,
    label: named?.label || `Q${n} ${REPORTING_YEAR} theme (name to be confirmed)`,
    blurb: named?.blurb || `Q${n} ${REPORTING_YEAR} quarterly campaign. The theme name has not been supplied yet; activities dated in Q${n} ${REPORTING_YEAR} are grouped here.`,
    provisional: !named,
  }
}

// Catch-all — everything not tied to one of the year's quarterly themes (list imports,
// partner/MDF, outreach lists, earlier-year activity still generating pipeline).
function otherTheme() {
  return {
    key: 'other',
    quarter: null,
    label: 'Other activities',
    blurb: `Campaigns not part of a ${REPORTING_YEAR} quarterly theme — list imports, partner / MDF, outreach lists, and earlier-year activity still generating pipeline.`,
  }
}

const QUARTER_KEYS = ['q1', 'q2', 'q3', 'q4']

// Curated quarter hints for the named campaigns whose Salesforce name carries no
// dd.mm.yyyy prefix. `keys` = exact Salesforce campaign_key; `kw` = name keywords.
const Q1_KEYS = new Set([
  '701Si00000S2Zj7IAF', // 19.02.2026 Webinar AI and Data Security
  '701Si00000TlRLrIAN', // Q1 Data is an Asset, Not a Liability
  '701Si00000V3LvjIAF', // Q1 2026 - Data That Moves Your Business Forward Whitepaper
  '701Si00000Tyxu9IAB', // 31.03.2026 - NL - Samenwerkingsdag Zorg
])
const Q2_KEYS = new Set([
  '701Si00000UOSYCIA5', // 22.04.2026 - UK - Protect Data, Power AI Event
  '701Tm00000ZXsNFIA1', // 10.06.2026 (SF "Microsoft E7…") — Margot's IE Protect Data event
  '701Si00000VOjzqIAD', // Protect data, power AI outreach workflows
  '701Si00000VBdQoIAL', // 07.05.2026 - Becoming Frontier: Innovating with Agent 365
  '701Tm00000a9FhTIAU', // 18.06.2026 - Innovating with Agent 365 in the Public Sector
  '701Tm00000c9ygeIAA', // 2026 - Whitepaper - Becoming Frontier: Leading the Next Phase of AI
  '701Tm00000az9RSIAY', // 2026 - Microsoft E7 Offering Workflow
])
const Q1_KW = ['data is an asset', 'ai and data security', 'ai and the data security', 'ai & the data security', 'samenwerkingsdag']
const Q2_KW = ['protect data', 'protect, data', 'power ai', 'becoming frontier', 'agent 365', 'microsoft e7', 'innovating with agent']

// Read a dd.mm.yyyy / dd.mm.yy date prefix (requires day.month.year with separators —
// so a bare "10.06" or a version like "1.2.3" won't match) and map it to a quarter of the
// selected year.
function quarterFromDatePrefix(name) {
  const m = String(name || '').match(/\b(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{2,4})\b/)
  if (!m) return null
  const month = Number(m[2])
  let year = Number(m[3])
  if (year < 100) year += 2000
  if (year !== REPORTING_YEAR || month < 1 || month > 12) return null
  // Q4's theme name arrived with the 20 Aug feedback, so Q4-dated campaigns roll up
  // under it (Q4 pill opened 26 Oct 2026).
  return month <= 3 ? 'Q1' : month <= 6 ? 'Q2' : month <= 9 ? 'Q3' : 'Q4'
}

// The single quarter a campaign belongs to: 'Q1' | 'Q2' | null (Other). See header.
export function quarterOfCampaign(name, key = null, startDate = null) {
  const byDate = quarterFromDatePrefix(name)
  if (byDate) return byDate
  const n = ` ${String(name || '').toLowerCase()} `
  // A "Q1" token counts for the selected year when the name carries that year, or carries
  // no year at all in the curated year (2026 names such as "Q1 Data is an Asset").
  const nameYear = yearInName(name)
  if (nameYear === REPORTING_YEAR || (nameYear == null && REPORTING_YEAR === CURATION_YEAR)) {
    if (/\bq1\b/.test(n)) return 'Q1'
    if (/\bq2\b/.test(n)) return 'Q2'
    if (/\bq3\b/.test(n)) return 'Q3'
    if (/\bq4\b/.test(n)) return 'Q4'
  }
  if (REPORTING_YEAR === CURATION_YEAR) {
    if (key && Q1_KEYS.has(key)) return 'Q1'
    if (key && Q2_KEYS.has(key)) return 'Q2'
    if (Q1_KW.some((kw) => n.includes(kw))) return 'Q1'
    if (Q2_KW.some((kw) => n.includes(kw))) return 'Q2'
  }
  if (startDate) {
    const d = new Date(startDate)
    if (!Number.isNaN(d.getTime()) && d.getUTCFullYear() === REPORTING_YEAR) {
      const mo = d.getUTCMonth() + 1
      if (mo <= 3) return 'Q1'
      if (mo <= 6) return 'Q2'
      if (mo <= 9) return 'Q3'
      return 'Q4'
    }
  }
  return null
}

// A 4-digit year written in a campaign name ("2026 - Outreach …", "Q1 2027 …"), or the
// year of its dd.mm.yyyy prefix; null when the name carries none.
export function yearInName(name) {
  const s = String(name || '')
  const d = s.match(/\b(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{2,4})\b/)
  if (d) {
    const y = Number(d[3])
    return y < 100 ? y + 2000 : y
  }
  const m = s.match(/\b(20\d{2})\b/)
  return m ? Number(m[1]) : null
}

// The calendar year a campaign belongs to: from its name, else its Salesforce StartDate;
// null when neither says. Used to keep an earlier year's campaign out of this year's
// themes (it still counts, under Other, for the results it produces this year).
export function campaignYear(name, startDate = null) {
  const y = yearInName(name)
  if (y) return y
  const d = startDate ? new Date(startDate) : null
  return d && !Number.isNaN(d.getTime()) ? d.getUTCFullYear() : null
}

// Assign a campaign to its quarter umbrella (or Other). Manual overrides are applied by
// the caller via themeMeta(pinned); NULL there falls back to this rule.
export function themeForCampaign(name, key = null, startDate = null) {
  const q = quarterOfCampaign(name, key, startDate)
  return q ? quarterTheme(q.toLowerCase()) : otherTheme()
}

// Display order: Q1, Q2, Q3, Q4, then Other last.
export const THEME_ORDER = [...QUARTER_KEYS, 'other']

export function themeMeta(key) {
  return QUARTER_KEYS.includes(key) ? quarterTheme(key) : otherTheme()
}
