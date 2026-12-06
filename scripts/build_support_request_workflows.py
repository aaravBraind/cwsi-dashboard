"""Build the two n8n workflows behind the CWSI dashboard's "Raise a request"
(supabase/migrations/20261206000000_support_requests.sql).

    python3 scripts/build_support_request_workflows.py            # writes the JSON only
    python3 scripts/build_support_request_workflows.py --deploy   # also creates/updates them on n8n (a new one stays inactive)
    python3 scripts/build_support_request_workflows.py --activate # deploy + activate (publishes the new version)

  CWSI Dashboard requests - raise    POST /webhook/cwsi-raise-request    (the form, multipart)
  CWSI Dashboard requests - manage   POST /webhook/cwsi-manage-request   (Requests page)

No buttons in Slack (decided 6 Dec 2026): tickets are closed on the dashboard's
Requests page and the Slack message is redrawn to match.

Slack goes through n8n's existing bot ("Slack account 2", the n8n.cloud app in
BraindAI): chat:write.customize lets it post as "CWSI Dashboard requests", and
files:write puts screenshots in the ticket's thread (both scopes checked
6 Dec 2026; the bot is a member of #int-cwsi-mktg-dashboard). The bot token
never leaves n8n.

Security: the webhooks are open and their URLs ship in the dashboard bundle,
so both workflows ask GoTrue to validate the caller's own session token (and
public.is_admin(), with that token, for manage). The service role key stays
in n8n's "CWSI Supabase API" credential.

Shared logic: workflows/assets/support_requests.js, pasted into each Code
node that needs it. Reads n8n_api_key, VITE_SUPABASE_URL and
VITE_SUPABASE_ANON_KEY (public) from .env; prints no secrets.

n8n here is 2.x with publishing: a PUT saves a new version but the live
(active) workflow keeps running the old one until it is published
(POST /activate). So after changing a live workflow, run with --activate.
"""
import json
import os
import subprocess
import sys
import uuid

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
LIB = open(os.path.join(ROOT, "workflows/assets/support_requests.js")).read()
OUT_DIR = os.path.join(ROOT, "workflows/support_requests")

_env = {}
for _line in open(os.path.join(ROOT, ".env")):
    if "=" in _line:
        _k, _v = _line.split("=", 1)
        _env[_k.strip()] = _v.strip().strip("\"'")
SB = _env["VITE_SUPABASE_URL"].rstrip("/")
ANON = _env["VITE_SUPABASE_ANON_KEY"]  # public: it ships in the dashboard bundle

N8N = "https://cwsisecurity.app.n8n.cloud"
SUPA = {"supabaseApi": {"id": "lYcyPIimg3Seqq3B", "name": "CWSI Supabase API"}}  # service role
SLACK = {"slackApi": {"id": "imfgUHPeCXViB3Cz", "name": "Slack account 2"}}       # n8n.cloud bot
ERROR_WORKFLOW = "LyoJWOuEw8JpQFb6"  # CWSI Dashboard - Error Alerts (Sentry + #sentry-cwsi)
CHANNEL = "C0AU0PB8HCM"  # #int-cwsi-mktg-dashboard; keep in step with CHANNEL in support_requests.js
SLACK_API = "https://slack.com/api/"
TABLE = SB + "/rest/v1/support_requests"


def _id(wf, name):
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"cwsi-support-requests/{wf}/{name}"))


