# CWSI Dashboard — n8n Ingestion Workflows → Data Mapping

**Purpose:** one row of truth per ingestion workflow — what it pulls, how it transforms, which Supabase table it writes, the grain, the schedule, and its known caveats. Files live in `dashboard/workflows/`.

**Last verified:** 2026-06-16 against the live `supabase-cwsi` store and the workflow JSON on disk.

> ⚠️ **n8n runs its own stored copy of each workflow, not these files.** Editing a file here changes nothing until it is **re-imported into n8n**. Always confirm the node code in n8n matches the file before relying on a run. (This bit us on the Salesforce channel fix — see `DEPENDENCIES.md`.)

---

## Summary table

| Workflow file | Source | Auth | Trigger | Writes to | Grain | Status |
|---|---|---|---|---|---|---|
| `salesforce_ingestion.json` | Salesforce (Campaigns, Opportunities, Leads, CampaignMembers, Renewals, **Events/Meetings**, **open Opps**) | SF REST (OAuth) | Hourly | `dim_campaign`, `fact_channel_daily`, `fact_email_engagement`, `fact_renewal_daily`, **`fact_meeting_daily`**, **`fact_opportunity_stage`** | campaign × region × date (+ snapshots + meetings + open-pipeline-by-stage) | ✅ **all branches live (run & verified 20 Jun)** — funnel, renewals, meetings (239 deduped, TYPEOF region OK), opp-stage (~963 open opps/£52.7M), email Path-A (254 sent) |
| `GA4_ingest.json` | GA4 Data API (`runReport`) | Google OAuth2 (aarav@braind.io) | Daily 05:00 | `fact_web_daily` | date × region × hostname × **channel_group** | ✅ live (re-grained 22 Jun) |
| `search_console_ingest.json` | Search Console API | Google OAuth2 (webmasters.readonly) | Daily 05:15 | `fact_seo_daily`, `fact_seo_page_daily` | date × region / date × page | ✅ live |
| `search_console_query_ingest.json` | Search Console API (`query` dim) | Google OAuth2 (webmasters.readonly) | Daily 05:20 | `fact_seo_query_daily` | date × query | ✅ live 19 Jun — **10-day-window loop, clamped to 2026-01-01**; backfilled (~1M rows); SEO "Top Keywords" panel wired |
| `linkedin_manual_ingestion.json` | LinkedIn creative/ad export CSV (Fluoro) | Google Drive drop-folder | Drive watch | `dim_campaign`, `fact_channel_daily` | campaign (lifetime snapshot), GBP | ✅ live (manual); 🟡 **2 more region sheets incoming (19 Jun)** to complete coverage — drop to ingest |
| `budget_tracker_live_sync_workflow.json` | "Spend Tracker" Excel (Margot) | Microsoft Excel (Graph) | Daily 07:00 | `fact_marketing_spend` | budget line (EUR) | ✅ live |
| `outreach_ingestion.json` | Outreach.io `/sequences` | Outreach API (OAuth2) | Daily 06:00 | `fact_outreach_sequence_daily` | sequence (snapshot) | ✅ live |
| `outreach_list_sequences.json` | Outreach.io `/sequences` | Outreach API | Manual | file export only | sequence | 🔧 helper/export |
| `outreach_list_sequence_steps.json` | Outreach.io `/sequenceSteps` | Outreach API | Manual | file export only | step | 🔧 helper/export |
| `outreach_sequence_steps_ingestion.json` | Outreach.io `/sequenceSteps` | Outreach API | Daily | `fact_outreach_step_daily` | step | ✅ live (added 2026-06-15) |
| `gotowebinar_ingest.json` | GoToWebinar API v2 (webinars + registrants + attendees) **+ SF webinar campaigns** | GoTo OAuth2 + SF OAuth | Daily 05:30 | `fact_event_daily` | webinar × date (reg + attended + **campaign_key**) | 🟢 **LIVE & verified (20 Jun)** — 4/4 webinars with campaign_key + reg/att (131/45, 65/22, 137/55, 138/53; ~34–40% attend), dry-runs excluded. SF match + counters all working. See §8 |
| `sf_webinar_campaigns_probe.json` | Salesforce (Campaign, Type='Webinar', 2026) | SF REST (OAuth) | Manual | file/output only | campaign | 🔧 probe (19 Jun) — SF side of the GTW match |
| `gotowebinar_list_probe.json` | GoToWebinar API v2 (webinar list, 2026) | GoTo OAuth2 | Manual | file/output only | webinar | 🔧 probe (19 Jun) — GTW side of the match; run ✅, data captured in §8 |
| `google_ads_ingest.json` | Google Ads export CSV | Google Drive drop-folder | Drive watch | `dim_campaign`, `fact_channel_daily` | campaign × date | ⚪ built, **never run** — no Google Ads campaigns exist |

