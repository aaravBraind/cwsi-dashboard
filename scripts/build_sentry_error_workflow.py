#!/usr/bin/env python3
"""CWSI Dashboard - Error Alerts (Sentry + Slack): build, deploy and attach the n8n error workflow.

The n8n instance (cwsisecurity.app.n8n.cloud) is changed through its public API; the key is
`n8n_api_key` in .env and is never printed.

  python3 scripts/build_sentry_error_workflow.py json                 # print the workflow JSON
  python3 scripts/build_sentry_error_workflow.py create               # create it (prints the new id)
  python3 scripts/build_sentry_error_workflow.py update <alertId>     # push code/node changes (and publish)
  python3 scripts/build_sentry_error_workflow.py create-fallback      # create the fallback workflow
  python3 scripts/build_sentry_error_workflow.py update-fallback <fallbackId>
  python3 scripts/build_sentry_error_workflow.py attach <alertId> <workflowId>... [--backup-dir DIR]
  python3 scripts/build_sentry_error_workflow.py detach <alertId> <workflowId>...   # remove it again

Flow: Error Trigger -> Build Alert (workflows/assets/sentry_error_alert.js) -> Sentry: Send Event
      -> Slack: Post Alert (#sentry-cwsi) -> Check Delivery.
Sentry and Slack never stop the run on their own (continueRegularOutput); Check Delivery then
throws if either one did not accept the alert, so the run fails and this workflow's own error
workflow reports the broken alert path:

  alert workflow --fails--> "CWSI Dashboard - Alert Fallback" (Slack #int-cwsi-mktg-dashboard)
                 --fails--> "Error Workflow" (shared, Slack #int-cwsi-salesmaxxing; not edited here)
"""
import json
import os
import sys
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = "https://cwsisecurity.app.n8n.cloud"
NAME = "CWSI Dashboard - Error Alerts (Sentry + Slack)"
FALLBACK_NAME = "CWSI Dashboard - Alert Fallback (Slack)"
FALLBACK_ERROR_WORKFLOW = "f22Ifnr5X7rFgp6n"  # "CWSI Dashboard - Alert Fallback (Slack)"
SHARED_ERROR_WORKFLOW = "D6EHSjLYu0gMdqLi"  # "Error Workflow" (shared with Workstream 1/2), last resort
FALLBACK_CHANNEL = "C0AU0PB8HCM"  # #int-cwsi-mktg-dashboard
SLACK_CREDENTIAL = {"id": "imfgUHPeCXViB3Cz", "name": "Slack account 2"}
# Settings keys the public API accepts on PUT/POST.
API_SETTINGS = {
    "saveExecutionProgress", "saveManualExecutions", "saveDataErrorExecution",
    "saveDataSuccessExecution", "executionTimeout", "errorWorkflow", "timezone",
    "executionOrder", "callerPolicy", "callerIds", "timeSavedPerExecution", "availableInMCP",
    "binaryMode",
}

CHECK_DELIVERY = r"""// Fails this run when the alert did not get through, so the fallback workflow reports it instead.
const s = $('Sentry: Send Event').first().json || {};
const k = $('Slack: Post Alert').first().json || {};
const problems = [];
if (!s.id) problems.push('Sentry did not accept the event: ' + JSON.stringify(s.error || s).slice(0, 300));
if (!k.ok || !k.ts) problems.push('Slack did not post the alert: ' + JSON.stringify(k.error || k).slice(0, 300));
if (problems.length) {
  const t = $('Error Trigger').first().json || {};
  const wf = (t.workflow && t.workflow.name) || 'unknown workflow';
  const run = (t.execution && t.execution.url) || '';
  throw new Error(`CWSI Dashboard alert delivery failed for "${wf}" ${run} :: ${problems.join(' | ')}`);
}
return [{ json: { sentryEventId: s.id, slackTs: k.ts } }];
"""

STICKY = """## CWSI Dashboard - Error Alerts (Sentry + Slack)
Runs when any **CWSI dashboard** workflow fails (ingests, Board Pack, Gamma).
1. **Build Alert** writes one Sentry event (project **cwsi-dashboard**, tag `source:n8n`) and one Slack post.
2. **Sentry: Send Event** and **Slack: Post Alert** (#sentry-cwsi) never stop the run on their own.
3. **Check Delivery** fails the run if either did not get through, so this workflow's own error workflow (**Error Workflow**) posts the fallback alert.

Edit the code in the repo (`workflows/assets/sentry_error_alert.js`) and redeploy with `scripts/build_sentry_error_workflow.py update <id>`.
Workflows named `TEMP ...` are reported as tests."""