class Flow:
    def __init__(self, key, name):
        self.key, self.name, self.nodes, self.conn, self.x = key, name, [], {}, 0

    def add(self, name, ntype, version, params, creds=None, **extra):
        node = {"id": _id(self.key, name), "name": name, "type": ntype, "typeVersion": version,
                "position": [len(self.nodes) * 220, 0], "parameters": params, **extra}
        if creds:
            node["credentials"] = creds
        self.nodes.append(node)
        return name

    def link(self, a, b, out=0):
        outs = self.conn.setdefault(a, {"main": []})["main"]
        while len(outs) <= out:
            outs.append([])
        outs[out].append({"node": b, "type": "main", "index": 0})

    def chain(self, *names):
        for a, b in zip(names, names[1:]):
            self.link(a, b)

    # ── node helpers ─────────────────────────────────────────────────────────
    def webhook(self, path, mode="responseNode", options=None):
        return self.add("Webhook", "n8n-nodes-base.webhook", 2.1,
                        {"httpMethod": "POST", "path": path, "responseMode": mode, "options": options or {}},
                        webhookId=_id(self.key, "webhook-id"))

    def code(self, name, js, lib=True):
        return self.add(name, "n8n-nodes-base.code", 2, {"jsCode": (LIB + "\n" if lib else "") + js.strip() + "\n"})

    def http(self, name, method, url, cred=None, headers=(), json_body=None, form=None, binary=None, query=None,
             never_error=True):
        p = {"method": method, "url": url, "options": {}}
        if never_error:
            p["options"]["response"] = {"response": {"fullResponse": True, "neverError": True}}
        creds = None
        if cred == "supa":
            p.update(authentication="predefinedCredentialType", nodeCredentialType="supabaseApi")
            creds = SUPA
        elif cred == "slack":
            p.update(authentication="predefinedCredentialType", nodeCredentialType="slackApi")
            creds = SLACK
        else:
            p["authentication"] = "none"
        if headers:
            p["sendHeaders"] = True
            p["headerParameters"] = {"parameters": [{"name": k, "value": v} for k, v in headers]}
        if query:
            p["sendQuery"] = True
            p["queryParameters"] = {"parameters": [{"name": k, "value": v} for k, v in query]}
        if json_body is not None:
            p.update(sendBody=True, specifyBody="json", jsonBody=json_body)
        if form is not None:
            p.update(sendBody=True, contentType="form-urlencoded",
                     bodyParameters={"parameters": [{"name": k, "value": v} for k, v in form]})
        if binary is not None:
            p.update(sendBody=True, contentType="binaryData", inputDataFieldName=binary)
        return self.add(name, "n8n-nodes-base.httpRequest", 4.2, p, creds)

    def if_(self, name, expr):
        return self.add(name, "n8n-nodes-base.if", 2.2, {
            "conditions": {
                "options": {"caseSensitive": True, "leftValue": "", "typeValidation": "loose", "version": 2},
                "conditions": [{"id": _id(self.key, name + "/cond"), "leftValue": "={{ " + expr + " }}", "rightValue": "",
                                "operator": {"type": "boolean", "operation": "true", "singleValue": True}}],
                "combinator": "and"},
            "options": {}})

    def respond(self, name, body_expr):
        return self.add(name, "n8n-nodes-base.respondToWebhook", 1.1, {
            "respondWith": "json", "responseBody": "={{ " + body_expr + " }}",
            "options": {"responseCode": "={{ $json.status || 200 }}"}})

    def json(self):
        # Lay the nodes out left to right by their longest path from the webhook,
        # stacking nodes that share a column.
        depth = {"Webhook": 0}
        for _ in self.nodes:
            for a, v in self.conn.items():
                for outs in v["main"]:
                    for c in outs:
                        if a in depth and depth.get(c["node"], -1) < depth[a] + 1:
                            depth[c["node"]] = depth[a] + 1
        rows = {}
        for n in self.nodes:
            d = depth.get(n["name"], 0)
            n["position"] = [d * 240, rows.get(d, 0) * 200]
            rows[d] = rows.get(d, 0) + 1
        return {"name": self.name, "nodes": self.nodes, "connections": self.conn,
                "settings": {"executionOrder": "v1", "errorWorkflow": ERROR_WORKFLOW, "callerPolicy": "workflowsFromSameOwner"}}


USER_HEADERS = [("apikey", ANON), ("Authorization", "={{ $('Webhook').first().json.headers.authorization || '' }}")]
RESPOND_BODY = "$json.ok ? { ok: true, ticket: $json.ticket } : { ok: false, error: $json.error }"
PATCH_BY_ID = "={{ `" + TABLE + "?id=eq.${ $json.id }` }}"


