# CWSI Dashboard — Dependencies & Blockers

**Owner:** BrainD (Aarav) · **Target:** 2026-06-23 · **Updated:** 2026-06-24
**Companion docs:** `PROGRESS.md` · `WORKFLOWS.md` · `SALESFORCE_TODO.md` · `KPI_REGISTER.md` · `CWSI_Dashboard_DataSource_Mapping.md`

---

## TL;DR — where we stand

**Everything we can build from the data we have is built and live.** What's left falls into three buckets:
1. **Client decisions** (targets, definitions) — needed for the board pack's "vs target" story.
2. **Client data/fields** (spend mapping, a couple of Salesforce fields) — needed to fill specific metrics.
3. **A few things that are genuinely impossible** here (no source exists) — documented so we stop chasing them.

**Legend:** 🟢 live · 🟡 partial/workaround live · ⛔ waiting on client · 🔴 no source exists (can't build)

---

## ✅ LIVE on the dashboard (real data, no dependency)

- **Funnel** — Leads → MQL → SQL → Opportunities → Closed-Won, with influenced margin *(verified live 22 Jun: 5,450 leads / 275 MQL / 156 SQL / 60 opps / 24 closed-won £263.6k / £633.6k pipeline / £239.6k margin, YTD 2026)*
- **Retained Contracts** — renewals + expansion (Upsell/Cross-Sell) *(verified live 22 Jun: 180 won Renewals YTD / 73 Q2; Upsell 228/102, Cross-Sell 39/18 reported separately)*
- **KPI Tracker** — computed R/A/G + %-of-target per KPI (quarter-scoped); **targets are editable in-dashboard** (`kpi_targets` table). Actuals are live/real; targets are provisional placeholders until the client enters real numbers. *(Placeholder values + swap mechanics: `DASHBOARD_VS_MOCKUP.md` / `KPI_REGISTER.md`. Build detail: `PROGRESS.md`.)*
- **Pipeline** — by source/channel + **stage distribution** (open pipeline by stage)
- **Events** — webinar registrations + **attendance** (GoToWebinar, matched to the SF campaign) + per-event-type MQL rate (Webinar / In-person / Seminar) + per-campaign drill-down
- **Email** — sends (volume)
- **Organic SEO** — GA4 traffic + Search Console clicks/impressions/keywords + Visitor→MQL
- **LinkedIn Paid** — GBP delivery snapshot + funnel
- **Outreach.io** — engagement snapshot, funnel, region × pillar grid, per-step
- **Marketing budget** — EUR actuals (net of corrections), by line/region
- **Total sales meetings** — SF Events (data live; see the meetings note below)

---

## ⏳ What we're waiting on — by owner

### 🔴 Paul + Claire (decisions) — biggest unblock for the board pack
| Need | Why it matters | Status |
|---|---|---|
| **Full KPI target register** (per-quarter + FY values; green/amber/red bands) | Every "% of target", gap-to-close, traffic-light colour and the board-pack vs-target story needs it. **⚠️ STILL REQUIRED FROM PAUL + CLAIRE** — the dashboard runs on placeholder targets *for now* so it functions, but those are **not** real numbers. **Now self-serve:** they can enter the real per-quarter + FY values **directly in the KPI Tracker** (editable `kpi_targets` table, no code change) — until they do, every target/light/gap stays provisional. Custom R/A/G bands (vs the default 95/80%) would still need a small build. | ⛔ still needed (now client data-entry) |
| **Retained Contracts — confirm boundary + scope** (KPI is **live** on Overview + register) | **(a)** boundary: Renewal-only (default) vs + Upsell + Cross-Sell — reversible 1-liner. **(b)** ⭐ scope: `v_retention` is account-based, so it's the **whole renewal book** (**180 won YTD / 73 Q2**, verified 22 Jun), not marketing-influenced. Placeholder target has been **re-scaled to whole-book (~370 FY)** to match, but flips to **~3** if Paul scopes it to marketing-influenced. Scope sets the target scale. | ⛔ (confirm only) |
| **Influenced-margin basis** | Confirm `Amount − Vendor_Cost_Price` is the agreed basis. | ⛔ (confirm only) |
| **Planned marketing budget (EUR)** | Actuals live (€98.8k net); budget-vs-actual needs the *planned* figure. | ⛔ |
| **Board-pack scope** | OK to ship T-7 with still-blocked metrics shown as "pending"? | ⛔ |

### 🔴 Margot / CWSI (data + Salesforce fields)
| Need | Why it matters | Status |
|---|---|---|
| **Spend sheet mapped to channel/campaign** | Unblocks **every** CPL / CPC / CPM / ROI figure. Today only LinkedIn has spend; `fact_marketing_spend` is budget-line grained, not channel-attributable. | ⛔ |
| **Pillar field/rule on campaigns** | Splits SF channels by practice area (Secure AI/Data/Endpoints/Identity/Operations). No such field exists; campaign-name parsing is unreliable. | ⛔ |
| **In-person attendance field** | Webinar attendance is live (GoToWebinar); **in-person events have no "Attended" field** in SF. Need a field + population (manual for in-person). In-person *registrations* are available, attendance is not. | ⛔ |
| **Owned-vs-Earned event tag** | For the mockup's 3-way event split (CWSI-run vs sponsored/partner). No SF field; **can't reliably infer from names** (~75% ambiguous — board-risky). For now we ship the accurate Webinar/In-person/Seminar split. Needs 1 picklist value per event campaign. | ⛔ |
| **"Others" pillar bucket** | 77/211 Outreach sequences have no pillar (ad-hoc) → shown as "Others". Confirm acceptable. | ⛔ |
| **LinkedIn Net New vs Retargeting tag** | The mockup's LinkedIn page splits delivery + funnel into **Net New Audience** vs **Retargeting** (two metric panels + a side-by-side comparison) and offers **Audience** / **Campaign-type** (Thought Leadership / Lead Gen / Event Promo) filters. **No source carries this** — the manual Floro/Fluoro LinkedIn CSV has no audience/objective field, and SF has none either, so the split, the filters, and the per-campaign Type/Status columns can't be built. Needs CWSI to **tag each LinkedIn campaign by audience** (net-new vs retargeting) at source. **Flagged as a descope candidate** in `CWSI_Dashboard_DataSource_Mapping.md` (no traceable requirement origin) — either CWSI starts tagging, or we formally drop it. Everything else on the LinkedIn page (spend/impr/clicks/CTR/CPC/CPM/CPL/ROI + SF funnel) is **live**. | 🔴 (tag at source) / descope |

### 🔴 Robin / Outreach (the meetings KPI)
| Need | Why it matters | Status |
|---|---|---|
| **A source for Outreach-generated meetings** | This is the **only** source for Paul's **100-meeting Q2 KPI** (it's outbound-generated, not all SF meetings). **There is no `/meetings` endpoint** on this Outreach plan. Sequence-stats and tasks carry no meeting metric. Next probe: do `/stages`, `/taskDispositions`, `/taskPurposes` have a "Meeting Booked" value we can count? If not → unsourceable from Outreach. | 🔴 investigating |

