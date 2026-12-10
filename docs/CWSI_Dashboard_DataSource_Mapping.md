> **Superseded (28 Sep 2026):** see `docs/DATA_SOURCES.md` (every source, query and endpoint) and `docs/CONTEXT.md` (the project end to end). This document is kept for history and no longer reflects the current rules.

# CWSI Marketing Intelligence Dashboard — Panel → Data Source Mapping

**Purpose:** map every frontend panel to the data it needs, the *actual* upstream source, our Supabase table/view, and whether the data exists today. Use this to decide what to simplify, descope, or sequence before 23 Jun.

**Grounding:** this reflects the live `supabase-cwsi` store, not the mockup's placeholder numbers. All mockup figures (£290k pipeline, 160 MQL, etc.) are illustrative — they do **not** match the live store and should be treated as design dummy data.

> **Updated 2026-06-15:** GA4 + Search Console are now **live** (Organic SEO wired); Salesforce **channel attribution** and **MQL** ingestion fixed. See `WORKFLOWS.md`, `PROGRESS.md`, `DEPENDENCIES.md`.
> **Updated 2026-06-16:** Overview funnel completed — `opp_count` (Opportunities) + `closed_won_count` (Closed Won) added to `fact_channel_daily`/`v_fact_enriched` and the SF workflow; terminal stage relabelled Retained→Closed Won. "Retained Contracts" KPI remains client-gated (renewals, needs Paul's definition + source).
> **Updated 2026-06-16 (data-integrity fix):** Found PostgREST's **1000-row response cap** was silently truncating every read whose scope exceeded 1000 rows — the funnel undercounted (summed only the first 1000 of ~2,100 fact rows) and **SEO top-pages were wrong** (1000 of ~110k page-day rows). Fix: all multi-row reads now page through with `fetchAll()`; SEO top-pages aggregate server-side via the `get_seo_top_pages()` RPC. Affected surfaces: Overview/KPI/Pipeline/Channel funnel, Outreach steps (1,150 rows), SEO daily (1,700) + pages (110k).
> **Updated 2026-07-01:** **Reporting window pinned to H1 2026 (Q1 + Q2) — Q3/Q4 temporarily hidden by us (reversible, NOT a client decision; will be shown later).** Q3/Q4 pills removed; new `REPORTING_END_ISO='2026-06-30'` + `toDateCapIso()` caps every date-scoped read (funnel, GA4/SEO, retention, events, meetings) at Q2 close. Two snapshot leaks fixed for the 2026 scope: **opp-stage** distribution now `CreatedDate >= 2026-01-01` (re-run applied — 965/£52.7M → 543/£18.6M whole-book→2026); **retention** bounded to 2026 (dropped 2027/28 future renewals). **Email engagement snapshot** scoped to 2026 → empty (only pre-2026 legacy campaigns carry a `NumberSent`). Added the **campaign-name year notice** (year in a name = launch label, not the data period) above every Campaign Performance table. Removed the stale "(seed)" tag from the Overview subtitle. See `PROGRESS.md`.
> **Updated 2026-06-24:** Corrected the quarter-scope section — **YTD is 2026-only** (`HISTORY_START_YEAR = 2026`), not 2024 (the doc was stale). Added the **to-date cap** (`activity_date <= today`): future quarters (Q3/Q4) now return empty across the funnel, removing phantom SQLs from SF closed-lost opps with stale future `CloseDate`. New **LinkedIn Net New vs Retargeting** dependency (no audience field in source → descope candidate) — see `DEPENDENCIES.md`.

---

## Reality snapshot — what the store actually holds today

| Table / View | Upstream | Rows | Status |
|---|---|---|---|
| `fact_channel_daily` | Salesforce + **LinkedIn (snapshot)** | 3,090 + 13 LI | ✅ Populated — leads, MQL, SQL, pipeline, closed-won; **`opp_count` + `closed_won_count` added 2026-06-16 (populate on next SF run)**; **LinkedIn rows add spend/impr/clicks (GBP)** |
| `fact_marketing_spend` | **Budget tracker (manual)** | **88** | ✅ **NEW** — finance-grained EUR spend lines (Jan–May 2026), net **€98,819.39** |
| `fact_web_daily` | GA4 | ~70 | ✅ **LIVE** — sessions/engaged/key_events; read via `v_web_daily` (junk hosts excluded) |
| `fact_seo_daily` | Google Search Console | 1,700 | ✅ **LIVE** — backfilled to 2025-04-15; region clicks/impr/ctr/position; read via `v_seo_daily` |
| `fact_seo_page_daily` | GSC (page-level) | 110,941 | ✅ **LIVE** — backfilled to 2025-04-15; top pages; read via `v_seo_pages` |
| `fact_outreach_sequence_daily` / `fact_outreach_step_daily` | Outreach.io | 211 / 1,150 | ✅ snapshot; read via `v_outreach_sequence_current` / `v_outreach_step_current` |
| `dim_date`, `dim_channel` (now incl. **7 Other/Unmapped**), `dim_region`, `dim_campaign`, `dim_practice_pillar` | — | populated | ✅ |
| `v_fact_enriched`, `v_campaign_current`, `v_marketing_spend`, `v_web_daily`, `v_seo_daily`, `v_seo_pages`, `v_outreach_*` | — | join layer | ✅ exposed to anon |
| `data_quality_log` | ingestion | populated | ✅ |
| `kpi_targets` | client | — | ⛔ **Does not exist** — all targets are unsourced |

**Live `fact_channel_daily` aggregates (all-time, all regions, 2026-06-16):** leads **25,231** · MQL **3,945** · SQL **691** · Opportunities **311** (qualified open+won) · Closed Won **245** · closed-won **£7.12M**. (MQL jumped from the old 958 once the definition became "reached MQL or beyond".)
- **Channel split (leads):** Email 6,333 · LinkedIn 6,306 · **Other/Unmapped 5,346** · Events 4,215 · **Organic SEO 3,042** (was 8,388 before the channel fix de-polluted it).
- **Salesforce rows:** spend £0 · impressions 0 · clicks 0 (SF carries none).
- **LinkedIn rows (snapshot as of 2026-06-12, GBP):** spend **£9,489.19** · impressions **608,460** · clicks **3,186** · leads 11 across 13 campaigns. Cumulative-to-date — current totals, **never a daily trend**.
- ✅ **MQL vs SQL (resolved 2026-06-16):** MQL is now "reached MQL or beyond", so the funnel no longer inverts (all-time MQL 3,945 > SQL 691; YTD likewise). Was SQL>MQL under the old current-status-snapshot definition — see `DEPENDENCIES.md` 4.

**Marketing budget (NEW, `fact_marketing_spend`, EUR):** net **€98,819.39** across 88 lines (Q1 €52,995 / Q2 €45,824); 5 negative correction rows (−€24,357.80) that are netted in, never dropped or counted as events; region 4/UNASSIGNED holds €74,911 (54 lines).

**Channels present in `fact_channel_daily`:** Email, Events & Webinars, LinkedIn Paid, Organic SEO, **Other / Unmapped** (NEW — Telemarketing/Partners/Referral/Other/blank, 28 campaigns). **Absent:** Paid Search (no SF type / no Google Ads campaigns — correct). Outreach is in its own `fact_outreach_*` tables, not `fact_channel_daily`.

> **CURRENCY GUARDRAIL:** LinkedIn spend is **GBP** (`fact_channel_daily`); marketing budget is **EUR** (`fact_marketing_spend`). They are two different spend concepts (delivery vs finance budget) and are **never summed** — each surface labels its currency. `fact_marketing_spend` is budget-line grained, **not channel-attributable**.

**Three structural facts that drive most "🔴" rows below:**
1. **Spend now exists in two places, two currencies, two grains.** LinkedIn delivery spend (GBP, snapshot, channel/campaign-grained) + the EUR budget tracker (finance-grained, not per-channel). Salesforce still carries no spend/impr/clicks, so non-LinkedIn channel CPL/CPC/CPM/CTR/ROI remain blocked. Google Ads / other-channel delivery still pending (T-3).
2. **No engagement metrics.** Opens, sends, reply rates, attendance, sequence steps don't exist in Salesforce lead data — they need GA4, the ESP, GoToWebinar, and Outreach.io respectively.
3. **No targets.** Every target column, gap-to-close, traffic-light status, and "% of target" is currently unsourceable (client-gated).

**Status legend:** ✅ Live · 🟡 Partial / quality issue · 🟠 Schema exists, empty · 🔴 No source connected (build/ingest needed) · ⛔ Blocked on client or external party · ❓ No traceable requirement (descope candidate)

---

## Scope & campaign counts — why numbers look small

Quarter scope drives every figure on the dashboard and explains "low" campaign counts:

> **⭐ REPORTING WINDOW = H1 2026 (Q1 + Q2) — Q3/Q4 TEMPORARILY HIDDEN BY US (1 Jul 2026).** We currently show only **Q1 2026 + Q2 2026**. **This is a temporary display toggle on our side — Q3/Q4 WILL be shown later; the data is present, we've just turned the surfaces off.** Nothing was deleted. When Q3/Q4 are ready to reveal, follow the **"Re-enabling Q3/Q4"** checklist below — it's a ~2-minute reversal, no data work.
>
> **What we turned off to hide Q3/Q4 (two changes only):**
> 1. **`src/data/constants.js` — `QUARTER_PILLS`:** removed the `{ q: 'q3', label: 'Q3' }` and `{ q: 'q4', label: 'Q4' }` entries (the list is now `Q1 / Q2 / YTD`). The `QuarterPills` component just maps this array, so dropping the entries removes the buttons everywhere; Q3/Q4 can no longer be selected.
> 2. **`src/data/constants.js` — added `REPORTING_END_ISO = '2026-06-30'`**, consumed by **`toDateCapIso()`** in `src/data/queries.js` ( = `min(today, REPORTING_END_ISO)` ). This caps **every date-scoped read** at Q2 close so **YTD (= Q1+Q2) can't leak Q3+ rows** even without the pills. Applied in: `applyFilters` (funnel), `applyWebFilters` (GA4 + SEO daily), `getRetention`, `getEvents`, `getMeetings`. (Snapshots — LinkedIn/email/opp-stage/Outreach — are current-state as-of-date views, not quarter figures, so they were untouched.)
>
> **↩️ Re-enabling Q3/Q4 (checklist):**
> - **(a)** Add the pills back to `QUARTER_PILLS` in `constants.js`: `{ q: 'q3', label: 'Q3' }, { q: 'q4', label: 'Q4' }` (before the `ytd` entry).
> - **(b)** In `constants.js`, either **set `REPORTING_END_ISO = null`** (then `toDateCapIso()` falls back to plain `today` — restores the exact pre-1-Jul "to-date" behaviour, so future-dated phantom rows are still capped) **or move it forward** to the new window end (e.g. `'2026-09-30'` to reveal Q3 but still hide Q4).
> - **(c)** `vite build` + redeploy. No DB, workflow, or query-logic change is needed — the data for Q3/Q4 flows in already (Salesforce/GA4/etc. are not date-filtered to H1 at ingest; only the read layer caps).
> - Note: with `REPORTING_END_ISO` set, a **live/current** quarter shows "to date" automatically (the cap is `min(today, end)`), so you don't need to keep editing it as time passes unless you want a hard stop.

1. **Q1 / Q2 = that quarter of 2026** (`REPORTING_YEAR` in `src/data/constants.js`). **Q3/Q4 pills removed** (see box above).
2. **YTD = H1 2026 (Q1 + Q2)** (`HISTORY_START_YEAR = 2026` + the `REPORTING_END_ISO` cap). Reporting is scoped to 2026 (client, 19 Jun); all earlier years (2019–2025) are excluded, and Q3+ is now excluded by the window-end cap, so **YTD ≡ FY2026-H1**. *(History note: a 2024-onward YTD was briefly used mid-Jun, then reverted to 2026-only; Q3/Q4 hidden 1 Jul.)*
3. **Default quarter = Q2 2026** (`src/filters/FilterContext.jsx`). First load shows Q2-only — a subset. Switch to **YTD** for the full H1-2026 picture.
4. **To-date cap → window-end cap (24 Jun, tightened 1 Jul):** every date-scoped read caps `activity_date <= min(today, REPORTING_END_ISO)` via `toDateCapIso()` (`queries.js`) — applied in `applyFilters` (funnel), `applyWebFilters` (GA4 + SEO daily), `getRetention`, `getEvents`, `getMeetings`. Since the window has closed this resolves to **2026-06-30**, so Q3/Q4 return **empty across every surface** and YTD stops at end of Q2. This also removes phantom rows from SF closed-lost opps carrying a stale *future* `CloseDate` (they leaked `sql_count` into future quarters). Real figures are unaffected — open pipeline is `CreatedDate`-dated and won deals can't close in the future. See `NUMBERS_CALCULATION.md` §0.1.

Distinct-campaign counts by scope (current store):

**YTD ≡ FY2026** (see point 2), so it is not shown as a separate column.

| Channel / source | All-time | FY2026 (= YTD) | Q2 (default) |
|---|---|---|---|
| LinkedIn delivery snapshot (`v_fact_enriched`, `source='linkedin'`, GBP) | 13 | 13 | 13 |
| LinkedIn SF funnel (`v_fact_enriched`, `source='salesforce'`) | 29 | 14 | 10 |
| Organic SEO (`v_fact_enriched`, `source='salesforce'`) | 65 | 29 | 14 |

- LinkedIn page "≈23" = snapshot table (13) + Q2 SF funnel (10) on one page.
- Organic SEO "14" = Q2 2026 count. Switch quarter → **YTD** to see the FY2026 column (YTD ≡ FY2026).
- **Q3/Q4 are intentionally not shown** — pills removed + window-end cap (see box + point 4). This is a deliberate H1-2026 scope, not missing/absent data.

**Quarter filter on the LinkedIn page:** the **GBP delivery snapshot ignores the quarter pill by design** — it's a cumulative lifetime snapshot on a single `activity_date` (2026-06-12), not a per-quarter slice (its query key is region-only). The **SF-attributed funnel below it does respond** to quarter, but only Q1/Q2 have data. So the snapshot tiles staying constant across quarters is intended, not a broken filter.

---

## MARKETING BUDGET (EUR) — NEW

| Panel / Component | Data required | Actual upstream source | Our DB source | Status | Notes |
|---|---|---|---|---|---|
| Budget vs Actual KPI | net actual spend vs planned budget | Budget tracker (actuals) + client (budget) | `v_marketing_spend` (EUR) | 🟡 | **Actual ✅ live** (net €98,819.39). **Planned budget ⛔** client-gated (`MARKETING_BUDGET_EUR` config, null until provided) — shown "not set", never fabricated |
| Spend by Budget Line / Region / Audience | net EUR grouped | Budget tracker | `v_marketing_spend` | ✅ | Live. Net of correction rows; negatives shown, never dropped/counted as events. Surfaced on KPI Tracker + Overview (compact) |
| Currency separation | GBP (LinkedIn) vs EUR (budget) | — | both views | ✅ | Never summed; each labelled. No FX applied by default (`FX_GBP_PER_EUR` config = null) |

---

## OVERVIEW

| Panel / Component | Data required | Actual upstream source | Our DB source | Status | Notes |
|---|---|---|---|---|---|
| Top-line KPI: Influenced Pipeline YTD | pipeline_value summed, YTD | Salesforce | `fact_channel_daily` / `v_fact_enriched` | ✅ | Live and queryable. "94% of target" needs `kpi_targets` ⛔ |
| Pipeline by Channel — Spend bar | per-channel delivery spend | LinkedIn snapshot (GBP) | `v_fact_enriched` | 🟡 | LinkedIn spend ✅ (GBP, labelled); other channels still pending. Not summed with EUR budget |
| Marketing Budget — Actual Spend (EUR) | net actual + corrections | Budget tracker | `v_marketing_spend` | ✅ | NEW compact tiles; separate currency block from channel spend |
| Top-line KPI: Influenced Margin YTD | margin on influenced revenue | Salesforce (margin field or applied rate) | not in schema | 🔴 | No margin column. SF Sync panel itself flags this "in progress Q3". Needs a margin field or agreed rate |
| Top-line KPI: Retained Contracts · scoped | renewal/retention metric (won renewals + value) | Salesforce `Opportunity.Type='Renewal'` (B3, 19 Jun) | `fact_renewal_daily` / `v_retention` | ✅ | **LIVE 19 Jun** — `fact_renewal_daily` populated; Overview KPI shows won-renewal count + £, open pipeline, and **Expansion** (Upsell/Cross-Sell) separately with a boundary note. 2026: UKI 106 won (£3.08M), BeLux 44 (£745k), NL 27 (£389k). Region from `Account.Region__c`. **Distinct from Closed-Won.** Now also a **KPI Tracker register row** (21 Jun). Open (Paul, confirm-only): **(a)** boundary — do Upsell/Cross-Sell count as "retained"; **(b)** ⭐ scope — `v_retention` is **account-based, not campaign-attributed**, so it's the whole renewal book (~186 won YTD / ~73 Q2), not marketing-influenced; sets target scale (mockup placeholder 3 is ~60× low) |
| Lead Conversion Funnel (Leads→MQL→SQL→Opp→Closed Won) | stage counts + conversion % | Salesforce | `fact_channel_daily` / `v_fact_enriched` | 🟡 | All stages live (2026-06-16). **Conventional order Leads→MQL→SQL→Opportunities→Closed Won, narrows monotonically (SQL ≥ Opp ≥ Won).** `opp_count` = qualified opps that are **open or won** (excludes unqualified + closed-lost) → a subset of `sql_count`; `closed_won_count` = won deals. **Repopulate on SF re-run** (definition changed 2026-06-16 from all-opps to the open+won subset). Terminal stage relabelled Retained→**Closed Won** (Retained = renewals is the separate client-gated KPI above). MQL caveat — DEPENDENCIES 4 |
| Pipeline by Channel — Performance vs Spend (tribar) | pipeline, closed-won, **spend**, ROI per channel | Salesforce (pipeline/won) + LinkedIn CSV + Google Ads CSV + spend sheet (spend) | `fact_channel_daily` (pipeline/won only) | 🔴 | Pipeline & closed-won ✅; **spend = £0** so ROI cannot be computed. Blocked on T-3. Paid Search row has no data at all |
| Events Mix — Webinars / Owned / Earned | pipeline + MQL rate split by event sub-type | Salesforce + event-type classification | `fact_channel_daily` (single "Events & Webinars" channel) | 🔴 | No webinar/owned/earned sub-classification exists; channel is undifferentiated |
| Quarter Health (traffic lights) | actual vs target per metric | Salesforce (actuals) + `kpi_targets` | partial | ⛔ | Actuals ✅; every status colour needs targets |
| Q3 Strategic Recommendations ("AI synthesis") | derived narrative | computed layer (not a source) | — | 🔴 | Build-time generation, not ingestion. Decide if in-scope for v1 |

---

## KPI TRACKER

| Panel / Component | Data required | Actual upstream source | Our DB source | Status | Notes |
|---|---|---|---|---|---|
| Gaps-to-Close strip (Pipeline, MQL, SQL, Attendees, Retained — "remaining to FY") | actual + FY target | Salesforce + `kpi_targets` | `fact_channel_daily` | ⛔ | Every "remaining to FY" needs a target. Attendees & Retained also lack source actuals |
| Filters: Region | region list | — | `dim_region` | 🟡 | Works, but actuals heavily **UNASSIGNED** — region filter will look broken until region logic lands |
| Filters: Quarter | date dimension | — | `dim_date` | ✅ | |
| Filters: Channel | channel list | — | `dim_channel` | ✅ | List ✅; Paid Search/Outreach have no rows behind them |
| Filters: Status | actual vs target | `kpi_targets` | — | ⛔ | Status derives from targets |
| Status cards (On target / At risk / Off track / Pending SF) | count of KPIs by status | derived from targets | — | ⛔ | Entirely target-dependent |
| Full KPI Register (28 KPIs) | see breakdown below | mixed | mixed | 🟡 | Only ~a third are sourceable today — see split |
| → Closed opps, Influenced pipeline | counts/value | Salesforce | `fact_channel_daily` | ✅ | Actuals live; targets ⛔ |
| → Influenced margin | margin | Salesforce | not modelled | 🔴 | |
| → Cost per lead, Return on spend | spend ÷ leads; ROI | spend sheet / ad CSVs | not in DB | 🔴 | No spend |
| → Impressions, CPC, CPM | ad delivery metrics | LinkedIn + Google Ads CSV | not in DB | 🔴 | |
| → Conversions from organic, Visitor→MQL | GA4 conversions + leads | GA4 | `fact_web_daily` / `v_web_daily` | ✅ | LIVE — register rows (Conversions from organic; Visitor→MQL 0.91%) |
| → MQL→SQL, SQL→Closed/Won | funnel rates | Salesforce | `fact_channel_daily` | 🟡 | Computable but distorted by MQL mapping bug |
| → Organic Social (engagement, follower growth) | social platform metrics | LinkedIn/social (organic) | none | 🔴 | No organic-social source in scope at all |
| → Organic Social (sessions) | sessions where channel = Organic Social | GA4 | `v_web_daily.channel_group` | ✅ | LIVE 22 Jun — GA4 re-grained with `channel_group`; register row (256 YTD '26) |
| → Traffic to website (sessions) | total sessions | GA4 | `fact_web_daily` / `v_web_daily` | ✅ | LIVE — Total organic traffic register row |
| → Email (CTR, unsub, conversions, reader→MQL) | email engagement | Salesforce `Campaign.NumberSent` (B2 Path A) → **moving to the Account Engagement API** | `v_email_engagement` | 🟡 | **Emails sent only** (20 Jun); open-rate / CTR / delivered / unsub / reader→MQL **not in this SF org** (no Account Engagement objects) → n/a today. **Path B reopened 6 Aug** — the AE API is reachable, so these become real once its feed is built (OPEN_ITEMS C1). See EMAIL section. |
| → Website (organic traffic, total leads) | sessions + leads | GA4 + Salesforce | `fact_web_daily` (empty) + `fact_channel_daily` | 🟠 | Leads ✅; traffic empty |
| → Events (registrations, attendance, MQL→SQL, cost/conv) | reg + attendance + spend | Salesforce (reg) + GTW (attendance) + spend sheet | `fact_channel_daily` | 🔴 | Registrations partial; **attendance not available** (needs GTW API/export); cost/conv needs spend |

---

## PIPELINE REPORT

| Panel / Component | Data required | Actual upstream source | Our DB source | Status | Notes |
|---|---|---|---|---|---|
| Top strip (Influenced pipeline, Total leads, Open opps, Closed-won) | counts/value | Salesforce | `fact_channel_daily` | 🟡 | Pipeline/leads/closed-won ✅; **Open Opportunities** not modelled as a stage |
| Pipeline by Activity — Q2 Themes | pipeline/won/**spend**/ROI per pillar + trend | Salesforce + spend sheet | `fact_channel_daily` + `dim_practice_pillar` | 🔴 | Pillar dim exists & pillar extraction is feasible for a subset; **spend/ROI blocked**; trend sparkline needs weekly time series logic |
| Pipeline Stage Distribution (SF stages) | open pipeline by stage | Salesforce `Opportunity.StageName` (open, `IsClosed=false`) | `fact_opportunity_stage` / `v_opportunity_stage_current` | 🟢 **LIVE (verified 20 Jun)** | **Option 1: open-pipeline snapshot.** Count + £ of open opps by StageName × region, ordered by `Probability`. **Run result: ~963 open opps / ~£52.7M, 9 stages.** Real SF ladder (prob → stages): 5% Unqualified opp (146/£5.0M) + At Risk (39/£0.8M); 20% Pipeline (225/£17.4M) + Needs Analysis; 50% Upside (146/£8.2M) + Value Proposition; 70% Negotiation (328/£19.1M); 90% Commit (56/£1.8M) + PO received. ⚠️ **Scoped to opps CreatedDate ≥ 2026-01-01 (1 Jul, Margot's 2026-only request)** — the SOQL previously pulled the whole book (`WHERE IsClosed=false`, opps back to 2019/2022 → 965 opps/£52.7M); now `AND CreatedDate >= 2026-01-01T00:00:00Z`. `fact_opportunity_stage` has no created/close date so this can't be app-filtered — **re-run `salesforce_ingestion.json` to refresh the snapshot**. Region via `Account.Region__c`; region-scoped snapshot (not quarter-sliced). |
| How "Trends" are Calculated | static methodology text | — | — | ✅ | Static content, no data |
| Pipeline by Source (full breakdown) | leads/MQL/SQL/opps/won/pipeline/CPL by source | Salesforce + spend sheet (CPL) | `fact_channel_daily` | 🟡 | Most columns ✅ for 4 channels; **CPL needs spend**; Paid Search/Referral rows absent; Opps not modelled |

---

## LINKEDIN PAID

| Panel / Component | Data required | Actual upstream source | Our DB source | Status | Notes |
|---|---|---|---|---|---|
| **Delivery snapshot (spend/impr/clicks/CTR)** | ad delivery totals | LinkedIn lifetime report (manual ingest) | `v_fact_enriched` (source='linkedin') | ✅🟡 | **LIVE** — GBP, cumulative as of 2026-06-12 (13 campaigns). Rendered as current totals, **not a daily trend**; CTR derived. **Coverage incomplete: 2 more region sheets incoming (19 Jun)** — ingestion handles them, just need the CSVs dropped |
| Campaign Performance (per-campaign: spend, impr, clicks, CTR, leads, CPL) | ad delivery by campaign | LinkedIn report | `v_fact_enriched` (source='linkedin') + names from `v_campaign_current` | 🟡 | Delivery ✅ (GBP); leads are LinkedIn-reported (mostly 0) — SF-attributed funnel shown separately. CPL/CTR derived in GBP |
| Funnel by campaign (leads/MQL/SQL/pipeline) | funnel, joined by campaign | Salesforce | `v_fact_enriched` (source='salesforce') | 🟡 | Live; shown as a separate "Salesforce-attributed" section (daily), distinct from the GBP snapshot |
| Attribution callout | static note | — | — | ✅ | Static |
| Net New Audience (metric grid) | delivery + funnel split by audience | LinkedIn CSV (audience dimension) | none | ❓🔴 | No net-new/retargeting split in any source; **no traceable requirement** — descope candidate |
| Retargeting (metric grid) | same, retargeting | LinkedIn CSV | none | ❓🔴 | Same — descope candidate |
| Net New vs Retargeting side-by-side | comparison | LinkedIn CSV | none | ❓🔴 | Same |

---

## PAID SEARCH

| Panel / Component | Data required | Actual upstream source | Our DB source | Status | Notes |
|---|---|---|---|---|---|
| Status callout ("no live campaigns") | static | — | — | ✅ | Accurate — no Paid Search rows exist |
| KPI cards (Impressions, CPC, Visitor→MQL, CPL) | ad delivery + GA4 | Google Ads CSV + GA4 | none | 🔴 | No Google Ads data; dev-token approval + MCC linkage is a known lead-time risk |
| Campaign Performance (historical) | per-campaign delivery + funnel | Google Ads CSV (historical) | none | 🔴 | T-3, not started |
| Performance by Keyword Category | delivery by CWSI taxonomy | Google Ads CSV (keyword→category map) | none | 🔴 | Needs keyword-level data + category mapping; neither exists |

---

## ORGANIC SEO

| Panel / Component | Data required | Actual upstream source | Our DB source | Status | Notes |
|---|---|---|---|---|---|
| KPI cards (organic traffic, leads, Visitor→MQL, pipeline) | sessions + leads + pipeline | GA4 (traffic) + Salesforce (leads/pipeline) | `v_web_daily` + `v_fact_enriched` | ✅ | **LIVE** — GA4 sessions/engaged + SF funnel on the SEO page. **`key_events` (GA4 conversions) now flow (B9 resolved 19 Jun)** — 115 in 2026 (223 all-time) → **Visitor → MQL tile live** (key_events + % of sessions). No Margot/GA4-admin config needed after all |
| Top Keywords | query-level clicks/impr/CTR/position | GSC (query dimension) | `fact_seo_query_daily` → `get_seo_top_queries()` RPC | ✅ | **LIVE 19 Jun** — "Top Keywords" panel wired on the SEO page (top-15 by clicks, server-side RPC, 2026-scoped via `HISTORY_START_YEAR`). Feed backfilled (~1M rows; table holds 2025+2026 but the panel shows 2026 only). NOTE: GSC anonymises low-volume queries (summed query clicks < total). **Category grouping** (Top *per Category*) still needs a query→pillar map (same taxonomy question as B1 pillars) → flat list for now |
| Top Organic Pages | page clicks/impr/CTR/position | GSC pages | `get_seo_top_pages()` RPC over `v_seo_pages` | ✅ | **LIVE** — top-15 by clicks, **aggregated server-side (2026-06-16)**. `v_seo_pages` is ~110k rows; previously pulled raw and **silently truncated at 1000** (wrong top-pages). Now an RPC does GROUP BY + ORDER + LIMIT in Postgres. MQLs-per-page (GA4↔SF join) still not modelled |

---

## EMAIL

| Panel / Component | Data required | Actual upstream source | Our DB source | Status | Notes |
|---|---|---|---|---|---|
| Engagement snapshot (Sent / Delivered / Open rate / CTR) | email engagement | Salesforce `Campaign.NumberSent` (B2 Path A, 20 Jun) | `fact_email_engagement` / `v_email_engagement` | 🟢 **LIVE (verified 20 Jun)** — sends-only | **Path A: EMAILS SENT only.** This org has **no Account Engagement (`pi__`) objects and no `ListEmail`** — checked 20 Jun — so opens / clicks / CTR / delivered / unsub are **not obtainable from SF**. **⚠️ 6 Aug: they ARE obtainable from the Account Engagement API**, which we probed successfully — so the sentence below about Path B needing CWSI to connect AE is now satisfied and Path B is a build task on us (OPEN_ITEMS B1a → C1). Snapshot stores `emails_sent` (from `NumberSent`), the rest **NULL → shown as n/a** (never a false 0%). **Run result: 2 Type='Email' campaigns, 254 sent** (small — most sends sit on Webinar/Event campaigns). Region name-parsed. Opens/CTR (Path B) only reopen if CWSI connects Account Engagement. **2026-SCOPED (1 Jul):** `NumberSent` is a LIFETIME campaign field with no activity-year, so the snapshot was surfacing pre-2026 legacy campaigns ("Deloitte Fast 50" 2021, "03.05.2022 SoPro"). `getEmailEngagement` now keeps only campaigns with 2026 Email-channel activity in `v_fact_enriched` (year ≥ 2026, capped at Q2 close). **Result today: EMPTY** — the only campaigns carrying a `NumberSent` are the two pre-2026 legacy ones, and none of the 18 Email campaigns with 2026 activity have a send count in this org → the snapshot correctly shows a "no 2026 email-send data" empty state rather than a 2022 number. |
| KPI cards — pipeline | pipeline | Salesforce | `fact_channel_daily` | ✅ | Funnel/pipeline live via the channel funnel |
| Email Performance by Type (News/TL/Nurture) | engagement + pipeline by type | SF email (with email-type tag) | none for type split | 🔴 | Engagement totals now live (above); a News/TL/Nurture **type split** still needs an email-type dimension |
| New Contacts Entering Funnel (per quarter) | new contact counts | Salesforce | `fact_channel_daily` (leads proxy) | 🟡 | Approximable from leads; "new contact" definition needs confirming |
| Trigger Sequences · Phase 2 | placeholder | — | — | ✅ | Explicitly future-phase; static placeholder |

---

## OUTREACH.IO

| Panel / Component | Data required | Actual upstream source | Our DB source | Status | Notes |
|---|---|---|---|---|---|
| Scope callout | static | — | — | ✅ | Static |
| KPI cards (active sequences, prospects, reply rate) | cadence engagement | Outreach.io | `v_outreach_sequence_current` | ✅ | **LIVE** — snapshot (as of 2026-06-14). 211 seqs, 162 enabled, 2,816 prospects, reply rate ≈ 10.3% |
| KPI card: Meetings booked (Paul's 100 target) | Outreach-sequence-generated additional meetings | **Outreach.io `/meetings`** | — (pending) | 🔴 | **Resolved 20 Jun (24 Apr call):** Paul's Q2 target of 100 is **Outreach-generated** meetings (5k prospects→100), NOT all SF meetings. Source = Outreach.io `/meetings`, blocked on the stale-token re-consent (SALESFORCE_TODO §4). SF can't isolate the outbound subset (no source field on Event, Probe C). Stays **pending** until the Outreach feed is unblocked. |
| (context) Total sales meetings | all SF `Event Type='Meeting'`, deduped | Salesforce `Event` (B7) | `fact_meeting_daily` / `v_meetings` | 🟢 built, not surfaced | DB + n8n branch built 20 Jun (336/2026, region-attributed via TYPEOF What/Who, deduped). **Target-free total** — distinct from Paul's 100. Overview tile reverted (Option A); `getMeetings()` kept for a future sales-activity view. |
| Outreach Engagement Funnel | prospect→open→click→reply→(meeting→SQL) | Outreach.io (+ SF) | `v_outreach_sequence_current` | 🟡 | Prospect→reply ✅ live; meeting/SQL stages **pending** attribution |
| Sequence Performance (Region × Practice Area) | per-sequence engagement | Outreach.io | `v_outreach_sequence_current` | ✅ | Live, grouped by region × pillar. 82 rows region=UNASSIGNED, 77 null pillar → shown as **Unassigned / Unmapped** buckets (nulls don't break the grid) |
| Engagement by Step | per-step open/reply (email steps) | Outreach.io step report | `v_outreach_step_current` | ✅ | **LIVE** — 1,150 rows, latest snapshot. Email steps only (call/linkedin/task have no opens). Steps run 1..17, not a fixed 5 |
| Outreach → Pipeline Contribution | meetings→SQL→pipeline, cost/meeting | Outreach.io + Salesforce + spend (EUR) | partial | 🔴 | Engagement live; SQL/pipeline/cost need SF attribution + EUR→GBP FX → **stubbed** |

---

## EVENTS

| Panel / Component | Data required | Actual upstream source | Our DB source | Status | Notes |
|---|---|---|---|---|---|
| KPI cards (registrations, attendance rate, MQL→SQL, pipeline) | reg + attendance + funnel | Salesforce (reg) + GoToWebinar (attendance) | `fact_channel_daily` (+ `fact_event_daily`) | 🟡 | Pipeline ✅. **Attendance ≠ registration** — lives in GTW (access obtained 19 Jun). **Match to SF webinar campaigns designed** (WORKFLOWS §8): title + date match (SF `StartDate` is the window-open date, real date is in the campaign name) → 4/4 2026 webinars matched → attendance keys to `campaign_key`, so it *is* funnel-attributable. Matcher build pending |
| Performance by Event Type (Webinars/Owned/Earned) | reg/attendees/MQL/SQL/won/**spend**/ROI by type | Salesforce + event-type tag + spend sheet | `fact_channel_daily` (undifferentiated) | 🔴 | No event sub-type classification; attendance + spend both missing |
| Pipeline vs Closed-Won vs Investment | pipeline/won/spend by type | Salesforce + spend sheet | `fact_channel_daily` | 🔴 | Investment/spend not available |
| Avg Touchpoints to Conversion | multi-touch attribution | Salesforce campaign influence | none | ⛔❓ | Multi-touch is "in progress Q3" per SF Sync; **no traceable requirement** — strong descope candidate |

---

## BOARD PACK

| Panel / Component | Data required | Actual upstream source | Our DB source | Status | Notes |
|---|---|---|---|---|---|
| 7 board KPIs (MQL, SQL, MQL→SQL, Closed opps, Infl. pipeline, Infl. margin, CPL) | actuals + targets | Salesforce + spend sheet + `kpi_targets` | `fact_channel_daily` | 🟡⛔ | MQL/SQL/pipeline/closed-won actuals ✅ (MQL caveat); **margin 🔴, CPL needs spend 🔴, all targets ⛔** |
| Board Narrative (3 paragraphs) | derived narrative | computed layer | — | 🔴 | Generated, not ingested — confirm if in v1 scope. This is Paul's priority export |

---

## SALESFORCE SYNC

| Panel / Component | Data required | Actual upstream source | Our DB source | Status | Notes |
|---|---|---|---|---|---|
| KPI cards (integrations live / in-progress / planned / last sync) | pipeline run metadata | ingestion logs | `data_quality_log` | 🟡 | Last-sync/health ✅ from `data_quality_log`; "integrations live = 4" is a hand-maintained status, not data |
| Integration Readiness list | per-flow status | config | — | ✅ | Status/config content, not a data feed |

---

## EXPORT

| Panel / Component | Data required | Actual upstream source | Our DB source | Status | Notes |
|---|---|---|---|---|---|
| Export cards (CSV / PDF / PPTX) | whatever the page holds | downstream of all above | all tables | 🟡 | Functionality, not a source. PPTX board-pack is Paul's priority deliverable — depends on Board Pack data landing first |

---

## Cross-cutting items

| Component | Source | Our DB | Status | Notes |
|---|---|---|---|---|
| Region selector (All/UKI/BeLux/NL) | — | `dim_region` | 🟡 | Works, but most actuals are **UNASSIGNED** — needs the region-resolution decision (dedicated SF Region field vs campaign-name parsing) before it filters meaningfully |
| Quarter pills (Q1 · Q2 · YTD) | — | `dim_date` | ✅ | **Q3/Q4 pills removed 1 Jul (temporary, reversible toggle — see scope box); YTD = Q1+Q2 (H1 2026)** |
| Campaign-name year notice | — | — | ✅ | Amber notice above every Campaign Performance table (`Channel.jsx`): year in a campaign name (e.g. "2024 …") is a launch-date label, not the data period — figures shown are the campaign's real 2026 activity only |
| "Synced just now" timestamp | ingestion | `data_quality_log.created_at` / `loaded_at` | ✅ | |
| All target columns / % of target / status colours | client | `kpi_targets` (absent) | ⛔ | Single biggest cross-cutting blocker — touches nearly every panel |

---

## What this means for simplification — recommended buckets

**Build on what's live now (Salesforce only):** Overview top-line (pipeline, leads, closed-won), Lead Conversion Funnel (after MQL-mapping fix), Pipeline by Source, Board Pack actuals. These four cover most of the executive value and need no new ingestion.

**Unblock with T-2 finish (GA4 + GSC):** Organic SEO traffic + Visitor→MQL, Website Performance KPIs. Tables exist and empty — needs the OAuth/access verification, no schema work.

**Needs T-3 ingestion before it shows anything real (spend & delivery):** every CPL/CPC/CPM/CTR/ROI/spend figure, LinkedIn campaign delivery, Paid Search entirely, Events ROI. This is the largest chunk of "🔴" and the clearest simplification target if 23 Jun is tight.

**Blocked on external parties — flag to client now:**
- `kpi_targets` (client) — unblocks all targets/status across every page
- Outreach.io API (Robin) — the entire Outreach page
- GoToWebinar attendance (API/export) — Events attendance metrics
- Salesforce region field — fixes the UNASSIGNED problem
- Influenced-margin definition + multi-touch (SF, "Q3")

**Descope candidates (no traceable requirement origin):** Net New vs Retargeting (LinkedIn), MQLs-per-page (SEO), Avg Touchpoints to Conversion (Events). Worth an explicit conversation with Margot/Paul rather than building speculatively.

**Data-quality fixes that gate trust regardless of scope:** **MQL definition** (MQL is a current-status snapshot so SQL>MQL in 2026 — needs an MQL event-date from SF, DEPENDENCIES 4) and **region resolution** (UNASSIGNED-heavy). Channel attribution + MQL converted-lead fix are **already done** (2026-06-15). These should land before the funnel/board-pack go in front of CWSI.