# ── 1. raise ──────────────────────────────────────────────────────────────────
def build_raise():
    f = Flow("raise", "CWSI Dashboard requests - raise")
    f.webhook("cwsi-raise-request")
    f.code("Check Form", r"""
// The form: a `payload` JSON field plus up to five files, screenshot_0..screenshot_4.
const it = $input.first();
const files = [];
let extra = 0;
for (const [key, b] of Object.entries(it.binary || {})) {
  if (!/^screenshot_[0-4]$/.test(key)) { extra++; continue; }
  const buf = await this.helpers.getBinaryDataBuffer(0, key);
  files.push({ key, mimeType: b.mimeType, size: buf.length, fileName: b.fileName });
}
files.sort((a, b) => a.key.localeCompare(b.key));
const res = extra ? { error: 'Bad request.' } : SR.checkForm((it.json.body || {}).payload, files);
return [{ json: res.error ? { ok: false, status: 400, error: res.error } : { ok: true, form: res.form } }];
""")
    f.http("Verify Caller", "GET", SB + "/auth/v1/user", headers=USER_HEADERS)
    f.code("Who", r"""
// The caller must hold a real CWSI dashboard session (GoTrue checked the token).
const v = $input.first().json;
if (v.statusCode !== 200 || !v.body || !v.body.id) return [{ json: { ok: false, status: 401, error: 'Please sign in again.' } }];
const checked = $('Check Form').first().json;
if (!checked.ok) return [{ json: checked }];
const u = v.body, fm = checked.form;
return [{ json: {
  ok: true,
  user_id: u.id,
  screenshots: fm.screenshots,
  row: {
    request_id: fm.request_id, created_by: u.id,
    reporter_name: SR.reporterName(u), reporter_email: u.email || null,
    type: fm.type, problem: fm.problem, wanted: fm.wanted, example: fm.example, urgency: fm.urgency,
    signed_off: null, page_path: fm.page_path, page_title: fm.page_title,
  },
} }];
""")
    f.if_("Allowed?", "$json.ok === true")
    f.respond("Respond", RESPOND_BODY)
    # Saved before Slack, so nothing is lost if Slack is down. request_id is
    # unique: a retry of the same form lands on the same row.
    f.http("Save Ticket", "POST", TABLE + "?on_conflict=request_id", cred="supa",
           headers=[("Prefer", "resolution=ignore-duplicates,return=minimal")],
           json_body="={{ JSON.stringify($json.row) }}")
    f.http("Load Ticket", "GET",
           "={{ `" + TABLE + "?select=*&request_id=eq.${ $('Who').first().json.row.request_id }` }}", cred="supa")
    f.code("Check Ticket", r"""
const save = $('Save Ticket').first().json;
if (save.statusCode >= 300) throw new Error(`Saving the ticket failed: HTTP ${save.statusCode} ${JSON.stringify(save.body).slice(0, 300)}`);
const load = $input.first().json;
const row = Array.isArray(load.body) ? load.body[0] : null;
if (load.statusCode !== 200 || !row) throw new Error(`Reading the ticket back failed: HTTP ${load.statusCode}`);
const who = $('Who').first().json;
if (row.created_by !== who.user_id) return [{ json: { ok: false, status: 400, error: 'Bad request.', done: true } }];
if (row.slack_ts) return [{ json: { ok: true, status: 200, ticket: `#${row.id}`, done: true } }];
return [{ json: { ok: true, done: false, row, screenshots: who.screenshots } }];
""")
    f.if_("Already done?", "$json.done === true")
    f.if_("Screenshots?", "$json.screenshots.length > 0")
    f.code("Screenshot Items", r"""
const src = $('Webhook').first().binary || {};
const t = $input.first().json;
return t.screenshots.map((s) => ({ json: { id: t.row.id, path: s.path, mimeType: s.mimeType }, binary: { file: src[s.key] } }));
""", lib=False)
    f.http("Store Screenshot", "POST",
           "={{ `" + SB + "/storage/v1/object/request-screenshots/${ $json.path }` }}", cred="supa",
           headers=[("x-upsert", "true"), ("Content-Type", "={{ $json.mimeType }}")], binary="file")
    f.code("Stored", r"""
// A screenshot that fails to store is left out; the ticket still goes.
const items = $('Screenshot Items').all();
const res = $input.all();
const stored = items.filter((it, i) => res[i] && res[i].json.statusCode >= 200 && res[i].json.statusCode < 300).map((it) => it.json.path);
return [{ json: { id: items[0].json.id, screenshots: stored } }];
""", lib=False)
    f.http("Save Paths", "PATCH", PATCH_BY_ID, cred="supa", headers=[("Prefer", "return=representation")],
           json_body="={{ JSON.stringify({ screenshots: $json.screenshots }) }}")
    f.code("Build Message", r"""
const j = $input.first().json;
let row = $('Check Ticket').first().json.row;
if (j.statusCode !== undefined) {  // after Save Paths
  if (j.statusCode >= 300 || !Array.isArray(j.body) || !j.body[0]) throw new Error(`Saving screenshot paths failed: HTTP ${j.statusCode}`);
  row = j.body[0];
}
return [{ json: { row, body: SR.postBody(row) } }];
""")
    f.http("Post to Slack", "POST", SLACK_API + "chat.postMessage", cred="slack",
           json_body="={{ JSON.stringify($json.body) }}")
    f.code("Check Post", r"""
const r = $input.first().json;
const row = $('Build Message').first().json.row;
const ok = r.statusCode === 200 && r.body && r.body.ok === true;
return [{ json: {
  id: row.id,
  posted: ok,
  slack_ts: ok ? r.body.ts : null,
  slack_error: ok ? null : String((r.body && r.body.error) || `HTTP ${r.statusCode}`).slice(0, 500),
  screenshots: row.screenshots || [],
} }];
""", lib=False)
    f.http("Save Slack Result", "PATCH", PATCH_BY_ID, cred="supa", headers=[("Prefer", "return=minimal")],
           json_body="={{ JSON.stringify({ slack_ts: $json.slack_ts, slack_error: $json.slack_error }) }}")
    f.if_("Posted?", "$('Check Post').first().json.posted === true")
    # Not posted: the ticket is saved with Slack's error on it; tell the user and alert.
    f.code("Not Sent", "return [{ json: { ok: false, status: 502, error: SR.SEND_FAILED } }];")
    f.respond("Respond Not Sent", RESPOND_BODY)
    f.add("Alert", "n8n-nodes-base.stopAndError", 1, {
        "errorMessage": "={{ `Slack refused CWSI Dashboard request #${ $('Check Post').first().json.id }: ${ $('Check Post').first().json.slack_error }` }}"})
    # Posted: keep the link, answer the user, then put the screenshots in the thread.
    f.http("Get Link", "GET", SLACK_API + "chat.getPermalink", cred="slack",
           query=[("channel", CHANNEL), ("message_ts", "={{ $('Check Post').first().json.slack_ts }}")])
    f.http("Save Link", "PATCH", "={{ `" + TABLE + "?id=eq.${ $('Check Post').first().json.id }` }}", cred="supa",
           headers=[("Prefer", "return=minimal")],
           json_body="={{ JSON.stringify({ slack_url: ($json.body && $json.body.ok && $json.body.permalink) || null }) }}")
    f.code("Sent", "const id = $('Check Post').first().json.id;\nreturn [{ json: { ok: true, status: 200, ticket: `#${id}` } }];", lib=False)
    f.respond("Respond Sent", RESPOND_BODY)
    f.if_("Thread files?", "$('Check Post').first().json.screenshots.length > 0")
    f.code("Thread Items", r"""
const src = $('Webhook').first().binary || {};
const stored = new Set($('Check Post').first().json.screenshots);
return $('Check Ticket').first().json.screenshots
  .filter((s) => stored.has(s.path))
  .map((s) => ({ json: { filename: s.name, length: s.size }, binary: { file: src[s.key] } }));
""", lib=False)
    f.http("Get Upload URL", "POST", SLACK_API + "files.getUploadURLExternal", cred="slack",
           form=[("filename", "={{ $json.filename }}"), ("length", "={{ $json.length }}")])
    f.code("Attach Bytes", r"""
const src = $('Thread Items').all();
return $input.all().map((it, i) => {
  const b = it.json.body || {};
  if (!b.ok) throw new Error(`Slack files.getUploadURLExternal: ${b.error || it.json.statusCode}`);
  return { json: { upload_url: b.upload_url, file_id: b.file_id, title: src[i].json.filename }, binary: { file: src[i].binary.file } };
});
""", lib=False)
    f.http("Upload Bytes", "POST", "={{ $json.upload_url }}", binary="file", never_error=False)
    f.code("Complete Items", r"""
const files = $('Attach Bytes').all().map((it) => ({ id: it.json.file_id, title: it.json.title }));
return [{ json: { files, channel_id: SR.CHANNEL, thread_ts: $('Check Post').first().json.slack_ts } }];
""", lib=True)
    f.http("Complete Upload", "POST", SLACK_API + "files.completeUploadExternal", cred="slack",
           json_body="={{ JSON.stringify($json) }}")
    f.code("Check Upload", r"""
const r = $input.first().json;
if (!(r.body && r.body.ok)) throw new Error(`Screenshots for CWSI Dashboard request #${$('Check Post').first().json.id} didn't reach the Slack thread: ${(r.body && r.body.error) || r.statusCode}`);
return [{ json: { ok: true } }];
""", lib=False)

    f.chain("Webhook", "Check Form", "Verify Caller", "Who", "Allowed?")
    f.link("Allowed?", "Save Ticket", 0)
    f.link("Allowed?", "Respond", 1)
    f.chain("Save Ticket", "Load Ticket", "Check Ticket", "Already done?")
    f.link("Already done?", "Respond", 0)
    f.link("Already done?", "Screenshots?", 1)
    f.link("Screenshots?", "Screenshot Items", 0)
    f.link("Screenshots?", "Build Message", 1)
    f.chain("Screenshot Items", "Store Screenshot", "Stored", "Save Paths", "Build Message")
    f.chain("Build Message", "Post to Slack", "Check Post", "Save Slack Result", "Posted?")
    f.link("Posted?", "Get Link", 0)
    f.link("Posted?", "Not Sent", 1)
    f.chain("Not Sent", "Respond Not Sent", "Alert")
    f.chain("Get Link", "Save Link", "Sent", "Respond Sent", "Thread files?")
    f.link("Thread files?", "Thread Items", 0)
    f.chain("Thread Items", "Get Upload URL", "Attach Bytes", "Upload Bytes", "Complete Items", "Complete Upload", "Check Upload")
    for n in f.nodes:
        if n["name"] == "Complete Items":
            n["executeOnce"] = True
    return f