### 🟡 SF admin (optional)
| Need | Why it matters | Status |
|---|---|---|
| **Enable Lead Status history** | Gives a true "became MQL" date going forward. Until then the funnel uses the "reached MQL or beyond" proxy (live, works). | 🟡 optional |

### Us (BrainD) — remaining dev, not client-blocked
| Item | Status |
|---|---|
| ~~Repoint **Overview tiles + board pack** at `kpi_targets`~~ | 🟢 done 22 Jun — both now read the table (code defaults as fallback); a target edit invalidates both queries → propagates everywhere |
| T-7 board pack — figures + trace-to-data validator built; n8n→Claude workflow hardened + **verified live end-to-end (22 Jun)**; **switched to OpenAI `gpt-6-sol` 7 Dec** (credential `cwsi-prod-openai`) and re-verified: HTTP 200 in ~18s, app validator ok. Workflow active, credential works, validator runs in-app. | 🟢 done (targets provisional) |
| Per-channel spend join (CPL/ROI) — waits on Margot's spend mapping | 🔴 (data-blocked) |
| Delete the stale n8n stub workflow (`rtigmdeHcI6NAjRQ`) | 🟡 hygiene |
| **T-8 export** — one-click CSV/PDF/PPTX with a per-export region+quarter dialog; KPI register + pipeline + board-pack; lazy-loaded. Board pack: **Branded PDF** = HTML→browser print engine (Chromium, fully client-side — Gotenberg dropped 29 Jul), **PPTX** = Gamma deck (`textMode:preserve`, async start/poll). Google-Slides deck retired (24 Jun). KPI/Pipeline still on jsPDF/pptxgenjs. | 🟢 done 22 Jun; board PPTX→Gamma 24 Jun (**pending:** set `GAMMA_API_KEY` + `VITE_GAMMA_WEBHOOK_URL`, verify live) |
| T-9 QA / T-10 handover | ⬜ not started |

*Recently shipped (no longer blocking; build detail in `PROGRESS.md` / `TICKET_TRACKING.md`): placeholder targets wired into KPI Tracker + Overview (quarter-aware), the editable `kpi_targets` table, the webinar attendance row, and the `queries.js` NUL-byte cleanup.*

