-- Outreach attribution recognises each YEAR's Outreach campaigns (year picker, 10 Dec 2026).
--
-- Both views matched Salesforce campaigns named "2026 - Outreach …" only, so CWSI's
-- "2027 - Outreach … Workflow" campaigns would never be credited. The year prefix is now
-- any 20xx. The app already scopes every read by the opportunity's / row's own date, so
-- widening the name match cannot mix years on screen.
--
-- security_invoker stays on (RLS hardening, 21 Sep 2026) — restated explicitly.

create or replace view public.v_outreach_attributed_opps
with (security_invoker = true) as
 WITH linked AS (
         SELECT o.opp_id, o.campaign_key, o.channel_name, o.campaign_type, o.region_code,
            o.created_date, o.close_date, o.is_won, o.is_closed, o.stage_name, o.amount_eur,
            o.loaded_at, o.opp_name, o.account_name, o.campaign_name, o.margin_eur, o.account_id,
            COALESCE(dc.campaign_name, o.campaign_name) AS sf_campaign_name
           FROM fact_opportunity o
             LEFT JOIN dim_campaign dc ON dc.campaign_key = o.campaign_key AND dc.is_current
        )
 SELECT l.opp_id,
    l.opp_name,
    l.account_name,
    l.campaign_key,
    l.sf_campaign_name AS campaign_name,
        CASE
            WHEN l.sf_campaign_name ~* '^20[0-9]{2} - outreach secure .*workflow'::text THEN 'Historic Data Reactivation'::text
            WHEN l.sf_campaign_name ~* '^20[0-9]{2} - outreach sopro workflow'::text THEN 'Outbound Prospecting · SoPro'::text
            WHEN l.sf_campaign_name ~* '^20[0-9]{2} - outreach microsoft tum workflow'::text THEN 'Outbound Prospecting · Microsoft TUM'::text
            ELSE NULL::text
        END AS workstream,
    l.created_date,
    l.is_won,
    l.is_closed,
    l.stage_name,
    l.amount_eur,
    l.margin_eur,
    dd.year,
    dd.quarter,
    r.region_id,
    l.region_code,
    NULL::text AS sequence_id,
    l.sf_campaign_name AS sequence_name,
    true AS is_marketing
   FROM linked l
     LEFT JOIN dim_date dd ON dd.date_id = l.created_date
     LEFT JOIN dim_region r ON r.region_code = l.region_code
  WHERE l.sf_campaign_name ~* '^20[0-9]{2} - outreach (secure .*|sopro|microsoft tum) workflow'::text;

create or replace view public.v_outreach_pipeline
with (security_invoker = true) as
 SELECT f.activity_date,
    f.region_id,
    r.region_code,
    f.pillar_id,
    p.pillar_name,
    dc.campaign_key,
    dc.campaign_name,
    f.leads,
    f.mql_count,
    f.sql_count,
    f.pipeline_value,
    f.closed_won_value
   FROM fact_channel_daily f
     JOIN dim_campaign dc ON dc.campaign_key = f.campaign_key
     LEFT JOIN dim_region r ON r.region_id = f.region_id
     LEFT JOIN dim_practice_pillar p ON p.pillar_id = f.pillar_id
  WHERE f.source = 'salesforce'::text AND dc.campaign_name ~* '^20[0-9]{2} - outreach'::text;