All workflows also write a row to `data_quality_log` (source, run_date, rows_in, rows_written, issues, issue_pct).

---

## 1. `salesforce_ingestion.json` — funnel + pipeline (system of record)

- **Pulls (SOQL):**
 - `SF: Get Campaigns` — `Id, Name, Type, Status, NumberSent, TotalEmailsDelivered, UniqueEmailOpens, UniqueEmailTrackedLinkClicks` *(Pardot rollup fields added 19 Jun for B2)*
 - `SF: Get Opportunities` — `Id, StageName, IsClosed, IsWon, Amount, Vendor_Cost_Price__c, CloseDate, CreatedDate, CampaignId, Account.BillingCountry, Account.Region__c WHERE CampaignId != null`
 - `SF: Get Leads` — `Id, Status, CreatedDate, Country, Lead_Region__c, IsConverted, ConvertedContactId`
 - `SF: Get CampaignMembers` — `Id, CampaignId, LeadId, ContactId, Status, CreatedDate`
 - `SF: Get Renewals` *(added 19 Jun, B3)* — `Id, Type, IsWon, IsClosed, StageName, Amount, CloseDate, CreatedDate, Account.Region__c, Account.BillingCountry WHERE Type IN ('Renewal','Upsell','Cross-Sell')` (NOT campaign-filtered — retention is account-based)
