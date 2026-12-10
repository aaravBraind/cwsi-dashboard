-- lemlist: CWSI's new outbound email tool (replaces Outreach.io from Dec 2026).
--
-- Kept in its OWN tables, never mixed into the Outreach ones: Outreach history (to 1 Dec 2026)
-- stays as it is, and the dashboard shows the two side by side, not summed.
-- Filled daily by the n8n workflow "lemlist_ingest" (credential "lemlist CWSI - dashboard",
-- read-only calls only). Only campaigns whose name starts with "CWSI " are loaded (skips staff
-- drafts and tests).
--
-- Grain:
--   lemlist_campaign             one row per campaign: name, status, language + lifetime counters
--   fact_lemlist_campaign_daily  per campaign per day (lemlist stats for that day's date range)
--   fact_lemlist_step_daily      per campaign per sequence step per day
--   lemlist_lead                 who is in which campaign: lemlist contact id, state, Salesforce id.
--                                Deliberately NO email address or name (not needed on screen).
-- Opens/clicks are stored but are 0 by design: CWSI has open/click tracking off.
-- Region: lemlist gives none (campaign names carry language, not region) -> not split yet.

create table if not exists public.lemlist_campaign (
  campaign_id        text primary key,               -- cam_…
  campaign_name      text not null,
  status             text,                           -- running | paused | draft | ended | archived | errors
  language           text,                           -- EN | NL, from the name suffix
  created_at         timestamptz,
  leads              integer not null default 0,     -- lifetime counters (stats range = created_at .. now)
  leads_launched     integer not null default 0,
  leads_reached      integer not null default 0,
  leads_replied      integer not null default 0,
  leads_interested   integer not null default 0,
  leads_unsubscribed integer not null default 0,
  emails_sent        integer not null default 0,
  emails_delivered   integer not null default 0,
  emails_bounced     integer not null default 0,
  emails_replied     integer not null default 0,
  emails_opened      integer not null default 0,
  emails_clicked     integer not null default 0,
  meetings_booked    integer not null default 0,
  loaded_at          timestamptz not null default now()
);

create table if not exists public.fact_lemlist_campaign_daily (
  activity_date      date not null,
  campaign_id        text not null,
  leads_launched     integer not null default 0,
  leads_reached      integer not null default 0,
  leads_replied      integer not null default 0,
  leads_interested   integer not null default 0,
  leads_unsubscribed integer not null default 0,
  emails_sent        integer not null default 0,
  emails_delivered   integer not null default 0,
  emails_bounced     integer not null default 0,
  emails_replied     integer not null default 0,
  emails_opened      integer not null default 0,
  emails_clicked     integer not null default 0,
  meetings_booked    integer not null default 0,
  loaded_at          timestamptz not null default now(),
  primary key (activity_date, campaign_id)
);

create table if not exists public.fact_lemlist_step_daily (
  activity_date  date not null,
  campaign_id    text not null,
  step_index     integer not null,                  -- 1-based position in the sequence
  task_type      text,                              -- email | manual (LinkedIn task) | linkedinInvite | …
  sent           integer not null default 0,
  delivered      integer not null default 0,
  not_delivered  integer not null default 0,
  opened         integer not null default 0,
  clicked        integer not null default 0,
  replied        integer not null default 0,
  bounced        integer not null default 0,
  unsubscribed   integer not null default 0,
  loaded_at      timestamptz not null default now(),
  primary key (activity_date, campaign_id, step_index)
);

create table if not exists public.lemlist_lead (
  campaign_id    text not null,
  contact_id     text not null,                     -- ctc_… (same person across campaigns)
  last_state     text,                              -- contacted | emailsReplied | emailsBounced | interested …
  salesforce_id  text,                              -- Lead/Contact id once synced
  company_domain text,
  loaded_at      timestamptz not null default now(),
  primary key (campaign_id, contact_id)
);

-- Same access as every other dashboard table: RLS on, signed-in users read, nobody else.
do $$
declare t text;
begin
  foreach t in array array['lemlist_campaign','fact_lemlist_campaign_daily','fact_lemlist_step_daily','lemlist_lead'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated, public', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists authenticated_read on public.%I', t);
    execute format('create policy authenticated_read on public.%I for select to authenticated using (true)', t);
  end loop;
end $$;

-- Data freshness panel: add lemlist alongside the (now historic) Outreach rows.
create or replace view public.v_data_freshness
with (security_invoker = true) as
 SELECT 'Salesforce — campaigns, funnel & pipeline'::text AS source, 1 AS sort_order,
    max(fact_channel_daily.loaded_at) AS last_refreshed, max(fact_channel_daily.activity_date) AS latest_activity, count(*) AS rows
   FROM fact_channel_daily
UNION ALL
 SELECT 'Salesforce — opportunities'::text, 2, max(fact_opportunity.loaded_at), max(fact_opportunity.created_date), count(*)
   FROM fact_opportunity
UNION ALL
 SELECT 'Salesforce — meetings'::text, 3, max(fact_meeting_daily.loaded_at), max(fact_meeting_daily.activity_date), count(*)
   FROM fact_meeting_daily
UNION ALL
 SELECT 'Salesforce — renewals'::text, 4, max(fact_renewal_daily.loaded_at), max(fact_renewal_daily.activity_date), count(*)
   FROM fact_renewal_daily
UNION ALL
 SELECT 'Outreach.io — sequences (to 1 Dec 2026)'::text, 5, max(fact_outreach_sequence_daily.loaded_at), max(fact_outreach_sequence_daily.activity_date), count(*)
   FROM fact_outreach_sequence_daily
UNION ALL
 SELECT 'Outreach.io — cadence steps (to 1 Dec 2026)'::text, 6, max(fact_outreach_step_daily.loaded_at), max(fact_outreach_step_daily.activity_date), count(*)
   FROM fact_outreach_step_daily
UNION ALL
 SELECT 'lemlist — outbound campaigns'::text, 6, max(lemlist_campaign.loaded_at), (SELECT max(activity_date) FROM fact_lemlist_campaign_daily), count(*)
   FROM lemlist_campaign
UNION ALL
 SELECT 'Website analytics (GA4)'::text, 7, max(fact_web_daily.loaded_at), max(fact_web_daily.activity_date), count(*)
   FROM fact_web_daily
UNION ALL
 SELECT 'Search Console — organic search'::text, 8, max(fact_seo_daily.loaded_at), max(fact_seo_daily.activity_date), count(*)
   FROM fact_seo_daily
UNION ALL
 SELECT 'Webinar attendance (GoToWebinar)'::text, 9, max(fact_event_daily.loaded_at), max(fact_event_daily.activity_date), count(*)
   FROM fact_event_daily
UNION ALL
 SELECT 'Marketing budget & spend'::text, 10, max(fact_marketing_spend.loaded_at), NULL::date, count(*)
   FROM fact_marketing_spend;
