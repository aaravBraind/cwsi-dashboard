import { createContext, useContext, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { parseLocation } from '../lib/appLocation'
import {
  defaultReportingYear,
  defaultQuarterFor,
  isFutureQuarter,
  setReportingYear,
} from '../data/constants'

// Holds the active filter scope shared across the whole dashboard.
//   year:     2026 | 2027 …                         (year picker; REPORTING_YEARS)
//   region:   'all' | 'UKI' | 'BeLux' | 'NL'        (topbar tabs)
//   quarter:  'q1' | 'q2' | 'q3' | 'q4' | 'ytd'     (quarter pills, within the year)
//   channel:  channel_name | null                   (set by channel pages)
//   campaign: campaign_key | 'all'                  (campaign picker)
//   pillar:   pillar_name | '__unmapped__' | null
//
// 'all' region applies no region predicate (so it INCLUDES Unassigned).
// 'ytd' applies no quarter predicate (the selected year only).
const FilterContext = createContext(null)

const BASE = {
  region: 'all',
  channel: null,
  campaign: 'all',
  pillar: null,
}

function defaults() {
  const year = defaultReportingYear()
  return { ...BASE, year, quarter: defaultQuarterFor(year) }
}

export function FilterProvider({ children }) {
  const queryClient = useQueryClient()
  // A link like /?page=campaigns&year=2026&region=UKI&quarter=q4 opens with those
  // filters (App keeps the address bar in step as they change).
  const [filters, setFilters] = useState(() => {
    const { year, region, quarter } = parseLocation(window.location.search)
    const d = defaults()
    const y = year || d.year
    return {
      ...d,
      year: y,
      // a linked year without a quarter lands on that year's natural quarter
      quarter: quarter || (year ? defaultQuarterFor(y) : d.quarter),
      ...(region && { region }),
    }
  })

  // The query layer reads the year through a live module binding (constants.js), so it
  // must be set before any child renders and fetches. Idempotent, hence safe in render.
  setReportingYear(filters.year)

  const value = useMemo(() => {
    const setFilter = (key, val) => setFilters((f) => ({ ...f, [key]: val }))
    return {
      filters,
      setFilter,
      // Switching year keeps the quarter when that quarter has started in the new year
      // (so Q2 2026 → Q2 2027 compares like for like), else lands on the year's natural
      // quarter. Cached results are dropped: many reads are keyed by region/quarter only.
      setYear: (year) => {
        const y = Number(year)
        setFilters((f) => {
          if (f.year === y) return f
          setReportingYear(y)
          const quarter = isFutureQuarter(y, f.quarter) ? defaultQuarterFor(y) : f.quarter
          return { ...f, year: y, quarter, campaign: 'all' }
        })
        queryClient.cancelQueries()
      },
      setRegion: (region) => setFilter('region', region),
      setQuarter: (quarter) => setFilter('quarter', quarter),
      setCampaign: (campaign) => setFilter('campaign', campaign),
      setPillar: (pillar) => setFilter('pillar', pillar),
      reset: () => setFilters(defaults()),
    }
  }, [filters, queryClient])

  return <FilterContext.Provider value={value}>{children}</FilterContext.Provider>
}

export function useFilters() {
  const ctx = useContext(FilterContext)
  if (!ctx) throw new Error('useFilters must be used within FilterProvider')
  return ctx
}

// For shared components that may also render outside the provider (returns null there).
export function useOptionalFilters() {
  return useContext(FilterContext)
}