# ── 2. manage ─────────────────────────────────────────────────────────────────
def build_manage():
    f = Flow("manage", "CWSI Dashboard requests - manage")
    f.webhook("cwsi-manage-request")
    f.http("Verify Caller", "GET", SB + "/auth/v1/user", headers=USER_HEADERS)
    f.http("Check Admin", "POST", SB + "/rest/v1/rpc/is_admin", headers=USER_HEADERS, json_body="{}")
    f.code("Check Caller", r"""
// Admins only: GoTrue checks the token, public.is_admin() is asked with that same token.
const v = $('Verify Caller').first().json, a = $input.first().json;
const body = $('Webhook').first().json.body || {};
const deny = (status, error) => [{ json: { ok: false, status, error } }];
if (v.statusCode !== 200 || !v.body || !v.body.id) return deny(401, 'Please sign in again.');
if (a.statusCode !== 200) throw new Error(`is_admin returned HTTP ${a.statusCode}`);
if (!(a.body === true || a.body === 'true')) return deny(403, 'Only admins can manage requests.');
const id = Number(body.id);
if (!Number.isInteger(id) || id <= 0) return deny(400, 'Bad request.');
if (body.action === 'set_status') { if (!SR.STATUSES.includes(body.status)) return deny(400, 'Bad request.'); }
else if (body.action !== 'delete') return deny(400, 'Bad request.');
return [{ json: { ok: true, action: body.action, id, status: body.status || null, by: SR.reporterName(v.body) || 'an admin' } }];
""")
    f.if_("Allowed?", "$json.ok === true")
    f.respond("Respond", "$json.ok ? { ok: true, warning: $json.warning || null } : { ok: false, error: $json.error }")
    f.http("Load Ticket", "GET", "={{ `" + TABLE + "?select=*&id=eq.${ $json.id }` }}", cred="supa")
    f.code("Found?", r"""
const r = $input.first().json, c = $('Check Caller').first().json;
if (r.statusCode !== 200) throw new Error(`Loading request #${c.id} failed: HTTP ${r.statusCode}`);
const row = Array.isArray(r.body) ? r.body[0] : null;
if (!row) return [{ json: { ok: false, status: 404, error: 'That request no longer exists. Refresh the page.' } }];
return [{ json: { ...c, row } }];
""", lib=False)
    f.if_("Exists?", "$json.ok === true")
    f.if_("Delete?", "$json.action === 'delete'")
    # set_status
    f.http("Save Status", "PATCH", PATCH_BY_ID, cred="supa", headers=[("Prefer", "return=representation")],
           json_body="={{ JSON.stringify({ status: $json.status, status_changed_at: new Date().toISOString(), status_changed_by: $json.by, status_source: 'app' }) }}")
    f.code("Status Message", r"""
const r = $input.first().json, c = $('Found?').first().json;
if (r.statusCode >= 300) throw new Error(`Saving the status of request #${c.id} failed: HTTP ${r.statusCode}`);
const row = Array.isArray(r.body) ? r.body[0] : null;
if (!row) return [{ json: { ok: false, status: 404, error: 'That request no longer exists. Refresh the page.' } }];
return [{ json: { ok: true, status: 200, slack_ts: row.slack_ts, message: SR.requestMessage(row), warning: null } }];
""")
    # delete: screenshots first (private storage), then the row.
    f.http("Remove Screenshots", "DELETE", SB + "/storage/v1/object/request-screenshots", cred="supa",
           json_body="={{ JSON.stringify({ prefixes: $json.row.screenshots || [] }) }}")
    f.http("Delete Ticket", "DELETE", "={{ `" + TABLE + "?id=eq.${ $('Found?').first().json.id }` }}", cred="supa",
           headers=[("Prefer", "return=minimal")])
    f.code("Deleted Message", r"""
const r = $input.first().json, c = $('Found?').first().json;
if (r.statusCode >= 300) throw new Error(`Deleting request #${c.id} failed: HTTP ${r.statusCode}`);
const shots = $('Remove Screenshots').first().json;
const warning = (c.row.screenshots || []).length && shots.statusCode >= 300 ? 'Deleted, but its screenshots could not be removed from storage.' : null;
return [{ json: { ok: true, status: 200, slack_ts: c.row.slack_ts, message: SR.deletedMessage(c.id, c.by), warning } }];
""")
    f.if_("In Slack?", "$json.ok === true && !!$json.slack_ts")
    f.http("Update Slack", "POST", SLACK_API + "chat.update", cred="slack",
           json_body="={{ JSON.stringify({ channel: '" + CHANNEL + "', ts: $json.slack_ts, ...$json.message }) }}")
    f.code("Result", r"""
const j = $input.first().json;
if (j.statusCode === undefined) return [{ json: j }];  // nothing to redraw
// After Update Slack: the message came from whichever branch ran (an IF node can't be read back).
const base = ($('Status Message').isExecuted ? $('Status Message') : $('Deleted Message')).first().json;
const ok = j.body && j.body.ok === true;
const warning = ok ? base.warning : `Saved, but the Slack message couldn't be updated (${(j.body && j.body.error) || j.statusCode}).`;
return [{ json: { ...base, warning } }];
""", lib=False)

    f.chain("Webhook", "Verify Caller", "Check Admin", "Check Caller", "Allowed?")
    f.link("Allowed?", "Load Ticket", 0)
    f.link("Allowed?", "Respond", 1)
    f.chain("Load Ticket", "Found?", "Exists?")
    f.link("Exists?", "Delete?", 0)
    f.link("Exists?", "Respond", 1)
    f.link("Delete?", "Remove Screenshots", 0)
    f.link("Delete?", "Save Status", 1)
    f.chain("Remove Screenshots", "Delete Ticket", "Deleted Message", "In Slack?")
    f.chain("Save Status", "Status Message", "In Slack?")
    f.link("In Slack?", "Update Slack", 0)
    f.link("In Slack?", "Result", 1)
    f.chain("Update Slack", "Result", "Respond")
    return f


