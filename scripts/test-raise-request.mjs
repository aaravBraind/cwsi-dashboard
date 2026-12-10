#!/usr/bin/env node
// Tests for "Raise a request" (supabase/migrations/20261206000000_support_requests.sql):
// the form's checks, pasted image names, the toggle's label, the Requests
// page's status text and counts, the page/filters location a ticket carries,
// and the n8n side (workflows/assets/support_requests.js) as its Code nodes run it.
//
// Run before every deploy of the workflows or the dashboard:
//   npm run test:raise-request

import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const m = await import(pathToFileURL(resolve(root, 'src', 'lib', 'raiseRequest.js')).href)
const loc = await import(pathToFileURL(resolve(root, 'src', 'lib', 'appLocation.js')).href)

let passed = 0
let failed = 0
const check = (name, cond) => {
  if (cond) { passed++; console.log(`  ok   ${name}`) }
  else { failed++; console.log(`  FAIL ${name}`) }
}

const good = () => ({ ...m.emptyForm(), type: 'bug', problem: 'Leads figure looks doubled', wanted: 'It should match Salesforce', urgency: 'week' })
const img = (type = 'image/png', size = 1000) => ({ type, size, name: 'a.png' })

console.log('checkForm')
check('a complete form passes', m.checkForm(good()) === null)
check('no type', m.checkForm({ ...good(), type: null }) === 'Choose what kind of request it is.')
check('blank problem', m.checkForm({ ...good(), problem: '   ' }) === 'Describe the problem.')
check('problem too long', /too long/.test(m.checkForm({ ...good(), problem: 'x'.repeat(2001) })))
check('blank wanted', m.checkForm({ ...good(), wanted: '' }) === 'Say what should happen instead.')
check('example too long', /"Example" is too long/.test(m.checkForm({ ...good(), example: 'x'.repeat(501) })))
check('no urgency', m.checkForm({ ...good(), urgency: null }) === 'Choose how urgent it is.')
check('six screenshots refused', m.checkForm({ ...good(), files: Array(6).fill(img()) }) === 'Attach at most 5 screenshots.')
check('five screenshots fine', m.checkForm({ ...good(), files: Array(5).fill(img()) }) === null)
check('a GIF refused', m.checkForm({ ...good(), files: [img('image/gif')] }) === 'Screenshots must be PNG, JPG or WebP images.')
check('over 5 MB refused', m.checkForm({ ...good(), files: [img('image/png', 5 * 1024 * 1024 + 1)] }) === 'Each screenshot must be 5 MB or smaller.')
check('exactly 5 MB fine', m.imageProblem(img('image/webp', 5 * 1024 * 1024)) === null)
check('empty image refused', m.imageProblem(img('image/jpeg', 0)) === 'That screenshot is empty.')
check('no sign-off question for CWSI', !('signedOff' in m.emptyForm()))
check('page toggle on by default', m.emptyForm().onThisPage === true)
check('a fresh uuid per form', /^[0-9a-f-]{36}$/.test(m.newRequestId()) && m.newRequestId() !== m.newRequestId())

console.log('pastedImageName')
const at = new Date('2026-12-06T10:20:30Z')
check('png', m.pastedImageName('image/png', 0, at) === 'screenshot-2026-12-06-10-20-30.png')
check('jpeg → jpg, numbered', m.pastedImageName('image/jpeg', 2, at) === 'screenshot-2026-12-06-10-20-30-3.jpg')

console.log('onThisPageLabel')
check('bug', m.onThisPageLabel('bug') === 'The error was on this page')
check('none chosen', m.onThisPageLabel(null) === 'The error was on this page')
check('change', m.onThisPageLabel('change') === "It's about this page")
check('idea', m.onThisPageLabel('idea') === "It's about this page")

console.log('statusChangeText')
check('never changed', m.statusChangeText({ status: 'open', status_changed_at: null, status_changed_by: null, status_source: null }) === null)
check('fixed in Slack says the Braind team, not the handle',
  m.statusChangeText({ status: 'fixed', status_changed_at: 'x', status_changed_by: 'aarav', status_source: 'slack' }) === 'Fixed by the Braind team')
check('not planned in the app names the admin',
  m.statusChangeText({ status: 'wont_do', status_changed_at: 'x', status_changed_by: 'Margot Vanlaet', status_source: 'app' }) === 'Not planned by Margot Vanlaet')
check('reopened', m.statusChangeText({ status: 'open', status_changed_at: 'x', status_changed_by: 'Braind AI', status_source: 'app' }) === 'Reopened by Braind AI')

console.log('userDisplayName')
check('full name wins', m.userDisplayName({ email: 'x@y', user_metadata: { full_name: ' Margot Vanlaet ' } }) === 'Margot Vanlaet')
check('then name', m.userDisplayName({ email: 'x@y', user_metadata: { name: 'Claire' } }) === 'Claire')
check('from email', m.userDisplayName({ email: 'margot.vanlaet@cwsisecurity.com', user_metadata: {} }) === 'Margot Vanlaet')
check('nobody', m.userDisplayName(null) === '')

