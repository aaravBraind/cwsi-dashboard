// CWSI Dashboard - Error Alerts (Sentry + Slack): "Build Alert" Code node.
// Built from the Braind sentry-setup template. Rebuild/redeploy with scripts/build_sentry_error_workflow.py.
// n8n error workflow "Build Alert" Code node: builds one Sentry event and one Slack message for a failed run.
// Fill in the CONFIG block per client; everything below it is generic.
// The Error Trigger sends { execution, workflow } for a failed run, or { trigger, workflow } when the trigger itself failed.
// The Slack post is written here, with real links. Never leave it to Sentry's Slack rule: that shows tag
// values as inline code, so run links cannot be clicked (see n8n.md "Who posts to Slack").
// Optional: an HTTP "Read failed run" node before this one (GET localhost:5678/api/v1/executions/<id>?includeData=true)
// lets it pick up a request id the frontend put in the webhook query (?_rid=). Without that node it still works.

// ---- CONFIG ----------------------------------------------------------------------------------
const CLIENT = 'cwsi-dashboard';           // Sentry tag client:<slug>
const CLIENT_LABEL = 'CWSI Dashboard';     // shown in Slack: "CWSI Dashboard workflow failed"
// From the DSN https://<key>@<host>/<projectId>. A DSN only allows sending events; it is not a secret.
const SENTRY = {
  host: 'o4512259010658304.ingest.de.sentry.io',
  projectId: '4512514867527760',
  key: '174d5b72a5cd9af771d8917de51df7c7',
  org: 'brain-bh',
  project: 'cwsi-dashboard',
};
const SLACK_CHANNEL = 'C0CMTJA3T4Z';       // #sentry-cwsi
const TIMEZONE = 'Europe/Dublin';
const TZ_LABEL = 'Irish time';
const BASE = 'https://cwsisecurity.app.n8n.cloud';
const REQUEST_ID_PARAM = '';               // the dashboard does not tag webhook calls with a request id
// What a failure in each workflow means for the dashboard, in plain words (workflow id -> sentence).
const SF = 'Salesforce data stops refreshing: funnel, pipeline, campaigns, closed-won and the Board Pack show the last good load.';
const OUTREACH = 'Outreach page numbers stop refreshing and show the last good load.';
const OUTREACH_REPORT = 'The all-time Outreach programme report tables stop refreshing.';
const SEO = 'SEO page (Search Console clicks, impressions, keywords) stops refreshing.';
const EMAIL = 'Email page (Pardot sends, opens, clicks) stops refreshing.';
const IMPACT = {
  'M9t8TmvEucW00s9I': 'Board Pack "Generate narrative" failed for whoever clicked it. The figures still show; they can retry.',
  '1tP3Qjm8oYkLfvi6': 'Old server-side Board Pack PDF route (retired: PDFs are now made in the browser). Something still called it.',
  'JHyIuGiEpH5BypOe': 'A PowerPoint export (Gamma) failed for whoever requested it; PDF and CSV exports are unaffected.',
  '1vUk2rpbcJ2EqVz4': SF,
  'Cyw9mDPcJAOJ8bbB': 'Opportunity contact roles stop refreshing (SQL and deal-contact figures).',
  'yZBI05OJkZMpgo0F': 'Events page webinar registrations and attendance stop refreshing.',
  '3OFfOlqB2BE5OeJW': 'Events page in-person attendance stops refreshing.',
  'KtcqRXOXE8cBzW0X': 'Website traffic (GA4) stops refreshing: organic and web figures go stale.',
  'LAxn5CmriQaCfGEW': 'Top pages (GA4 page report) stop refreshing.',
  'U7bfdy7TdUk0c5kB': SEO,
  'pNE2tfnAs2hFja8K': SEO,
  'JJrOvzoa2usre7Xb': SEO,
  'JzGBwYt9h2zH8Y0c': SEO,
  'cxsrUDt1DcLgnDGm': OUTREACH,
  'YMUfiQQEhaPS4iZP': OUTREACH,
  'z0QjlBvxQuXaIXHV': OUTREACH_REPORT,
  'Bu773CB5LijlpZPz': OUTREACH_REPORT,
  'XBNvAgW2TOcPFchA': OUTREACH_REPORT,
  'ldgih9063vaoLw70': OUTREACH_REPORT,
  'TV0Sg74DuGfBJrKv': OUTREACH_REPORT,
  '3FWxU4yvsGGsLPvZ': OUTREACH_REPORT,
  '8Iqj4ddbaIiDGb23': EMAIL,
  'SRlDrWvPMl8pV886': EMAIL,
  'uB0JSYwTGuEU7ATk': 'A "Raise a request" ticket did not fully reach Slack (it is saved on the Requests page; see slack_error on the ticket), or its screenshots missed the thread.',
  '8RJvlUz2Q7ESXtoK': 'A Requests page action (Mark fixed / Not planned / Reopen / Delete) failed for whoever clicked it; they saw "Couldn\'t save that".',
};
// ----------------------------------------------------------------------------------------------

