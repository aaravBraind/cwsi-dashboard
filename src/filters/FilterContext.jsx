import { createContext, useContext, useMemo, useState } from 'react'
import { parseLocation } from '../lib/appLocation'

// Holds the active filter scope shared across the whole dashboard.
//   region:   'all' | 'UKI' | 'BeLux' | 'NL'        (topbar tabs)
//   quarter:  'q1' | 'q2' | 'q3' | 'q4' | 'ytd'     (quarter pills)
//   channel:  channel_name | null                   (set by channel pages)
//   campaign: campaign_key | 'all'                  (campaign picker)
//   pillar:   pillar_name | '__unmapped__' | null
//
// 'all' region applies no region predicate (so it INCLUDES Unassigned).
// 'ytd' applies no quarter predicate (year = REPORTING_YEAR only).
const FilterContext = createContext(null)

const DEFAULTS = {
  region: 'all',
  quarter: 'q4',
  channel: null,
  campaign: 'all',
  pillar: null,
}

export function FilterProvider({ children }) {
  // A link like /?page=campaigns&region=UKI&quarter=q4 opens with those filters
  // (App keeps the address bar in step as they change).
  const [filters, setFilters] = useState(() => {
    const { region, quarter } = parseLocation(window.location.search)
    return { ...DEFAULTS, ...(region && { region }), ...(quarter && { quarter }) }
  })

  const value = useMemo(() => {
    const setFilter = (key, val) => setFilters((f) => ({ ...f, [key]: val }))
    return {
      filters,
      setFilter,
      setRegion: (region) => setFilter('region', region),
      setQuarter: (quarter) => setFilter('quarter', quarter),
      setCampaign: (campaign) => setFilter('campaign', campaign),
      setPillar: (pillar) => setFilter('pillar', pillar),
      reset: () => setFilters(DEFAULTS),
    }
  }, [filters])

  return <FilterContext.Provider value={value}>{children}</FilterContext.Provider>
}

export function useFilters() {
  const ctx = useContext(FilterContext)
  if (!ctx) throw new Error('useFilters must be used within FilterProvider')
  return ctx
}