console.log('countByStatus')
const c = m.countByStatus([{ status: 'open' }, { status: 'open' }, { status: 'fixed' }, { status: 'wont_do' }])
check('counts', c.open === 2 && c.fixed === 1 && c.wont_do === 1 && c.all === 4)
check('labels', m.STATUS_LABEL.wont_do === 'Not planned' && m.TYPE_LABEL.bug === "Something's wrong")

console.log('appLocation')
check('path carries page, region and quarter', loc.buildPath({ page: 'campaigns', region: 'UKI', quarter: 'q4' }) === '/?page=campaigns&region=UKI&quarter=q4')
check('unknown page falls back to the Overview', loc.buildPath({ page: 'nope', region: 'all', quarter: 'ytd' }) === '/?page=overview&region=all&quarter=ytd')
check('unknown filters left out', loc.buildPath({ page: 'kpi', region: 'Mars', quarter: 'q9' }) === '/?page=kpi')
check('parse round trip', JSON.stringify(loc.parseLocation('?page=ch-email&region=BeLux&quarter=q2')) === JSON.stringify({ page: 'ch-email', year: null, region: 'BeLux', quarter: 'q2' }))
check('parse keeps a supported year', loc.parseLocation('?page=overview&year=2027&quarter=q1').year === 2027)
check('path carries the year', loc.buildPath({ page: 'campaigns', year: 2026, region: 'UKI', quarter: 'q4' }) === '/?page=campaigns&year=2026&region=UKI&quarter=q4')
check('title names the year with the quarter', loc.locationTitle({ page: 'campaigns', year: 2027, region: 'UKI', quarter: 'q1' }) === 'Campaigns · UKI · Q1 2027')
check('parse a full path, as a ticket stores it', loc.parseLocation('/?page=board&region=NL&quarter=ytd').page === 'board')
check('parse ignores a trailing slash before the query', loc.parseLocation('/index.html/?page=budget').page === 'budget')
check('parse drops unknown values', JSON.stringify(loc.parseLocation('?page=evil&year=1999&region=x&quarter=y')) === JSON.stringify({ page: null, year: null, region: null, quarter: null }))
check('parse with nothing', loc.parseLocation('').page === null)
check('title names page, region and quarter', loc.locationTitle({ page: 'campaigns', region: 'UKI', quarter: 'q4' }) === 'Campaigns · UKI · Q4')
check('title for all regions, YTD', loc.locationTitle({ page: 'ch-seo', region: 'all', quarter: 'ytd' }) === 'Organic SEO · All Regions · YTD')
check('every page has a title, Requests included', loc.pageTitle('requests') === 'Requests' && loc.pageTitle('missing') === 'Overview')

// ── The n8n side: workflows/assets/support_requests.js, as the Code nodes run it ──
const SR = new Function(readFileSync(resolve(root, 'workflows', 'assets', 'support_requests.js'), 'utf8') + '\nreturn SR;')()
const rid = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e'
const payload = (over = {}) => JSON.stringify({
  request_id: rid, type: 'bug', problem: ' Leads figure looks doubled ', wanted: 'Match Salesforce', example: '', urgency: 'today',
  page: { path: '/?page=campaigns&region=UKI&quarter=q4', title: 'Campaigns · UKI · Q4' }, ...over,
})
const png = (key, size = 1000) => ({ key, mimeType: 'image/png', size, fileName: 'a.png' })

console.log('server: checkForm')
{
  const r = SR.checkForm(payload(), [png('screenshot_0'), { ...png('screenshot_1'), mimeType: 'image/jpeg' }])
  check('valid form passes, trimmed', !r.error && r.form.problem === 'Leads figure looks doubled' && r.form.example === null)
  check('screenshot paths under the request id, numbered, jpg for jpeg',
    r.form.screenshots[0].path === `${rid}/1.png` && r.form.screenshots[1].path === `${rid}/2.jpg`)
  check('page kept', r.form.page_path === '/?page=campaigns&region=UKI&quarter=q4' && r.form.page_title === 'Campaigns · UKI · Q4')
  check('bad JSON refused', SR.checkForm('{nope', []).error === 'Bad request.')
  check('missing request id refused', SR.checkForm(payload({ request_id: 'x' }), []).error === 'Bad request.')
  check('unknown type refused', SR.checkForm(payload({ type: 'hack' }), []).error === 'Choose what kind of request it is.')
  check('unknown urgency refused', SR.checkForm(payload({ urgency: 'now' }), []).error === 'Choose how urgent it is.')
  check('too long problem refused', /too long/.test(SR.checkForm(payload({ problem: 'x'.repeat(2001) }), []).error))
  check('six screenshots refused', SR.checkForm(payload(), [0, 1, 2, 3, 4, 5].map((i) => png(`screenshot_${i}`))).error === 'Attach at most 5 screenshots.')
  check('gif refused', SR.checkForm(payload(), [{ ...png('screenshot_0'), mimeType: 'image/gif' }]).error === 'Screenshots must be PNG, JPG or WebP images.')
  check('over 5 MB refused', SR.checkForm(payload(), [png('screenshot_0', 5 * 1024 * 1024 + 1)]).error === 'Each screenshot must be 5 MB or smaller.')
  check('full URL as page dropped', SR.checkForm(payload({ page: { path: '//evil.com/x', title: 'x' } }), []).form.page_path === null)
  check('absolute URL as page dropped', SR.checkForm(payload({ page: { path: 'https://evil.com/', title: 'x' } }), []).form.page_path === null)
  check('backslash trick dropped', SR.checkForm(payload({ page: { path: '/\\evil.com', title: 'x' } }), []).form.page_path === null)
  check('no page when toggle off', SR.checkForm(payload({ page: null }), []).form.page_path === null)
}