const SENDER = { username: `${CLIENT_LABEL} Workflow Alerts`, icon_emoji: ':rotating_light:' };
const d = $('Error Trigger').first().json;
const wf = d.workflow || {};
const ex = d.execution || null;
const err = (ex ? ex.error : d.trigger && d.trigger.error) || {};
const workflowName = wf.name || 'Unknown workflow';
const node = (err.node && err.node.name) || (ex && ex.lastNodeExecuted) || (ex ? 'Unknown node' : 'Trigger');
const mode = (ex && ex.mode) || (d.trigger && d.trigger.mode) || 'unknown';
const message = String(err.message || 'No error message').trim();
const description = err.description ? String(err.description).trim() : '';
const workflowUrl = `${BASE}/workflow/${wf.id}`;
const runUrl = (ex && ex.url) || (ex && ex.id ? `${workflowUrl}/executions/${ex.id}` : workflowUrl);
const impact = IMPACT[wf.id] || '';

// Request id: the first node output whose query carries REQUEST_ID_PARAM (needs "Read failed run").
let requestId = null;
try {
  const run = $input.first().json;
  const rd = REQUEST_ID_PARAM && run && run.data && run.data.resultData && run.data.resultData.runData;
  for (const runs of Object.values(rd || {})) {
    const j = runs && runs[0] && runs[0].data && runs[0].data.main && runs[0].data.main[0] && runs[0].data.main[0][0] && runs[0].data.main[0][0].json;
    const v = j && j.query && j.query[REQUEST_ID_PARAM];
    if (typeof v === 'string' && v) { requestId = v; break; }
  }
} catch (e) { /* no run data: report without a request id */ }

// Temporary test workflows ("TEMP ...") go to environment "test" (no Sentry rule fires) and their post says TEST.
const isTest = /^TEMP\b/i.test(workflowName);

const now = new Date();
const when = now.toLocaleString('en-GB', { timeZone: TIMEZONE, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }) + ' ' + TZ_LABEL;

