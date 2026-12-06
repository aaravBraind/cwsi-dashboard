// "Raise a request" (supabase/migrations/20261206000000_support_requests.sql):
// the logic shared by the two n8n workflows built by
// scripts/build_support_request_workflows.py. The builder pastes this file at
// the top of their Code nodes, which then call SR.<function>.
//
//   CWSI Dashboard requests - raise    the form → support_requests row → Slack
//   CWSI Dashboard requests - manage   Requests page: status / delete
//
// Plain JavaScript with no imports, so scripts/test-raise-request.mjs can load
// it too. Slack posts go out as "CWSI Dashboard requests" through n8n's Slack
// credential ("Slack account 2", the n8n.cloud bot) to #int-cwsi-mktg-dashboard.
//
// No buttons in Slack (decided 6 Dec 2026): tickets are closed on the
// dashboard's Requests page and the Slack message is redrawn to match.
const SR = (() => {
  const APP_URL = "https://cwsisecurity.braind.io";
  const CHANNEL = "C0AU0PB8HCM"; // #int-cwsi-mktg-dashboard
  const BOT_NAME = "CWSI Dashboard requests";
  const BOT_ICON = ":inbox_tray:";
  const BUCKET = "request-screenshots";
  const APP_NAME = "CWSI Dashboard";

  const TYPE_LABEL = { bug: "Something's wrong", change: "Change something", idea: "New idea" };
  const TYPE_EMOJI = { bug: ":red_circle:", change: ":pencil2:", idea: ":bulb:" };
  const URGENCY_LABEL = { today: "Today", week: "This week", whenever: "When possible" };
  const STATUSES = ["open", "fixed", "wont_do"];

  const MAX = { problem: 2000, wanted: 2000, example: 500, imageBytes: 5 * 1024 * 1024, images: 5 };
  const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];

  const SEND_FAILED = "Couldn't send your request. Please try again; if it keeps failing, email the Braind team.";

  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const isUuid = (v) => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

  /** "margot.vanlaet@x" → "Margot Vanlaet"; the same rule as the dashboard's userDisplayName. */
  function nameFromEmail(email) {
    return String(email)
      .split("@")[0]
      .split(/[._-]/)
      .filter(Boolean)
      .map((p) => p[0].toUpperCase() + p.slice(1))
      .join(" ");
  }

  /** Who is raising it, from a GoTrue user: full name, else name, else from the email. */
  function reporterName(user) {
    const meta = (user && user.user_metadata) || {};
    if (typeof meta.full_name === "string" && meta.full_name.trim()) return meta.full_name.trim();
    if (typeof meta.name === "string" && meta.name.trim()) return meta.name.trim();
    return user && user.email ? nameFromEmail(user.email) : null;
  }

  /**
   * Checks the form again on the server (the browser checks first, for clear
   * messages). `files` is [{ key, mimeType, size, fileName }].
   * Returns { error } or { form }.
   */
  function checkForm(payloadText, files) {
    let p;
    try {
      p = JSON.parse(String(payloadText || "{}"));
    } catch {
      return { error: "Bad request." };
    }
    if (!p || typeof p !== "object") return { error: "Bad request." };
    const problem = str(p.problem, MAX.problem + 1);
    const wanted = str(p.wanted, MAX.wanted + 1);
    const example = str(p.example, MAX.example + 1);
    const error = !isUuid(p.request_id) ? "Bad request."
      : !has(TYPE_LABEL, String(p.type)) ? "Choose what kind of request it is."
      : !problem ? "Describe the problem."
      : problem.length > MAX.problem ? `"What's the problem?" is too long (max ${MAX.problem} characters).`
      : !wanted ? "Say what should happen instead."
      : wanted.length > MAX.wanted ? `"What should happen instead?" is too long (max ${MAX.wanted} characters).`
      : example.length > MAX.example ? `"Example" is too long (max ${MAX.example} characters).`
      : !has(URGENCY_LABEL, String(p.urgency)) ? "Choose how urgent it is."
      : files.length > MAX.images ? `Attach at most ${MAX.images} screenshots.`
      : files.some((f) => !IMAGE_TYPES.includes(f.mimeType)) ? "Screenshots must be PNG, JPG or WebP images."
      : files.some((f) => !(f.size > 0) || f.size > MAX.imageBytes) ? "Each screenshot must be 5 MB or smaller."
      : null;
    if (error) return { error };

    // Where it was raised: an app path only (starts with one "/"), never a full URL.
    const page = p.page && typeof p.page === "object" ? p.page : {};
    const rawPath = str(page.path, 500);
    const pagePath = rawPath.startsWith("/") && !rawPath.startsWith("//") && !rawPath.includes("\\") ? rawPath : null;
    const pageTitle = pagePath ? str(page.title, 200) || null : null;

    const requestId = p.request_id.toLowerCase();
    return {
      form: {
        request_id: requestId,
        type: p.type,
        problem,
        wanted,
        example: example || null,
        urgency: p.urgency,
        page_path: pagePath,
        page_title: pageTitle,
        // Private storage paths, in the order attached.
        screenshots: files.map((f, i) => ({
          key: f.key,
          mimeType: f.mimeType,
          size: f.size,
          name: f.fileName || `screenshot-${i + 1}`,
          path: `${requestId}/${i + 1}.${f.mimeType === "image/jpeg" ? "jpg" : f.mimeType.split("/")[1]}`,
        })),
      },
    };
  }

  /** Slack mrkdwn treats &, < and > as control characters. */
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const oneLine = (s) => String(s).replace(/\s+/g, " ").trim();
  /** Each line as a Slack quote. */
  const quote = (s) => esc(s).split("\n").map((l) => `>${l}`).join("\n");
  /** A section's text is capped at 3000 characters by Slack. */
  const cap = (s) => (s.length > 2990 ? `${s.slice(0, 2990)}…` : s);
  /** A link target can't hold "|" or ">" in Slack mrkdwn. */
  const linkTarget = (path) => `${APP_URL}${path}`.replace(/\|/g, "%7C").replace(/>/g, "%3E");
  const dublin = (iso) =>
    new Date(iso).toLocaleString("en-IE", { timeZone: "Europe/Dublin", dateStyle: "medium", timeStyle: "short" });

  function statusLine(r) {
    const by = r.status_changed_by ? ` by ${esc(oneLine(r.status_changed_by))}` : "";
    const when = r.status_changed_at ? ` · ${dublin(r.status_changed_at)}` : "";
    const via = r.status_source ? ` (in ${r.status_source === "slack" ? "Slack" : "the dashboard"})` : "";
    if (r.status === "fixed") return `:white_check_mark: *Fixed*${by}${when}${via}`;
    if (r.status === "wont_do") return `:no_entry_sign: *Not planned*${by}${when}${via}`;
    return r.status_changed_at ? `:large_yellow_circle: *Open* · reopened${by}${when}${via}` : ":large_yellow_circle: *Open*";
  }

  /** A ticket's Slack message from its support_requests row: `text` for notifications, `blocks` for the channel. */
  function requestMessage(r) {
    const reporter = esc(oneLine(r.reporter_name || r.reporter_email || "Unknown user"));
    const where = r.page_path
      ? `<${linkTarget(r.page_path)}|${esc(oneLine(r.page_title || r.page_path))}>`
      : "Not given";
    const head = [
      `${TYPE_EMOJI[r.type]} *${TYPE_LABEL[r.type]}* · Urgency: *${URGENCY_LABEL[r.urgency]}* · ${APP_NAME} request #${r.id}`,
      `Raised by ${reporter} · ${dublin(r.created_at)}`,
      `*Where:* ${where}`,
      ...(r.signed_off ? [`*Signed off:* ${r.signed_off === "yes" ? "Yes" : "*Not yet*"}`] : []),
    ].join("\n");

    const shots = (r.screenshots || []).length;
    const section = (text) => ({ type: "section", text: { type: "mrkdwn", text: cap(text) } });
    const blocks = [
      section(head),
      section(`*What's the problem?*\n${quote(r.problem)}`),
      section(`*What should happen instead?*\n${quote(r.wanted)}`),
      ...(r.example ? [section(`*Example:* ${esc(oneLine(r.example))}`)] : []),
      {
        type: "context",
        elements: [
          { type: "mrkdwn", text: statusLine(r) },
          ...(shots ? [{ type: "mrkdwn", text: `_${shots} screenshot${shots > 1 ? "s" : ""} in the thread_` }] : []),
        ],
      },
    ];
    const statusWord = r.status === "fixed" ? " · Fixed" : r.status === "wont_do" ? " · Not planned" : "";
    return { text: `${APP_NAME} · ${TYPE_LABEL[r.type]} · Request #${r.id}${statusWord}`, blocks };
  }

  /** What a deleted ticket's message becomes: the thread stays, the ticket goes. */
  function deletedMessage(id, by, now = new Date()) {
    const text = `:wastebasket: ${APP_NAME} request #${id} was deleted in the dashboard by ${esc(oneLine(by))} · ${dublin(now.toISOString())}`;
    return { text, blocks: [{ type: "context", elements: [{ type: "mrkdwn", text }] }] };
  }

  /** The body for chat.postMessage. */
  const postBody = (r) => ({
    channel: CHANNEL,
    username: BOT_NAME,
    icon_emoji: BOT_ICON,
    unfurl_links: false,
    unfurl_media: false,
    ...requestMessage(r),
  });

  /** The body for chat.update. */
  const updateBody = (ts, msg) => ({ channel: CHANNEL, ts, ...msg });

  return {
    APP_URL, CHANNEL, BOT_NAME, BUCKET, TYPE_LABEL, URGENCY_LABEL, STATUSES, MAX, IMAGE_TYPES, SEND_FAILED,
    isUuid, nameFromEmail, reporterName, checkForm, esc, requestMessage, deletedMessage, postBody, updateBody,
  };
})();
