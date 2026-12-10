import React from 'react'
import ReactDOM from 'react-dom/client'
import { QueryCache, MutationCache, QueryClient, QueryClientProvider, hashKey } from '@tanstack/react-query'
import { initSentry, onQueryError, onMutationError, SentryErrorBoundary } from './lib/sentry'
import { AuthProvider } from './auth/AuthContext'
import { FilterProvider } from './filters/FilterContext'
import { REPORTING_YEAR } from './data/constants'
import App from './App'
import './styles.css'

// First, so start-up errors are reported too.
initSentry()

const queryClient = new QueryClient({
  // Every failed data load / save is reported once (after React Query's own retries).
  queryCache: new QueryCache({ onError: onQueryError }),
  mutationCache: new MutationCache({ onError: onMutationError }),
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      staleTime: 60_000,
      // Every cached result belongs to ONE reporting year. Most hooks key on region and
      // quarter only, so the selected year (a live binding, set by FilterContext before
      // the page renders) is folded into every key here — switching year can then never
      // serve the other year's figures from the cache.
      queryKeyHashFn: (queryKey) => hashKey([REPORTING_YEAR, ...queryKey]),
    },
  },
})

// Shown instead of a blank page if a page crashes while rendering.
function CrashScreen({ eventId }) {
  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 16, background: 'var(--bg)' }}>
      <div className="panel" style={{ maxWidth: 440, padding: 28, textAlign: 'center' }}>
        <h2 style={{ margin: '0 0 8px', color: 'var(--text)' }}>Something went wrong on this page</h2>
        <p style={{ margin: '0 0 20px', color: 'var(--text-2)', lineHeight: 1.5 }}>
          The problem has been reported automatically. Reloading usually fixes it.
        </p>
        <button className="btn primary" onClick={() => window.location.reload()}>Reload</button>
        {eventId ? (
          <p style={{ margin: '16px 0 0', fontSize: 12, color: 'var(--text-4)' }}>
            Reference: {String(eventId).slice(0, 8)}
          </p>
        ) : null}
      </div>
    </div>
  )
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <SentryErrorBoundary fallback={({ eventId }) => <CrashScreen eventId={eventId} />}>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <FilterProvider>
            <App />
          </FilterProvider>
        </AuthProvider>
      </QueryClientProvider>
    </SentryErrorBoundary>
  </React.StrictMode>
)