// Sentry: one issue per workflow + failing node + error type, titled "<workflow>: <node>".
const eventId = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
const tag = (v) => String(v == null ? '' : v).slice(0, 200);
const event = {
  event_id: eventId,
  timestamp: now.toISOString(),
  platform: 'node',
  level: 'error',
  logger: 'n8n',
  environment: isTest ? 'test' : 'production',
  server_name: BASE.replace(/^https?:\/\//, ''),
  transaction: workflowName,
  message: { formatted: `${workflowName}: ${node} - ${message.slice(0, 500)}` },
  exception: { values: [{ type: `${workflowName}: ${node}`, value: message.slice(0, 8000) }] },
  tags: {
    source: 'n8n',
    client: CLIENT,
    workflow_id: tag(wf.id),
    workflow_name: tag(workflowName),
    node: tag(node),
    node_type: tag(err.node && err.node.type),
    mode: tag(mode),
    execution_id: tag(ex && ex.id ? ex.id : 'none'),
    error_type: tag(err.name || 'Error'),
    http_code: tag(err.httpCode || 'none'),
    ...(requestId ? { request_id: tag(requestId) } : {}),
  },
  extra: {
    run_url: runUrl,
    workflow_url: workflowUrl,
    impact: impact || null,
    description: description || null,
    http_code: err.httpCode || null,
    retry_of: (ex && ex.retryOf) || null,
    last_node_executed: (ex && ex.lastNodeExecuted) || null,
    stack: err.stack ? String(err.stack).slice(0, 4000) : null,
  },
  fingerprint: ['n8n', String(wf.id || 'unknown'), node, err.name || 'Error'],
};
const envelope = [
  JSON.stringify({ event_id: eventId, sent_at: now.toISOString(), dsn: `https://${SENTRY.key}@${SENTRY.host}/${SENTRY.projectId}` }),
  JSON.stringify({ type: 'event' }),
  JSON.stringify(event),
].join('\n') + '\n';
const sentryUrl = `https://${SENTRY.host}/api/${SENTRY.projectId}/envelope/?sentry_key=${SENTRY.key}&sentry_version=7&sentry_client=n8n-error-workflow%2F1.0`;
const sentryEventUrl = `https://${SENTRY.org}.sentry.io/organizations/${SENTRY.org}/projects/${SENTRY.project}/events/${eventId}/`;

// Slack: posted for every failed run, no grouping.
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
let errorText = message + (description && description !== message ? `\n${description}` : '');
if (errorText.length > 1500) errorText = errorText.slice(0, 1500) + '…';
errorText = esc(errorText).replace(/```/g, "'''");
const details = [
  isTest ? `:test_tube: *[TEST, please ignore] ${esc(CLIENT_LABEL)} workflow failed*` : `:rotating_light: *${esc(CLIENT_LABEL)} workflow failed*`,
  `*Workflow:* <${workflowUrl}|${esc(workflowName)}>`,
  `*Execution:* ${ex && ex.id ? `<${runUrl}|${esc(workflowName)} - execution ${esc(ex.id)}>` : `none (the trigger failed before a run started) - <${workflowUrl}|${esc(workflowName)}>`}`,
  `*Failed at:* ${esc(node)}${err.node && err.node.type ? ` (${esc(err.node.type.replace('n8n-nodes-base.', '').replace('@n8n/n8n-nodes-langchain.', ''))})` : ''}`,
  `*When:* ${when}  ·  *Started by:* ${esc(mode)}`,
];
if (err.httpCode) details.push(`*HTTP code:* ${esc(err.httpCode)}`);
if (requestId) details.push(`*Request id:* \`${esc(requestId)}\` (same id as the app's own error, if it reported one)`);
if (ex && ex.retryOf) details.push(`*Retry of execution:* ${esc(ex.retryOf)}`);
const blocks = [
  { type: 'section', text: { type: 'mrkdwn', text: details.join('\n') } },
  { type: 'section', text: { type: 'mrkdwn', text: '*Error:*\n```' + errorText + '```' } },
];
if (impact) blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `*What it affects:* ${esc(impact)}` } });
blocks.push({
  type: 'context',
  elements: [{
    type: 'mrkdwn',
    text: `<${runUrl}|Open the failed run>  ·  <${sentryEventUrl}|View in Sentry>  ·  Execution ${ex && ex.id ? ex.id : 'none (trigger failed)'}`,
  }],
});
const slack = {
  channel: SLACK_CHANNEL,
  ...SENDER,
  unfurl_links: false,
  unfurl_media: false,
  text: `${isTest ? '[TEST] ' : ':rotating_light: '}${CLIENT_LABEL} workflow failed: ${workflowName} (at ${node}) - ${runUrl}`,
  blocks,
};

return [{ json: { sentry: { url: sentryUrl, envelope, eventId }, slack } }];