FALLBACK_JS = r"""// The dashboard alert workflow itself failed: say so in plain words, with links.
const d = $('Error Trigger').first().json || {};
const wf = d.workflow || {};
const ex = d.execution || {};
const err = (ex.error || (d.trigger && d.trigger.error) || {});
const isTest = /^TEMP\b/i.test(wf.name || '');
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
let msg = String(err.message || 'No error message');
if (msg.length > 1500) msg = msg.slice(0, 1500) + '…';
const runUrl = ex.url || `https://cwsisecurity.app.n8n.cloud/workflow/${wf.id}`;
const lines = [
  isTest ? ':test_tube: *[TEST, please ignore] CWSI Dashboard error alerting is broken*' : ':warning: *CWSI Dashboard error alerting is broken*',
  'A dashboard workflow failed, and the alert for it could not be fully delivered to Sentry and #sentry-cwsi.',
  `*Alert workflow:* <https://cwsisecurity.app.n8n.cloud/workflow/${wf.id}|${esc(wf.name || 'unknown')}>`,
  `*Alert run:* <${runUrl}|execution ${esc(ex.id || 'none')}> (open it to see which workflow originally failed)`,
  `*Failed at:* ${esc((err.node && err.node.name) || ex.lastNodeExecuted || 'unknown')}`,
];
return [{ json: { channel: '__CHANNEL__', username: 'CWSI Dashboard Alert Fallback', icon_emoji: ':warning:',
  unfurl_links: false, unfurl_media: false,
  text: (isTest ? '[TEST] ' : '') + 'CWSI Dashboard error alerting is broken - ' + runUrl,
  blocks: [
    { type: 'section', text: { type: 'mrkdwn', text: lines.join('\n') } },
    { type: 'section', text: { type: 'mrkdwn', text: '*Error:*\n```' + esc(msg).replace(/```/g, "'''") + '```' } },
  ] } }];
"""

FALLBACK_CHECK = r"""const k = $input.first().json || {};
if (!k.ok || !k.ts) throw new Error('Fallback Slack post failed: ' + JSON.stringify(k.error || k).slice(0, 300));
return [{ json: { slackTs: k.ts } }];
"""


def build_fallback():
    nodes = [
        {"id": "b2e0f000-0000-4000-8000-000000000001", "name": "Sticky Note", "type": "n8n-nodes-base.stickyNote",
         "typeVersion": 1, "position": [-80, -220], "parameters": {"width": 560, "height": 220, "content":
            "## CWSI Dashboard - Alert Fallback (Slack)\nRuns only when **CWSI Dashboard - Error Alerts (Sentry + Slack)** "
            "itself fails (Sentry or #sentry-cwsi did not take the alert). Posts to **#int-cwsi-mktg-dashboard**.\n"
            "If this post fails too, its own error workflow (**Error Workflow**) posts to #int-cwsi-salesmaxxing.\n"
            "Source: `scripts/build_sentry_error_workflow.py`."}},
        {"id": "b2e0f000-0000-4000-8000-000000000002", "name": "Error Trigger", "type": "n8n-nodes-base.errorTrigger",
         "typeVersion": 1, "position": [0, 100], "parameters": {}},
        {"id": "b2e0f000-0000-4000-8000-000000000003", "name": "Build Message", "type": "n8n-nodes-base.code",
         "typeVersion": 2, "position": [220, 100], "parameters": {"jsCode": FALLBACK_JS.replace("__CHANNEL__", FALLBACK_CHANNEL)}},
        {"id": "b2e0f000-0000-4000-8000-000000000004", "name": "Slack: Post Fallback", "type": "n8n-nodes-base.httpRequest",
         "typeVersion": 4.2, "position": [440, 100], "retryOnFail": True, "maxTries": 3, "waitBetweenTries": 2000,
         "credentials": {"slackApi": SLACK_CREDENTIAL},
         "parameters": {"method": "POST", "url": "https://slack.com/api/chat.postMessage",
                        "authentication": "predefinedCredentialType", "nodeCredentialType": "slackApi",
                        "sendBody": True, "specifyBody": "json", "jsonBody": "={{ JSON.stringify($json) }}",
                        "options": {"timeout": 15000}}},
        {"id": "b2e0f000-0000-4000-8000-000000000005", "name": "Check Slack", "type": "n8n-nodes-base.code",
         "typeVersion": 2, "position": [660, 100], "parameters": {"jsCode": FALLBACK_CHECK}},
    ]
    chain = ["Error Trigger", "Build Message", "Slack: Post Fallback", "Check Slack"]
    connections = {a: {"main": [[{"node": b, "type": "main", "index": 0}]]} for a, b in zip(chain, chain[1:])}
    settings = {"executionOrder": "v1", "errorWorkflow": SHARED_ERROR_WORKFLOW, "timezone": "Europe/Dublin",
                "saveDataErrorExecution": "all", "saveDataSuccessExecution": "all"}
    return {"name": FALLBACK_NAME, "nodes": nodes, "connections": connections, "settings": settings}