FLOWS = [build_raise(), build_manage()]


def _key():
    for line in open(os.path.join(ROOT, ".env")):
        if line.startswith("n8n_api_key="):
            return line.split("=", 1)[1].strip().strip("\"'")  # the .env value carries trailing whitespace
    raise SystemExit("n8n_api_key missing from .env")


def call(method, path, body=None):
    # curl rather than urllib: macOS Python often lacks CA certs. The key goes in
    # through stdin config, so it never shows in the process list.
    args = ["curl", "-sS", "-X", method, f"{N8N}/api/v1/{path}", "-K", "-",
            "-H", "Content-Type: application/json", "-w", "\n%{http_code}"]
    cfg = f'header = "X-N8N-API-KEY: {_key()}"\n'
    if body is not None:
        args += ["--data-binary", "@" + _write_tmp(body)]
    out = subprocess.run(args, input=cfg, capture_output=True, text=True, check=True).stdout
    text, code = out.rsplit("\n", 1)
    if not code.startswith("2"):
        raise RuntimeError(f"{method} {path} -> HTTP {code}: {text[:500]}")
    return json.loads(text) if text.strip() else {}


def _write_tmp(body):
    import tempfile
    fd, path = tempfile.mkstemp(suffix=".json")
    with os.fdopen(fd, "w") as fh:
        json.dump(body, fh)
    return path


