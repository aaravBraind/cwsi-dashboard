#!/usr/bin/env python3
"""Switch the Board Pack (T-7) n8n workflows from Anthropic (Claude) to OpenAI (gpt-6-sol).

Runs against cwsisecurity.app.n8n.cloud through its public API; the key is `n8n_api_key` in
.env and is never printed. For each workflow it:
  - renames "Build Anthropic Request" -> "Build OpenAI Request" and rewrites its return block
    into an OpenAI Chat Completions body (strict json_schema, max_completion_tokens,
    reasoning_effort); the prompt text and output schema are kept exactly as they were;
  - points the HTTP node at https://api.openai.com/v1/chat/completions with the
    `cwsi-prod-openai` (openAiApi) credential;
  - makes "Parse Response" read choices[0].message.content (and flag refusals/truncation);
  - updates the sticky note and the workflow name.
The response the dashboard receives ({ narrative, recommendations, model }) is unchanged.

Usage:  python3 scripts/switch_board_pack_to_openai.py [--dry-run] [--out-local]
  --out-local  also writes the live result to workflows/board_pack_generate.json
"""
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = "https://cwsisecurity.app.n8n.cloud"
MODEL = "gpt-6-sol"
CREDENTIAL = {"id": "Rbc2apIlCWVtjcSt", "name": "cwsi-prod-openai"}
WORKFLOWS = {
    "M9t8TmvEucW00s9I": {"max_tokens": 16000, "publish": True},   # live
    "peryTlutZNm8ZwvO": {"max_tokens": 8000, "publish": False},   # older inactive copy
}
NEW_NAME = "CWSI - Board Pack Generate (T-7, OpenAI)"
API_SETTINGS = {
    "saveExecutionProgress", "saveManualExecutions", "saveDataErrorExecution",
    "saveDataSuccessExecution", "executionTimeout", "errorWorkflow", "timezone",
    "executionOrder", "callerPolicy", "callerIds", "timeSavedPerExecution", "availableInMCP",
    "binaryMode",
}
RENAMES = {"Build Anthropic Request": "Build OpenAI Request", "Anthropic: Messages": "OpenAI: Chat Completions"}

PARSE_CODE = r"""// Parse the OpenAI Chat Completions response. Structured output (strict json_schema)
// puts the JSON in choices[0].message.content; a refusal or a token-limit cut-off is
// surfaced as _parseError so the app shows a clear failure instead of an empty pack.
const res = $input.first().json;
const choice = (res.choices || [])[0] || {};
const msg = choice.message || {};
let parsed = {};
if (msg.refusal) {
  parsed = { _parseError: 'model refused: ' + msg.refusal };
} else if (choice.finish_reason === 'length') {
  parsed = { _parseError: 'response cut off at max_completion_tokens', raw: msg.content || '' };
} else {
  try { parsed = JSON.parse(msg.content || ''); } catch (e) { parsed = { _parseError: String(e), raw: msg.content || '' }; }
}
const out = {
  narrative: parsed.narrative || {},
  recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations : [],
  model: res.model || '__MODEL__'
};
if (parsed._parseError) out._parseError = parsed._parseError;
return [{ json: out }];""".replace("__MODEL__", MODEL)

STICKY = f"""## Board Pack generator (T-7) — n8n -> OpenAI (trace-to-data)

WHAT: the dashboard POSTs the app-computed figure set to this webhook; we build a
trace-to-data prompt, call OpenAI ({MODEL}, Chat Completions, reasoning_effort medium,
strict JSON-schema output), and return {{ narrative, recommendations, model }}. The APP
validates every returned number against the figure set and blocks publish on any
untraceable figure.

SETUP (one-time):
1. The "OpenAI: Chat Completions" HTTP node uses the "cwsi-prod-openai" OpenAI credential
   (key stays here, never in the browser; restricted to api.openai.com).
2. Activate the workflow. Copy the PRODUCTION webhook URL from the Webhook node.
3. In the dashboard .env set:  VITE_BOARDPACK_WEBHOOK_URL=<that production URL>
   (restart vite). The webhook allows CORS from any origin so the SPA can call it.

NOTES:
- Only does board-pack generation (not a generic LLM proxy): the prompt is built
  from the figureSet shape, and model + max_completion_tokens are pinned here.
- gpt-6-sol rejects max_tokens; use max_completion_tokens.
- If you'd rather not expose it openly, add a header-auth check on the Webhook node
  and send the same header from boardPackClient.js.
- The app re-validates every number, so a mis-paste or model slip is caught, not shipped.
- Previous version (Claude via the Anthropic API) is in git history and the n8n
  version history."""


