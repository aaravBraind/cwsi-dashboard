// ---- Branded KPI Register / Pipeline HTML (HTML → browser print → PDF) ------
// Builds the SAME CWSI-branded design as the board pack (shared cover + CSS +
// footer from boardPackHtml.js), filled with the live, scope-fresh figures for the
// KPI Register and Pipeline reports. Rendered by the same browser print path the
// board pack uses → a real vector, selectable PDF. See printPdf.js + pdfClient.js.
//
// Nothing here computes figures — it only presents the already-assembled data the
// KPI Tracker / Pipeline pages show, so an export can never disagree with a screen.

import { pageShell, esc, tableRows, block } from './boardPackHtml'
import { brand } from './brandKit'
import { REGIONS, REPORTING_YEAR, targetsBasis } from './constants'
import { scopeLabel, periodOf, achievement, fmtTarget } from './kpiRegister'
import { eur, num, isNA } from './format'

const regionLabelOf = (region) => (REGIONS.find((r) => r.key === region || r.code === region) || REGIONS[0]).label
const scopeLineOf = (region, quarter) =>
  `${regionLabelOf(region)} · ${scopeLabel(quarter)} · FY${REPORTING_YEAR} · ${new Date().toISOString().slice(0, 10)}`

// Achievement fraction → status dot (matches the dashboard's 95% / 80% bands).
const dotOf = (a) => (a == null ? 'neu' : a >= 0.95 ? 'green' : a >= 0.8 ? 'amber' : 'red')

// ---- KPI Register ----------------------------------------------------------
// Grouped register table: category band rows + metric rows (Actual / Target ·
// scope / vs Target with a status dot). Mirrors the KPI Tracker page + the prior
// jsPDF export, in the branded shell.
export function buildKpiRegisterHtml({ rows, targets, period, scope }, { region, quarter } = {}) {
  const period_ = period || periodOf(quarter)
  const scope_ = scope || scopeLabel(quarter)

  const trs = []
  for (const r of rows) {
    if (r.t === 'cat') {
      trs.push(`<tr class="cat"><td colspan="4">${esc(r.label)}</td></tr>`)
      continue
    }
    const tg = targets[r.key] || {}
    const manual = r.t === 'manual'
    // Manual rows keep their actual + target on the row itself; text measures (RAG,
    // trend) have no ratio, so no percentage or status dot.
    const a = manual
      ? (r.kind === 'num' && r.num != null && r.target ? r.num / Number(r.target) : null)
      : r.key ? achievement(tg, period_, r.num) : null
    const live = r.t === 'live'
    const has = live || (manual && r.val != null)
    const actual = has ? r.val : manual ? 'not entered yet' : 'not available yet'
    const target = manual
      ? (r.target == null || r.target === '' ? '—' : String(r.target))
      : tg.unit ? (fmtTarget(tg.unit, tg[period_]) ?? '—') : '—'
    const pct = a == null ? '—' : `${Math.round(a * 100)}%`
    const dot = a == null ? 'neu' : dotOf(a)
    trs.push(
      `<tr>` +
        `<td>${esc(r.label)}</td>` +
        `<td class="r${has ? '' : ' na'}">${esc(actual)}</td>` +
        `<td class="r">${esc(target)}</td>` +
        `<td class="r">${esc(pct)}<span class="dot ${dot}"></span></td>` +
      `</tr>`,
    )
  }

  // Blanket-disclaiming every target stopped being true with the CWSI FY26 reforecast
  // (Aug 2026): most are the client's own. Only flag what is genuinely still ours.
  const anyProvisional = rows.some(
    (r) => r.t !== 'cat' && targets?.[r.key]?.[period_] != null && targets[r.key].source !== 'client',
  )
  const banner = anyProvisional
    ? `<div class="banner"><span>⚠</span><div><b>Some targets are still provisional.</b> Targets are the ${targetsBasis()} where one was supplied; the rest are BrainD placeholders. Actuals are live and trace-to-data verified. Status dots use the default 95% / 80% bands.</div></div>`
    : `<div class="banner"><span>✓</span><div><b>Targets are the ${targetsBasis()}.</b> Actuals are live and trace-to-data verified. Status dots use the default 95% / 80% bands.</div></div>`
  const table = `
    <table class="tbl">
      <thead><tr><th>Metric</th><th class="r">Actual</th><th class="r">Target · ${esc(scope_)}</th><th class="r">vs Target</th></tr></thead>
      <tbody>${trs.join('')}</tbody>
    </table>`
  const body = `
    <section class="page-block">
      ${banner}
      <div class="sec-head"><span class="rule"></span><h2>KPI Register</h2></div>
      ${table}
    </section>`

  return pageShell({
    title: 'CWSI KPI Register',
    eyebrow: `${brand.tagline} · KPI Register`,
    h1: 'KPI Register — Actuals vs Targets',
    scopeLine: scopeLineOf(region, quarter),
    body,
  })
}

// ---- Pipeline Report -------------------------------------------------------
// Headline funnel stat strip + by-channel contribution table. Mirrors the prior
// jsPDF export, in the branded shell.
export function buildPipelineHtml({ funnel, bySource }, { region, quarter } = {}) {
  const f = funnel || {}
  const real = (v, fmt) => (isNA(v) || v == null ? '—' : fmt(v))

  const stats = [
    ['MQLs', real(f.mql, num)],
    ['SQLs', real(f.sql, num)],
    ['Qualified Opportunities', real(f.opp, num)],
    ['Closed-won (count)', real(f.closedWonCount, num)],
    ['Influenced pipeline (gross profit)', real(f.marginPipeline, eur)],
    ['Influenced pipeline — revenue basis', real(f.pipeline, eur)],
    ['Closed-won value (gross profit)', real(f.closedWon, eur)],
    ['Closed-won value (revenue basis)', real(f.closedWonRevenue, eur)],
  ]
  const statCards = stats
    .map(([l, v]) => `<div class="stat"><div class="slabel">${esc(l)}</div><div class="sval${v === '—' ? ' na' : ''}">${esc(v)}</div></div>`)
    .join('')
  const funnelSection = block('Pipeline Funnel', `<div class="stat-grid">${statCards}</div>`)

  const channelSection = bySource?.length
    ? block(
        'By Channel',
        `<table class="tbl">
          <thead><tr><th>Channel</th><th class="r">MQL</th><th class="r">SQL</th><th class="r">Pipeline</th><th class="r">Closed-won</th></tr></thead>
          <tbody>${tableRows(
            bySource.map((c) => [c.channel, real(c.mql, num), real(c.sql, num), real(c.pipeline, eur), real(c.closedWon, eur)]),
          )}</tbody>
        </table>`,
      )
    : ''

  return pageShell({
    title: 'CWSI Pipeline Report',
    eyebrow: `${brand.tagline} · Pipeline Report`,
    h1: 'Pipeline Performance Report',
    scopeLine: scopeLineOf(region, quarter),
    body: funnelSection + channelSection,
  })
}