def deploy(activate):
    existing = {}
    cursor = None
    while True:
        page = call("GET", "workflows?limit=250" + (f"&cursor={cursor}" if cursor else ""))
        for w in page.get("data", []):
            existing.setdefault(w["name"], w["id"])
        cursor = page.get("nextCursor")
        if not cursor:
            break
    for f in FLOWS:
        body = f.json()
        wid = existing.get(f.name)
        if wid:
            res = call("PUT", f"workflows/{wid}", body)
        else:
            res = call("POST", "workflows", body)
            wid = res.get("id")
        if not wid:
            raise SystemExit(f"{f.name}: {json.dumps(res)[:400]}")
        if activate:
            call("POST", f"workflows/{wid}/activate")
            w = call("GET", f"workflows/{wid}")
            live = w.get("active") and (w.get("activeVersionId") in (None, w.get("versionId")))
            state = "active, published" if live else f"NOT published (active={w.get('active')})"
        else:
            w = call("GET", f"workflows/{wid}")
            state = ("active, but this version is NOT published yet: re-run with --activate"
                     if w.get("active") else "inactive")
        print(f"{f.name}: {wid} ({state})")


if __name__ == "__main__":
    os.makedirs(OUT_DIR, exist_ok=True)
    for f in FLOWS:
        path = os.path.join(OUT_DIR, f.key + ".json")
        with open(path, "w") as fh:
            json.dump(f.json(), fh, indent=2)
            fh.write("\n")
        print("wrote", os.path.relpath(path, ROOT), f"({len(f.nodes)} nodes)")
    if "--deploy" in sys.argv or "--activate" in sys.argv:
        deploy("--activate" in sys.argv)