def api_key():
    with open(os.path.join(ROOT, ".env")) as f:
        for line in f:
            if line.startswith("n8n_api_key="):
                return line.split("=", 1)[1].strip()
    sys.exit("n8n_api_key missing from .env")


def call(method, path, body=None):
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


def build_code(old, max_tokens):
    """Keep the prompt + schema; replace the Anthropic return block with an OpenAI body."""
    head, sep, _ = old.partition("return [{ json: { anthropicBody: {")
    if not sep:
        raise RuntimeError("Build node: Anthropic return block not found (already switched?)")
    head = head.replace("build the Anthropic Messages request", "build the OpenAI Chat Completions request")
    head = head.replace("Board Pack: build the Anthropic Messages request", "Board Pack: build the OpenAI Chat Completions request")
    return head + f"""return [{{ json: {{ openaiBody: {{
  model: '{MODEL}',
  max_completion_tokens: {max_tokens},
  reasoning_effort: 'medium',
  messages: [
    {{ role: 'system', content: system }},
    {{ role: 'user', content: user }}
  ],
  response_format: {{ type: 'json_schema', json_schema: {{ name: 'board_pack', strict: true, schema: schema }} }}
}} }} }}];"""


def transform(w, max_tokens):
    for n in w["nodes"]:
        n["name"] = RENAMES.get(n["name"], n["name"])
        t, p = n["type"], n["parameters"]
        if t == "n8n-nodes-base.stickyNote":
            p["content"] = STICKY
        elif n["name"] == "Build OpenAI Request":
            p["jsCode"] = build_code(p["jsCode"], max_tokens)
        elif n["name"] == "OpenAI: Chat Completions":
            p["url"] = "https://api.openai.com/v1/chat/completions"
            p["nodeCredentialType"] = "openAiApi"
            p["headerParameters"] = {"parameters": [{"name": "content-type", "value": "application/json"}]}
            p["jsonBody"] = "={{ JSON.stringify($json.openaiBody) }}"
            p.setdefault("options", {})["timeout"] = 300000
            n["credentials"] = {"openAiApi": CREDENTIAL}
        elif n["name"] == "Parse Response":
            p["jsCode"] = PARSE_CODE
    conns = {}
    for src, v in w["connections"].items():
        for outs in v.values():
            for branch in outs:
                for c in branch:
                    c["node"] = RENAMES.get(c["node"], c["node"])
        conns[RENAMES.get(src, src)] = v
    w["connections"] = conns
    w["name"] = NEW_NAME
    blob = json.dumps({"nodes": w["nodes"], "connections": w["connections"]})
    leftover = re.findall(r"anthropicBody|api\.anthropic\.com|anthropicApi|claude-opus", blob)
    if leftover:
        raise RuntimeError(f"leftover Anthropic references: {set(leftover)}")
    return w


def main():
    dry = "--dry-run" in sys.argv
    for wid, cfg in WORKFLOWS.items():
        cur = call("GET", f"workflows/{wid}")
        new = transform(json.loads(json.dumps(cur)), cfg["max_tokens"])
        body = {"name": new["name"], "nodes": new["nodes"], "connections": new["connections"],
                "settings": {k: v for k, v in (cur.get("settings") or {}).items() if k in API_SETTINGS},
                "staticData": cur.get("staticData")}
        if dry:
            print(f"[dry-run] {wid}: would PUT {len(body['nodes'])} nodes as '{body['name']}'")
            continue
        call("PUT", f"workflows/{wid}", body)
        if cfg["publish"]:
            call("POST", f"workflows/{wid}/activate")
        after = call("GET", f"workflows/{wid}")
        print(f"{wid}: '{after['name']}' active={after['active']} "
              f"published={after.get('versionId') == after.get('activeVersionId') if after['active'] else 'n/a'}")
        if cfg["publish"] and "--out-local" in sys.argv:
            local = {"name": after["name"], "nodes": after["nodes"], "connections": after["connections"],
                     "settings": after.get("settings") or {}, "pinData": {}}
            with open(os.path.join(ROOT, "workflows", "board_pack_generate.json"), "w") as f:
                json.dump(local, f, indent=2, ensure_ascii=False)
                f.write("\n")
            print("  wrote workflows/board_pack_generate.json")


if __name__ == "__main__":
    main()