def publish(wf_id):
    """PUT saves a new version; publish it so the live (active) version runs the new code."""
    call("POST", f"workflows/{wf_id}/activate")
    w = call("GET", f"workflows/{wf_id}")
    if not w.get("active") or w.get("versionId") != w.get("activeVersionId"):
        raise RuntimeError(f"{wf_id}: not published (active={w.get('active')})")


def api_key():
    with open(os.path.join(ROOT, ".env")) as f:
        for line in f:
            if line.startswith("n8n_api_key="):
                return line.split("=", 1)[1].strip()
    sys.exit("n8n_api_key missing from .env")


def call(method, path, body=None):
    # curl rather than urllib: macOS Python often lacks CA certs.
    args = ["curl", "-sS", "-X", method, f"{BASE}/api/v1/{path}",
            "-H", f"X-N8N-API-KEY: {api_key()}", "-H", "Content-Type: application/json",
            "-w", "\n%{http_code}"]
    if body is not None:
        args += ["--data-binary", "@-"]
    out = subprocess.run(args, input=json.dumps(body) if body is not None else None,
                         capture_output=True, text=True, check=True).stdout
    text, code = out.rsplit("\n", 1)
    if not code.startswith("2"):
        raise RuntimeError(f"{method} {path} -> HTTP {code}: {text[:500]}")
    return json.loads(text) if text.strip() else {}


def build():
    code = open(os.path.join(ROOT, "workflows/assets/sentry_error_alert.js")).read()
    retry = {"retryOnFail": True, "maxTries": 3, "waitBetweenTries": 2000, "onError": "continueRegularOutput"}
    nodes = [
        {"id": "a1d0e000-0000-4000-8000-000000000001", "name": "Sticky Note", "type": "n8n-nodes-base.stickyNote",
         "typeVersion": 1, "position": [-80, -260], "parameters": {"content": STICKY, "height": 300, "width": 620}},
        {"id": "a1d0e000-0000-4000-8000-000000000002", "name": "Error Trigger", "type": "n8n-nodes-base.errorTrigger",
         "typeVersion": 1, "position": [0, 120], "parameters": {}},
        {"id": "a1d0e000-0000-4000-8000-000000000003", "name": "Build Alert", "type": "n8n-nodes-base.code",
         "typeVersion": 2, "position": [220, 120], "parameters": {"jsCode": code}},
        {"id": "a1d0e000-0000-4000-8000-000000000004", "name": "Sentry: Send Event", "type": "n8n-nodes-base.httpRequest",
         "typeVersion": 4.2, "position": [440, 120], **retry,
         "parameters": {"method": "POST", "url": "={{ $json.sentry.url }}", "sendBody": True,
                        "contentType": "raw", "rawContentType": "application/x-sentry-envelope",
                        "body": "={{ $json.sentry.envelope }}", "options": {"timeout": 15000}}},
        {"id": "a1d0e000-0000-4000-8000-000000000005", "name": "Slack: Post Alert", "type": "n8n-nodes-base.httpRequest",
         "typeVersion": 4.2, "position": [660, 120], **retry,
         "credentials": {"slackApi": SLACK_CREDENTIAL},
         "parameters": {"method": "POST", "url": "https://slack.com/api/chat.postMessage",
                        "authentication": "predefinedCredentialType", "nodeCredentialType": "slackApi",
                        "sendBody": True, "specifyBody": "json",
                        "jsonBody": "={{ JSON.stringify($('Build Alert').first().json.slack) }}",
                        "options": {"timeout": 15000}}},
        {"id": "a1d0e000-0000-4000-8000-000000000006", "name": "Check Delivery", "type": "n8n-nodes-base.code",
         "typeVersion": 2, "position": [880, 120], "parameters": {"jsCode": CHECK_DELIVERY}},
    ]
    chain = ["Error Trigger", "Build Alert", "Sentry: Send Event", "Slack: Post Alert", "Check Delivery"]
    connections = {a: {"main": [[{"node": b, "type": "main", "index": 0}]]} for a, b in zip(chain, chain[1:])}
    settings = {"executionOrder": "v1", "errorWorkflow": FALLBACK_ERROR_WORKFLOW, "timezone": "Europe/Dublin",
                "saveDataErrorExecution": "all", "saveDataSuccessExecution": "all"}
    return {"name": NAME, "nodes": nodes, "connections": connections, "settings": settings}