- **Transforms (`Build Fact Rows`):**
 - **Channel** ← `CHANNEL_BY_TYPE[Campaign.Type]`; unmapped/non-channel types → **`Other / Unmapped`** (never Organic SEO). Paid Search has no SF type. *(Map fixed 15 Jun.)*
 - **Region** ← `Lead.Lead_Region__c` (leads, fallback `Country`) / `Account.Region__c` (opps, fallback `BillingCountry`) → UKI / BeLux / NL / UNASSIGNED. *(Region fix 15 Jun — UNASSIGNED dropped ~70%→~4%.)*
 - **Leads + MQL** ← CampaignMember joined to Lead **by `LeadId` OR `ConvertedContactId`** (converted leads were being dropped). MQL = **"reached MQL or beyond"** — any status NOT in the pre-MQL/disqualified set (no MQL-date field exists, so progression doesn't shrink the count). *(Definition fix 15 Jun.)*
 - **SQL / Opportunities / pipeline / closed-won / margin** ← Opportunities. Every qualified opp (`StageName != 'Unqualified opp'`) = 1 SQL; **`opp_count`** = qualified opps that are open OR won (subset of SQL); **`closed_won_count`** = `IsWon` deals; `IsWon` → closed-won £ + **`margin_value`** = Amount − `Vendor_Cost_Price__c`; open qualified → pipeline £. *(opp_count / closed_won_count / margin added 2026-06-16.)*
 - spend / impressions = 0 (SF carries none; filled by LinkedIn + budget feeds).
- **Writes:** `dim_campaign` (SCD `is_current`), `fact_channel_daily` — **guarded full-replace (23 Jun):** `Build Fact Rows → Guard: rows present → Delete SF channel rows (`DELETE … WHERE source='salesforce'`) → Reload Fact Rows → Insert` (`uq_fact_grain = campaign_key, region_id, activity_date, source`) incl. `opp_count`, `closed_won_count`, `margin_value`. The guard aborts before the delete if 0 rows were built, so the table is never wiped empty. **Why full-replace:** upsert-only left **stale orphan grains** — an open opp dated by `CreatedDate` moves to a `CloseDate` grain when it closes, stranding its old open-pipeline row forever (inflated Q2-26 Influenced Pipeline by ~£16.5k: £318,405 → £301,867 after the fix, verified live). SF queries pull full history (no date filter) so the rebuild is complete.
- **Two independent terminal branches (added 19 Jun — `fact_channel_daily` chain untouched, so no stale-grain cleanup):**
 - **Email engagement (B2, Path A — sends only, 20 Jun):** `SF: Get Campaigns` (now also pulls `NumberSent`) → `Map Email Engagement` (Type='Email'; region parsed from campaign name; **`emails_sent` only, delivered/opens/clicks = NULL**) → `Upsert fact_email_engagement` (one snapshot row per Email campaign, on `campaign_key`). Read via `v_email_engagement`. **Opens/clicks/CTR/delivered/unsub are NOT in this SF org** (no Account Engagement `pi__` objects, no `ListEmail` — checked 20 Jun) → stored NULL → shown as **n/a** on the Email channel snapshot. **⚠️ Superseded direction (6 Aug):** the **Account Engagement API** *is* reachable (`pardot_email_probe` → `pardot_api: REACHABLE`), so this branch is scheduled to be **replaced** by an AE-sourced engagement feed carrying the real opens/clicks/unsubs — see `PARDOT_SETUP.md` and OPEN_ITEMS B1a → C1. Path A stays live until then. Was a no-op before (engagement fields broke the SOQL); `NumberSent` is the one queryable field.
 - **Renewal / retention (B3):** `SF: Get CampaignMembers` → `SF: Get Renewals` → `Build Renewal Rows` (aggregate by region × date × opp_type; won vs open) → `Upsert fact_renewal_daily` (on `uq_renewal_grain = region_id, activity_date, opp_type`). Read via `v_retention`. Region ← `Account.Region__c`.
 - **Meetings (B7, added 20 Jun):** `SF: Get CampaignMembers` → `SF: Get Meetings` (`Event WHERE Type='Meeting' AND ActivityDate >= 2026-01-01`, with **`TYPEOF What`** Account→`Region__c`/Opportunity→`Account.Region__c`) → `Build Meeting Rows` (resolve region off What, fallback Who→Lead, else UNASSIGNED; **dedupe** one row per `Subject+day+Who+What` so per-attendee duplicates collapse; aggregate region × date) → `Upsert fact_meeting_daily` (on `uq_meeting_grain = region_id, activity_date`). Read via `v_meetings`. This is the **total sales-meetings** count (target-free) — **NOT** Paul's 100 KPI, which is Outreach-generated (Outreach.io `/meetings`; see `SALESFORCE_TODO.md` §3/§4). ⚠️ `TYPEOF` is standard SOQL but untested in this n8n SF node — verify on first run; fallback is plain SOQL + second-pass Account lookup.
 - **Pipeline stage distribution (Option 1, added 20 Jun):** `SF: Get CampaignMembers` → `SF: Get Open Opps` (`SELECT Id, StageName, Probability, Amount, Account.Region__c, Account.BillingCountry FROM Opportunity WHERE IsClosed = false`) → `Build Opp Stage Rows` (count + Σamount by `StageName × region`, region via `Account.Region__c`, `snapshot_date = today`) → `Upsert fact_opportunity_stage` (on `uq_opp_stage_grain = region_id, snapshot_date, stage_name`). Read via `v_opportunity_stage_current` (latest snapshot only). **Open-pipeline snapshot** — closed deals excluded (already in the funnel's closed-won). Drives the Pipeline-page "Pipeline Stage Distribution" panel.
- **Caveats:**
 - MQL definition resolved to "reached MQL or beyond" (status buckets pending Margot's 1-line nod). Funnel no longer inverts (all-time MQL 3,945 > SQL 691).
 - **Resolved 23 Jun (full-replace):** `fact_channel_daily` is now delete-then-insert per run, so stale grains from a region re-map **or** an open→closed date-shift no longer persist (was: upsert-only left them behind). The other SF tables stay upsert-only on purpose — `fact_meeting_daily`/`fact_renewal_daily` grains are date-stable / low-impact (orphans only touch open renewal pipeline, not the retained-contracts won figures), and `fact_opportunity_stage` **intentionally** keeps its per-day snapshot history (`v_opportunity_stage_current` reads the latest) — **never** full-replace it.
 - Email engagement is scoped to `Campaign.Type='Email'` (may be small — many sends sit on Webinar/Event campaigns); region is best-effort name-parsed (expect some UNASSIGNED). Retention "retained" = won `Type='Renewal'`; Upsell/Cross-Sell stored as expansion. `v_retention` is **account-based, not campaign-attributed** → it's the whole renewal book (~186 won YTD / ~73 Q2). Pending Paul (confirm): boundary (Renewal vs +Upsell/Cross-Sell) **+ scope** (all renewals vs marketing-influenced).

## 2. `GA4_ingest.json` — website traffic

- **Pulls:** GA4 `runReport`, dims = date × country × hostname × **sessionDefaultChannelGroup**, metrics = sessions, engagedSessions, **keyEvents (= GA4 conversions)**. `lookback_days = 7` (daily); set 200 for a one-time backfill then reset to 7.
- **Region** ← GA4 `countryId` (alpha-2) → UKI/BeLux/NL else UNASSIGNED. **Channel** ← `sessionDefaultChannelGroup` (`(not set)`/blank → `Unassigned`); `Organic Social` powers the social-referred-sessions KPI.
- **Writes:** `fact_web_daily` (date × region × hostname × channel_group; constraint `uq_fact_web_grain`). Read via `v_web_daily` (dev/preview/proxy hosts excluded).
- **⚠️ Grain change (22 Jun):** when re-running after the `add_channel_group_to_fact_web_daily` migration, FIRST `DELETE FROM fact_web_daily WHERE source='ga4'` (or delete the stale pre-migration coarse `Unassigned` batch) — otherwise old whole-day `Unassigned` rows double-count against the new per-channel rows. Done once on 22 Jun.
- **Caveats:** `key_events` now > 0 (GA4 conversions live; Visitor→MQL + Conversions-from-organic live). Main-domain `cwsisecurity.com` country split is partial → some `UNASSIGNED` region.

## 3. `search_console_ingest.json` — organic search

- **Pulls:** GSC `searchanalytics/query` paginated (25k rows/page). Property = **Domain `sc-domain:cwsisecurity.com`** (DNS-verified; covers the root AND every subdomain, so insights.cwsisecurity.com is included in these figures — confirmed 24 Aug: 95 insights page rows back to 14 May). Two queries: by-country (→ daily) and by-page (→ pages). Was URL-prefix `https://cwsisecurity.com/`, which excluded subdomains — the documented root cause of the "why is insights missing / figures too high" feedback.
- **Region** ← GSC country → UKI/BeLux/NL/UNASSIGNED.
- **Writes:** `fact_seo_daily` (date × region: clicks, impressions, ctr, avg_position) and `fact_seo_page_daily` (date × page). Read via `v_seo_daily` / `v_seo_pages`.
- **Caveats:** GSC retains ~16 months; 2024 not retrievable. Data lags ~2 days. **No query/keyword table** — only page + daily aggregates (vision's "keyword performance" is not yet sourced). **Backfill run 2026-06-15 → data from 2025-04-15** (`fact_seo_daily` 1,700 rows · `fact_seo_page_daily` 110,941 rows).

## 3b. `search_console_query_ingest.json` — organic search keywords (LIVE 19 Jun)

- **Pulls:** GSC `searchanalytics/query`, dimensions `[date, query]`, paginated (25k rows/page). Same Domain property.
- **Loop design (19 Jun):** a **`Build Date Windows`** node splits the range into **10-day windows**, and **`Loop Over Windows`** (batchSize 1) fetches + writes one window at a time (memory-safe). Window start is **clamped to `year_floor` = 2026-01-01**, so the feed **never fetches pre-2026** regardless of `lookback_days`. Backfill: `lookback_days=175` (~17 windows, Jan 1→today); daily: reset to `7`.
- **Writes:** `fact_seo_query_daily` (date × query: clicks, impressions, ctr, avg_position). Read via `get_seo_top_queries()` RPC (server-side top-N). **Idempotent** — upsert on `uq_fact_seo_query_grain = (activity_date, query, source)`, so re-running never duplicates.
- **Wired:** the **"Top Keywords" panel** on the SEO page (top-15 by clicks, 2026-scoped).
- **State:** backfilled — table holds **~1M rows (2025-04-15 → 2026-06-16)**. The 2025 rows predate the clamp (loaded by an earlier un-clamped run) and are **harmless** (the RPC is 2026-scoped, so they're never shown); left in place per Aarav (not deleted).
- **Caveats:** GSC **anonymises low-volume queries** (summed query clicks < `fact_seo_daily` total — expected). NO region dimension. **Category grouping** ("per Category") still needs a query→pillar map.

## 4. `linkedin_manual_ingestion.json` — LinkedIn delivery (GBP)

- **Trigger:** Google Drive drop-folder watch; `If Is LinkedIn export?` gate → download → parse/validate CSV.
- **Writes:** `dim_campaign` (channel 2) + `fact_channel_daily` rows tagged `source='linkedin'`. **Cumulative lifetime snapshot on a single `activity_date`** (GBP spend/impr/clicks/leads).
- **Caveats:** No LinkedIn API → manual Fluoro export is the dependency. Render as **current totals, never a daily trend**. Quarter filter intentionally ignored on the snapshot.

## 5. `budget_tracker_live_sync_workflow.json` — marketing budget (EUR)

- **Source:** Microsoft Excel "Spend Tracker" (Margot's sheet).
- **Pattern:** `Delete existing budget rows WHERE source='budget_tracker'` → re-insert (full refresh, not upsert).
- **Writes:** `fact_marketing_spend` (budget-line grained, EUR). Read via `v_marketing_spend`.
- **Caveats:** Net of 5 negative correction rows (kept, never counted as events). Budget-line grained → **not channel-attributable**. EUR only; converted to GBP at a pinned ECB rate before any comparison. Holds **actuals**; the **planned budget** is client-gated.

## 6. Outreach.io workflows

- **`outreach_ingestion.json`** (daily 06:00) — `/sequences?page[size]=1000` → `fact_outreach_sequence_daily` (snapshot per run). Read via `v_outreach_sequence_current`. Engagement live; meetings/SQL/pipeline = 0 in feed → **pending** (SF attribution not wired).
- **`outreach_list_sequences.json`** / **`outreach_list_sequence_steps.json`** — manual helpers that flatten `/sequences` and `/sequenceSteps` to a file for analysis/export.
- ✅ **`outreach_sequence_steps_ingestion.json`** (added 2026-06-15, daily) — `/sequenceSteps` → `fact_outreach_step_daily` (1,150 rows, read via `v_outreach_step_current`). Per-step engagement; email steps have open/reply, call steps have dials/connect, linkedin/task have none.
- ⛔ **`outreach_report_sync.json`** (added 2026-07-30) — **SUPERSEDED 24 Aug 2026, deactivate it.**
  It did every entity in one run — sequences → users → then a batch loop over `/sequenceStates`
  (+ side-loaded prospects), `/mailings` and `/sequenceSteps`. n8n retains every node's output for
  every loop iteration, so a single workflow holding the whole account ran out of memory and never
  completed; the tables it feeds sat empty, which is the true cause of "the seller performance
  section isn't showing any metrics" and "Steve is missing". Repaired in stages (see PROGRESS 22–24
  Aug) and then **split one-entity-per-workflow**, which is the version to run.

- ✅ **The Outreach relational set (split 24 Aug 2026)** — one entity, one workflow. Each is
  independently re-runnable, fails in isolation, and holds only its own payload in memory. Staggered
  so they never hit the API together, and ordered so the two that need sequence ids run after the
  one that writes them:

  | Workflow | Trigger | Call | Writes | log source |
  |---|---|---|---|---|
  | `outreach_sync_sequences.json` | 04:40 | `/sequences?include=owner` | `outreach_sequence` (121 CWSI, test/sales dropped) | `outreach_sequences` |
  | `outreach_sync_users.json` | 04:45 | `/users` | `outreach_user` (116) | `outreach_users` |
  | `outreach_sync_mailboxes.json` | 04:50 | `/mailboxes?include=user` | `outreach_mailbox` (12) — **the seller fix** | `outreach_mailboxes` |
  | `outreach_sync_steps.json` | 04:55 | `/sequenceSteps` | `outreach_sequence_step` | `outreach_steps_rel` |
  | `outreach_sync_states.json` + `outreach_states_chunk.json` | 05:00 | `/sequenceStates` per chunk of 10 | `outreach_sequence_state`, `outreach_prospect` | `outreach_states` |

  **Sequence ids come from the database, not a re-fetch.** `outreach_sync_steps` and
  `outreach_sync_states` both `SELECT id FROM outreach_sequence` instead of calling `/sequences`
  again. That drops the largest payload out of the heavy workflow, makes each one independent, and
  turns the old silent-zero failure into a thrown error naming the workflow to run first.

  **The states workflow stays two-level.** Parent holds one chunk of 10 ids; the child
  `outreach_states_chunk` does the fetch + upsert and returns ONE summary item. Loop wiring is
  branch 0 = done → log, branch 1 = loop → `Chunk Context` → child. Never reference the
  `splitInBatches` node from inside its own loop body.

  **`outreach_mailbox` is why the seller table can be fixed.** Verified 24 Aug: sequence-name
  parsing yields first names only; `outreach_sequence.seller` is the sequence owner (Aryamaan on
  every row); `sequence_state.creator_user_id` is whoever loaded the prospect (Aryamaan on 10,419
  of 10,420); `prospect.owner_user_id` is NULL on 90%. Only `mailbox_id` is populated on 100% of
  rows. **Never join `mailbox_id` to `outreach_user.id`** — separate id spaces colliding on small
  integers: two mailboxes resolve to a "Jim Engelhard" user, and mailbox 120 (the largest sender,
  788 delivered) resolves to nobody.

  Only `data_quality_log` row for `outreach_states` proves completion — it is written on the loop's
  DONE branch, so a partial run is indistinguishable from a stale feed without it.

- ✅ **`outreach_report_export.json`** (added 2026-07-30, manual trigger) — **read-only sibling of the above; writes nothing.** Same Outreach calls, but instead of upserting it rolls everything up in a Code node and returns the **entire report as one JSON object** on the last node, for pasting into Claude to write the document. Aggregates in-workflow because the raw pull is ~2k mailings (too much to paste) and because doing the rollup once is what stops the definitions being re-derived by hand each time; the `definitions` block ships inside the payload for the same reason. Includes `by_month`, so a weekly/monthly cut needs no second pull, and a `data_quality` block (notably `meetings_source`, which flags when the Salesforce meeting join was unavailable so the report says "not available" rather than 0). Meetings come from a **read-only** `SELECT` on `fact_meeting`, matched on contact email — the node fails soft, so a missing Postgres credential still yields a payload. Use this for one-off reports; use `outreach_report_sync` when they become recurring.

  Three build details worth not re-discovering. **`filter[name]` is an EXACT match, not a substring search** — `filter[name]=CWSI` looks for a sequence literally named "CWSI" and returns an empty `data[]`, so all sequences are fetched and the CWSI/test filtering happens in the `Map Sequences` code node (same approach as `outreach_ingestion.json`). Outreach also deprecated filtering on relationship *attributes*, so `filter[sequence][name]` does not work on mailings and the sequence ids must be fetched first; and every mapper returns at least one row, because a Code node emitting zero items leaves the next Postgres node unexecuted and stalls the batch loop (a null `id` is a sentinel the upsert's `WHERE $1 IS NOT NULL` discards).

## 7. `google_ads_ingest.json` — paid search (built, not run)

- Drive-drop CSV → `dim_campaign` + `fact_channel_daily`. **Never executed — CWSI has no Google Ads campaigns.** This is the correct "no live campaigns" state, not a gap. Wire it only if/when Paid Search launches.

## 8. GoToWebinar → Salesforce webinar-campaign match (design, 19 Jun)

**Goal:** attach GoToWebinar **attendance** to the right SF webinar campaign so it inherits that campaign's region + funnel (SF has *registration*, not attendance). No shared key exists between the systems → match by content + date. Probed via `sf_webinar_campaigns_probe.json` + `gotowebinar_list_probe.json`.

**Key correction (overrides the earlier assumption):** SF `Campaign.StartDate` is **NOT** the webinar date — it's the campaign **window-open** date. The real event date is **embedded in the campaign name** as `dd.mm.yyyy` (e.g. `19.02.2026 Webinar AI and Data Security` → StartDate `2026-01-21`, EndDate `2026-02-24`, actual webinar `2026-02-19`). So a `StartDate == GTW date` join fails for every campaign.

**Matcher (in priority order):**
1. **Exclude GTW dry-runs/tests** — drop webinars whose `subject` contains `dry run` / `dry-run` / `run through` (≈half the GTW list: "Robin + Lucy run through", "Dry run: AI and Data Security", "Dry Run - Innovating with Agent 365", etc.).
2. **Match on title/topic** between SF `Campaign.Name` and GTW `subject` (allow minor wording diffs: "is an" vs "as an"). This is the strong signal.
3. **Validate with date** — use the `dd.mm.yyyy` parsed from the SF name (== GTW `start_date` when present); else require GTW `start_date` ∈ SF `[StartDate, EndDate]`. (Date-in-range alone is insufficient — campaign windows overlap, e.g. the 2026-06-18 webinar falls inside both the May-07 and Jun-18 campaign windows; title disambiguates.)

**Confirmed matches (2026, 4 of 4):**

| SF campaign (StartDate→EndDate) | name date | GTW webinar (real) | GTW date |
|---|---|---|---|
| 19.02.2026 Webinar AI and Data Security (01-21→02-24) | 19.02.2026 | AI and Data Security: Protecting What Matters | 2026-02-19 |
| Q1 Data is an Asset, Not a Liability (02-25→04-30) | — | CWSI Webinar: Data as an Asset, Not a Liability | 2026-03-26 |
| 07.05.2026 - Becoming Frontier: …Agent 365 without losing control (04-03→06-30) | 07.05.2026 | Becoming frontier: Innovating with Agent 365 without losing control | 2026-05-07 |
| 18.06.2026 - Innovating with Agent 365 in the Public Sector (05-18→12-31) | 18.06.2026 | Innovating with Agent 365 in the Public Sector | 2026-06-18 |

**Notes:** all webinars are `Europe/London` (no regional same-day split — the `UK/IE / BeLux / NL` variants seen elsewhere were *Pardot email sends*, not separate webinars). Output grain: map `campaign_key ↔ webinar_key`, then registrants/attended/attendance-rate keyed by `campaign_key` (extends `gotowebinar_ingest.json` / `fact_event_daily`, which already carries a `campaign_key`).

**Matcher BUILT & RUN-CONFIRMED — `gotowebinar_sf_match.json` (20 Jun):** the two probes are now joined into one read-only workflow: `Get Webinars` (GTW 2026) → `Flatten GTW` → `SF: Get Webinar Campaigns` (Type='Webinar' 2026, `executeOnce`) → `Slim SF` → **`Match Webinars`**. The matcher implements the priority order above: drop dry-runs → exact `name-date == GTW start_date` → title-overlap + date-in-`[StartDate,EndDate]` fallback. ⚠️ **Match key is the date parsed from `Campaign.Name`, NOT `Campaign.StartDate`.** **Live run (20 Jun) confirms it: `gtw_on_StartDate` is empty for all 4 (StartDate join = 0/4); name-date = 3/4 exact, 4th by title+window → 4/4 matched, 0 unmatched either side, 5 of 9 GTW dropped as dry-runs.** Confirmed map: `701Si00000S2Zj7IAF↔2377402977324162909` (02-19), `701Si00000TlRLrIAN↔2125854508895156064` (03-26, title+window), `701Si00000VBdQoIAL↔4464489353648302175` (05-07), `701Tm00000a9FhTIAU↔5197905391880077401` (06-18). **Bug fixed during the run:** the SF node was fanning out once per GTW item (36 dup rows) → added `executeOnce: true`. Read-only — no DB writes. **Wired into the real ingest & LIVE (20 Jun):** `gotowebinar_ingest.json` carries the same matcher — `SF: Get Webinar Campaigns` (executeOnce) at the front + the name-date/title-window matcher inside `Build Event Rows` — so `fact_event_daily.campaign_key` is populated on load (4/4; dry-runs excluded from the table). The standalone `gotowebinar_sf_match.json` remains as the diagnostic/recorder. **Verified counts:** AI&Data 131 reg/45 att, Data-Asset 65/22, Becoming-frontier 137/55, Public-Sector 138/53 (~34–40% attend). **n8n response-shape gotchas (fixed):** attendees come paginated under `_embedded.attendeeParticipationResponses` → counted via `page.totalElements`; registrants come as a bare array that n8n **splits**, which makes `pairedItem` a global index (collapsed every webinar to 1) → registrants are now keyed to their webinar via the webinarKey in `joinUrl` (`/join/<key>/`), deduped by email (registrantKey arrives precision-damaged). Region from subject/TZ (all `Europe/London` → UKI).

---

## Cross-cutting ingestion guardrails

- **Idempotent upserts** on `uq_fact_grain` (channel facts) / source-delete-reload (budget) — re-runs don't double-count.
- **`data_quality_log`** row per run feeds the "last sync" / Salesforce-Sync panel.
- **Currencies never mixed:** LinkedIn = GBP native; budget/Outreach = EUR → GBP at pinned ECB rate.
- **Snapshots ≠ trends:** LinkedIn + Outreach are lifetime snapshots on a single date.
- **Postgres node `queryReplacement` must be an ARRAY, never a comma-joined string.** n8n splits a string `queryReplacement` on commas to map `$1,$2,…`, so any value containing a comma (e.g. a GSC search query `"manage both, and find a partner…"`) shifts every parameter and throws `invalid input syntax for type bigint`. Always write `={{ [$json.a, $json.b, …] }}`. Fixed 17→18 Jun in: `search_console_query_ingest.json` (the query upsert — actual break); `search_console_ingest.json` (page + country upserts); `GA4_ingest.json` (web upsert); and the **`dim_campaign` upserts** in `salesforce_ingestion.json`, `linkedin_manual_ingestion.json`, `google_ads_ingest.json` (all carry free-text `campaign_name`). Safe/untouched: all `data_quality_log` writes and fact upserts whose values are only codes/dates/numbers. Apply the array form to any new Postgres upsert.


---

## search_console_ingest_insights / search_console_query_ingest_insights (24 Aug 2026)

One workflow per FEED per PROPERTY — four in total. Split rather than looped because the
keyword feed is the largest in the account (1M+ rows) and a windows x properties loop is how
n8n runs out of memory; separate workflows also fail independently.

| Workflow | Property | Trigger | data_quality_log source |
|---|---|---|---|
| `search_console_ingest` | `sc-domain:cwsisecurity.com` | 05:15 | `gsc` |
| `search_console_query_ingest` | `sc-domain:cwsisecurity.com` | 05:20 | `gsc_query` |
| `search_console_ingest_insights` | `https://insights.cwsisecurity.com/` | 05:35 | `gsc_insights` |
| `search_console_query_ingest_insights` | `https://insights.cwsisecurity.com/` | 05:40 | `gsc_query_insights` |

**`site_url` is part of the fact grain.** `uq_fact_seo_grain` / `_page_` / `_query_` all
include it; without that the second property's rows overwrite the first's. The column
defaults to the domain property, so an older workflow revision that omits it still writes
the right value.

**NEVER sum the two properties.** The domain property already contains
insights.cwsisecurity.com, so adding the insights property on top double-counts it. Reads
scope to ONE property: the domain one is the complete picture, the insights one exists
because the date x country and date x keyword grains carry no hostname and therefore cannot
be split any other way. `scripts/reconcile_audit.sql` check 12 re-tests this against live
data.

**Expectation:** the insights property was verified on 24 Aug and the site has ~3 clicks /
204 impressions since May. The pipeline is correct; there is simply almost nothing to report
on that site yet.

## Error alerting (Sentry + Slack), 29 Nov 2026

Every live dashboard workflow (23: Salesforce, opp contacts, GoToWebinar, GA4 x2, GSC x4, Outreach x2,
outreach_sync_* x5 + `outreach_states_chunk`, Pardot x3, Board Pack generate, old Board Pack PDF route,
Gamma) has **Settings > Error workflow = "CWSI Dashboard - Error Alerts (Sentry + Slack)"** (`LyoJWOuEw8JpQFb6`).

| Step | What happens |
|---|---|
| A dashboard workflow fails (production run) | The alert workflow sends one event to Sentry project **cwsi-dashboard** (tags `source:n8n`, `client:cwsi-dashboard`, workflow/node/execution ids) and posts one message to **#sentry-cwsi** with clickable workflow, run and Sentry links plus a plain-words "What it affects" line. |
| Sentry or Slack does not accept the alert | "Check Delivery" fails the alert run, so **"CWSI Dashboard - Alert Fallback (Slack)"** (`f22Ifnr5X7rFgp6n`) posts to **#int-cwsi-mktg-dashboard**. |
| The fallback post fails too | Its own error workflow, the shared **"Error Workflow"** (`D6EHSjLYu0gMdqLi`), posts to #int-cwsi-salesmaxxing. |

- Source of truth: `workflows/assets/sentry_error_alert.js` (the Build Alert code, incl. the per-workflow IMPACT lines) and
  `scripts/build_sentry_error_workflow.py` (`update <id>` redeploys and publishes; `attach <alertId> <wfId>...` wires a new workflow).
- **When you add a new dashboard workflow, attach it** (and add an IMPACT line), or its failures stay silent.
- Error workflows fire only for production (scheduled/webhook) runs, never for manual "Execute workflow" runs.
- Nurture workflows keep their own "CWSI Nurture - E1 Error Alerts"; Workstream 1/2 keep "Error Workflow". Not changed.
- Dashboard (browser) errors go to the same Sentry project; the Sentry rule "CWSI Dashboard: new or returning app error"
  posts them to #sentry-cwsi and skips `source:n8n` events (the workflow already posted those).


## "Raise a request" ticketing (6 Dec 2026)

Two webhook workflows behind the dashboard's "Raise a request" form and Requests page. Built and deployed by `scripts/build_support_request_workflows.py` (`--deploy`, `--activate`); the shared logic (form checks, Slack message) is `workflows/assets/support_requests.js`, pasted into each Code node and tested by `npm run test:raise-request`. Repo copies: `workflows/support_requests/raise.json`, `manage.json`. Never edit them in n8n: change the script/asset, test, rebuild with `--activate` (n8n 2.x: a PUT alone does not publish).

| Workflow | Id | Webhook | Does |
|---|---|---|---|
| CWSI Dashboard requests - raise | `uB0JSYwTGuEU7ATk` | POST `/webhook/cwsi-raise-request` (multipart: `payload` + `screenshot_0..4`) | checks the form again, verifies the caller's Supabase session, saves the ticket (idempotent on `request_id`), stores screenshots in the private `request-screenshots` bucket, posts to #int-cwsi-mktg-dashboard as "CWSI Dashboard requests", saves `slack_ts`/`slack_url` (or `slack_error` + fails on purpose so the error workflow alerts), uploads screenshots into the thread |
| CWSI Dashboard requests - manage | `8RJvlUz2Q7ESXtoK` | POST `/webhook/cwsi-manage-request` (JSON `{action: set_status|delete, id, status}`) | verifies the session, asks `public.is_admin()` with the caller's token, saves the status (or deletes the row + screenshots) and redraws the Slack message ("was deleted" for deletes; the thread stays) |

Credentials: "CWSI Supabase API" (`lYcyPIimg3Seqq3B`, service role) and "Slack account 2" (`imfgUHPeCXViB3Cz`, n8n.cloud bot). Error workflow: LyoJWOuEw8JpQFb6 (both have IMPACT lines). The webhooks are open by design: their URLs ship in the bundle, and the caller's own session token is what protects them.