console.log('server: reporterName (same rule as the dashboard)')
for (const u of [
  { email: 'margot.vanlaet@cwsisecurity.com', user_metadata: { full_name: 'Margot Vanlaet' } },
  { email: 'claire@fluroltd.com', user_metadata: {} },
  { email: 'accounts@braind.io', user_metadata: { name: 'Braind AI' } },
]) check(`${u.email}`, SR.reporterName(u) === m.userDisplayName(u))

console.log('server: Slack message')
{
  const row = {
    id: 7, created_at: '2026-12-06T10:00:00Z', reporter_name: 'Margot <Vanlaet>', reporter_email: 'm@x', type: 'bug',
    problem: 'a & b\nline 2', wanted: 'c', example: 'Dublin <event>', urgency: 'week', signed_off: null,
    page_path: '/?page=campaigns&region=UKI&quarter=q4|x', page_title: 'Campaigns · UKI · Q4', screenshots: ['p/1.png'], slack_ts: '1.2',
    status: 'open', status_changed_at: null, status_changed_by: null, status_source: null,
  }
  const body = SR.postBody(row)
  const text = JSON.stringify(body.blocks)
  check('posts as CWSI Dashboard requests to #int-cwsi-mktg-dashboard',
    body.username === 'CWSI Dashboard requests' && body.channel === 'C0AU0PB8HCM' && body.icon_emoji === ':inbox_tray:')
  check('names the ticket', body.text === "CWSI Dashboard · Something's wrong · Request #7" && text.includes('CWSI Dashboard request #7'))
  check('escapes the reporter, the texts and the example',
    text.includes('Margot &lt;Vanlaet&gt;') && text.includes('a &amp; b') && text.includes('Dublin &lt;event&gt;'))
  check('quotes each line of the problem', text.includes('>a &amp; b\\n>line 2'))
  check('Where links to the live app, | encoded',
    text.includes('<https://cwsisecurity.braind.io/?page=campaigns&region=UKI&quarter=q4%7Cx|Campaigns · UKI · Q4>'))
  check('no sign-off line', !text.includes('Signed off'))
  check('no buttons in Slack', !text.includes('"actions"') && text.includes('*Open*'))
  check('mentions the screenshot in the thread', text.includes('1 screenshot in the thread'))
  check('no Where link when the toggle was off', JSON.stringify(SR.requestMessage({ ...row, page_path: null }).blocks).includes('*Where:* Not given'))
  const fixed = SR.requestMessage({ ...row, status: 'fixed', status_changed_at: '2026-12-06T11:00:00Z', status_changed_by: 'Braind AI', status_source: 'app' })
  check('fixed shows who, when and where', JSON.stringify(fixed.blocks).includes('*Fixed* by Braind AI') && JSON.stringify(fixed.blocks).includes('(in the dashboard)'))
  check('fixed in the notification text', fixed.text.endsWith('· Fixed'))
  const reopened = JSON.stringify(SR.requestMessage({ ...row, status: 'open', status_changed_at: '2026-12-06T12:00:00Z', status_changed_by: 'Margot Vanlaet', status_source: 'app' }).blocks)
  check('reopened names the admin', reopened.includes('reopened by Margot Vanlaet'))
  const del = SR.deletedMessage(7, 'Margot Vanlaet')
  check('deleted message', del.text.startsWith(':wastebasket: CWSI Dashboard request #7 was deleted in the dashboard by Margot Vanlaet'))
  check('update body keeps the channel', SR.updateBody('1.2', del).channel === 'C0AU0PB8HCM' && SR.updateBody('1.2', del).ts === '1.2')
  check('a long text is capped for Slack', SR.requestMessage({ ...row, problem: 'x'.repeat(2000) + '\n'.repeat(1000) }).blocks.every((b) => !b.text || b.text.text.length <= 3000))
}

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