def put_settings(wf_id, error_workflow, backup_dir=None, expect_current=(None,)):
    cur = call("GET", f"workflows/{wf_id}")
    if backup_dir:
        os.makedirs(backup_dir, exist_ok=True)
        with open(os.path.join(backup_dir, f"{wf_id}.json"), "w") as f:
            json.dump(cur, f, indent=1)
    have = (cur.get("settings") or {}).get("errorWorkflow") or None
    if have not in expect_current:
        raise RuntimeError(f"{wf_id} ({cur['name']}): errorWorkflow is {have!r}, expected one of {expect_current}; skipped")
    if cur.get("versionId") != cur.get("activeVersionId") and cur.get("active"):
        raise RuntimeError(f"{wf_id} ({cur['name']}) has an unpublished draft; skipped so it is not released")
    settings = {k: v for k, v in (cur.get("settings") or {}).items() if k in API_SETTINGS}
    # The API merges settings: leaving errorWorkflow out keeps the old value, null is rejected,
    # and "" clears it.
    settings["errorWorkflow"] = error_workflow or ""
    body = {"name": cur["name"], "nodes": cur["nodes"], "connections": cur["connections"],
            "settings": settings, "staticData": cur.get("staticData")}
    call("PUT", f"workflows/{wf_id}", body)
    after = call("GET", f"workflows/{wf_id}")
    problems = [k for k in ("active", "nodes", "connections", "staticData") if after.get(k) != cur.get(k)]
    if ((after.get("settings") or {}).get("errorWorkflow") or None) != (error_workflow or None):
        problems.append("errorWorkflow not saved")
    return cur, after, problems


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    cmd = sys.argv[1]
    if cmd == "json":
        print(json.dumps(build(), indent=1))
    elif cmd == "create":
        print(call("POST", "workflows", build())["id"])
    elif cmd in ("update", "update-fallback"):
        wf_id = sys.argv[2]
        cur = call("GET", f"workflows/{wf_id}")
        body = build() if cmd == "update" else build_fallback()
        body["staticData"] = cur.get("staticData")
        call("PUT", f"workflows/{wf_id}", body)
        publish(wf_id)
        print("updated and published", wf_id)
    elif cmd == "create-fallback":
        wf_id = call("POST", "workflows", build_fallback())["id"]
        publish(wf_id)
        print(wf_id)
    elif cmd in ("attach", "detach"):
        args = sys.argv[2:]
        backup_dir = None
        if "--backup-dir" in args:
            i = args.index("--backup-dir")
            backup_dir = args[i + 1]
            args = args[:i] + args[i + 2:]
        alert_id = args.pop(0)
        failed = 0
        for wf_id in args:
            try:
                if cmd == "attach":
                    cur, after, problems = put_settings(wf_id, alert_id, backup_dir, expect_current=(None, alert_id))
                else:
                    cur, after, problems = put_settings(wf_id, None, backup_dir, expect_current=(alert_id,))
                flag = "OK " if not problems else "CHECK"
                failed += bool(problems)
                print(flag, wf_id, cur["name"][:55].ljust(55), "active", cur.get("active"), "->", after.get("active"),
                      "| activeVersion same:", cur.get("activeVersionId") == after.get("activeVersionId"),
                      "| errorWorkflow:", (after.get("settings") or {}).get("errorWorkflow"), problems or "")
            except Exception as e:  # keep going, report every workflow
                failed += 1
                print("FAIL", wf_id, e)
        sys.exit(1 if failed else 0)
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main()
