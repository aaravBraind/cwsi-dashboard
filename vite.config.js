import { execSync } from 'child_process'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { sentryVitePlugin } from '@sentry/vite-plugin'

// Sentry release = the short commit id of the build (Amplify sets AWS_COMMIT_ID).
function commitId() {
  const fromCi = (process.env.AWS_COMMIT_ID || process.env.GITHUB_SHA || '').slice(0, 7)
  if (fromCi) return fromCi
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return 'unknown'
  }
}

// Source maps are built and uploaded to Sentry ONLY when SENTRY_AUTH_TOKEN is set
// (Amplify env var), then deleted, so the live site never serves them.
const sentryAuthToken = process.env.SENTRY_AUTH_TOKEN

export default defineConfig({
  plugins: [
    react(),
    ...(sentryAuthToken
      ? [
          sentryVitePlugin({
            org: 'brain-bh',
            project: 'cwsi-dashboard',
            url: 'https://de.sentry.io/',
            authToken: sentryAuthToken,
            release: { name: commitId() },
            sourcemaps: { filesToDeleteAfterUpload: ['./dist/**/*.map'] },
            telemetry: false,
          }),
        ]
      : []),
  ],
  define: { __SENTRY_RELEASE__: JSON.stringify(commitId()) },
  build: { sourcemap: sentryAuthToken ? 'hidden' : false },
  server: { port: 5173 },
})