---

## 🔴 Genuinely impossible here (no source exists — stop chasing)

These can't be built no matter what we do on our side — the data doesn't exist in the connected systems:

- ~~**Email open rate / CTR / unsubscribe / Reader→MQL**~~ — **REMOVED from this list 6 Aug 2026.** Still true that this SF org has **no Account Engagement objects and no `ListEmail`**, so only email *sends* come from Salesforce — but the **Account Engagement API itself is reachable** with our existing credential (probe green), so the data does exist in a connected system. Now a build task on us (OPEN_ITEMS B1a → C1), not a dependency.
- **Organic-social engagement + follower growth** — we only have LinkedIn *paid*; no organic-social feed. *(Organic-social **sessions** are now live — GA4 `channel_group` = Organic Social, 256 YTD '26; only engagement + followers remain blocked.)*
- **Outreach meetings** — if `/stages` / dispositions have no meeting value (see above), there's no Outreach source at all → Paul redefines, or accepts the SF all-meetings total (239) as a proxy.

---

## 📌 The meetings situation (the one that keeps coming up)

- Paul's **"100 meetings"** = **Outreach-sequence-generated** meetings (24 Apr call) — an *outbound* number, not all sales meetings.
- We built **total sales meetings** from SF (`fact_meeting_daily`, 239/2026) — real, but it's *all* meetings, not the outbound subset, so it can't be scored against the 100 target.
- Salesforce **can't isolate** outbound meetings (no source field on `Event`).
- Outreach has **no `/meetings` endpoint** on this plan; sequence-stats/tasks carry no meeting metric.
- **So:** the 100-meeting KPI's only hope is an Outreach **stage/disposition** named like "Meeting Booked" we can count. If that doesn't exist, it's a Paul decision (proxy with the SF total, or redefine the KPI).

---

## Reference: how Region & Pillar are derived

**Region** (UKI = UK & Ireland · BeLux = Belgium + Luxembourg · NL = Netherlands · UNASSIGNED = triage):
| Source | From | Coverage |
|---|---|---|
| SF leads/MQL | `Lead.Lead_Region__c` (fallback Country) | ~96% |
| SF opps/SQL/pipeline | `Account.Region__c` (fallback BillingCountry) | ~99.6% |
| GA4 | `countryId` | good for subdomains; main domain skews UNASSIGNED |
| Search Console | GSC country | clean |
| LinkedIn / Budget / Outreach / Events | name-parsed | mostly UNASSIGNED / best-effort |

**Pillar** (Secure AI / Data / Endpoints / Identity / Operations):
- ✅ **Outreach** is the only populated pillar source (sequence→pillar map; 77/211 "Others").
- ⛔ **Salesforce** — not derivable from `Campaign.Type`; `pillar_id` NULL on all SF rows. Needs the CWSI pillar field/rule above.
- 🔴 GA4 / GSC / LinkedIn / Events — no pillar at source.

---

## Guardrails (how we keep it honest)
- Currencies never summed raw (GBP vs EUR; pinned ECB rate, labelled).
- Snapshots ≠ trends (LinkedIn, Outreach are lifetime snapshots with an "as of" date).
- No fabricated numbers — missing sources show "pending"/"n/a", never a fake zero.
- Placeholder **targets** are allowed (to build the board pack) but always flagged provisional; **actuals are never faked**.

---

## Background: why a warehouse, not live source-fetching (decided 2026-06-16)

The dashboard reads a **warehouse** (`sources → n8n → Supabase → dashboard`), not live per-page-load API calls. This is what the Vision Document scoped ("one unified, region-tagged store, refreshed daily; sources stay systems of record"). Short version of why:

1. **Half the channels have no live API** — LinkedIn (manual CSV), spend (spreadsheet), GoToWebinar (export), in-person (no field). Only a store can unify manual + spreadsheet + API sources.
2. **Trace-to-data** — the board pack must reproduce the same number next week; a warehouse row is fixed, a live query drifts.
3. **One blended number** — joining SF + LinkedIn + Outreach + GA4 + GSC + spend only works co-located.
4. **Never disagree with Salesforce** — one load captures every funnel stage at the same instant, so the funnel reconciles.
5. **Reliability** — ~96 SF calls/day flat, vs thousands that spike exactly on board day (and SF enforces a daily API cap).

*If the goal is fresher data or dropping n8n:* use a scheduled Supabase job (pg_cron + edge function) that still **writes to the store** — keep ELT-into-warehouse, never read-through to the source.
