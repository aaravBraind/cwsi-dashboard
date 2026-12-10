import { QUARTER_PILLS, REPORTING_YEARS, isFutureQuarter } from '../data/constants'
import { useFilters } from '../filters/FilterContext'

// Year + quarter are global (context), so a change re-scopes every figure on the page.
// The quarter pills are quarters of the selected year. A quarter that has not started
// yet stays clickable (it simply shows no data) but is dimmed, so an empty view is
// never mistaken for "nothing happened".
export default function QuarterPills() {
  const { filters, setYear, setQuarter } = useFilters()
  return (
    <div className="page-head-actions">
      <div className="quarter-pills year-pills" role="group" aria-label="Reporting year">
        {REPORTING_YEARS.map((y) => (
          <button
            key={y}
            className={filters.year === y ? 'on' : ''}
            aria-pressed={filters.year === y}
            onClick={() => setYear(y)}
          >
            {y}
          </button>
        ))}
      </div>
      <div className="quarter-pills" role="group" aria-label="Quarter">
        {QUARTER_PILLS.map((p) => {
          const future = isFutureQuarter(filters.year, p.q)
          return (
            <button
              key={p.q}
              className={[filters.quarter === p.q ? 'on' : '', future ? 'future' : ''].filter(Boolean).join(' ')}
              aria-pressed={filters.quarter === p.q}
              title={future ? `${p.label} ${filters.year} has not started yet` : undefined}
              onClick={() => setQuarter(p.q)}
            >
              {p.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}
