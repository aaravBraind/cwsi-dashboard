-- ROLLBACK for 20261026000000_outreach_campaign_opps_and_replied_meetings.sql
-- Restores the definitions live on 26 Oct 2026 before the change (read from the database).

DROP FUNCTION IF EXISTS public.get_outreach_meetings_rule(integer, integer, text, text);
DROP VIEW IF EXISTS v_outreach_meeting_opportunities;
DROP VIEW IF EXISTS v_outreach_meetings_v2_summary;
DROP VIEW IF EXISTS v_outreach_meetings_v2;
DROP VIEW IF EXISTS v_outreach_meeting_candidates;
DROP VIEW IF EXISTS v_outreach_attributed_opps;

CREATE VIEW v_outreach_attributed_opps WITH (security_invoker = true) AS
 SELECT DISTINCT oc.opp_id, oc.created_date, oc.is_won, oc.is_closed, oc.stage_name, oc.amount_eur, oc.margin_eur,
    dd.year, dd.quarter, st.sequence_id, s.name AS sequence_name, r.region_id, r.region_code,
    COALESCE(st.active_at, st.created_at)::date AS first_touch_at,
    s.name ~* '^cwsi - sopro|^cwsi - microsoft|^cwsi secure .*outbound'::text AS is_marketing
   FROM fact_opportunity_contact oc
     JOIN outreach_prospect p ON lower(p.email) = lower(oc.contact_email)
     JOIN outreach_sequence_state st ON st.prospect_id = p.id
     JOIN outreach_sequence s ON s.id = st.sequence_id
     LEFT JOIN dim_date dd ON dd.date_id = oc.created_date
     LEFT JOIN dim_region r ON r.region_code = CASE s.region_code WHEN 'UK&I'::text THEN 'UKI'::text ELSE s.region_code END
  WHERE oc.contact_email IS NOT NULL AND oc.contact_email <> ''::text AND st.deliver_count > st.bounce_count
    AND oc.created_date >= COALESCE(st.active_at, st.created_at)::date;

CREATE VIEW v_outreach_meeting_candidates WITH (security_invoker = true) AS
 SELECT (lower(regexp_replace(regexp_replace(m.subject, '^\s*(following|re|fw|fwd|accepted|updated|invitation)\s*:\s*'::text, ''::text, 'i'::text), '\s+'::text, ' '::text, 'g'::text)) || '|'::text) || m.activity_date::text AS meeting_key,
    m.meeting_id, m.subject, m.activity_date, m.contact_email, m.region_id, st.sequence_id, s.name AS sequence_name, s.programme,
    CASE s.region_code WHEN 'UK&I'::text THEN 'UKI'::text ELSE s.region_code END AS sequence_region,
    COALESCE(mu.full_name, 'Not recorded'::text) AS seller,
    COALESCE(st.active_at, st.created_at)::date AS first_touch_at,
    st.deliver_count > st.bounce_count AS was_emailed,
    m.activity_date >= COALESCE(st.active_at, st.created_at)::date AS after_first_touch,
    st.reply_count > 0 AS person_replied,
    s.name ~* '^cwsi - sopro|^cwsi - microsoft|^cwsi secure .*outbound'::text AS is_marketing
   FROM fact_meeting m
     JOIN outreach_prospect p ON lower(p.email) = lower(m.contact_email)
     JOIN outreach_sequence_state st ON st.prospect_id = p.id
     JOIN outreach_sequence s ON s.id = st.sequence_id
     LEFT JOIN outreach_mailbox mb ON mb.id = st.mailbox_id
     LEFT JOIN outreach_user mu ON mu.id = mb.user_id
  WHERE m.contact_email IS NOT NULL AND m.contact_email <> ''::text;

CREATE VIEW v_outreach_meetings_v2 WITH (security_invoker = true) AS
 SELECT DISTINCT c.meeting_key, min(c.meeting_id) OVER (PARTITION BY c.meeting_key) AS meeting_id,
    c.subject, c.activity_date, c.contact_email, c.region_id, r.region_code, dd.year, dd.quarter,
    c.sequence_id, c.sequence_name, c.programme, c.sequence_region, c.seller, c.first_touch_at, c.person_replied, c.is_marketing
   FROM v_outreach_meeting_candidates c
     LEFT JOIN dim_region r ON r.region_id = c.region_id
     LEFT JOIN dim_date dd ON dd.date_id = c.activity_date
  WHERE c.was_emailed AND c.after_first_touch;

CREATE VIEW v_outreach_meetings_v2_summary WITH (security_invoker = true) AS
 WITH per_meeting AS (
   SELECT meeting_key, bool_or(was_emailed) AS was_emailed,
          bool_or(was_emailed AND after_first_touch) AS attributed,
          bool_or(was_emailed AND after_first_touch AND person_replied) AS attributed_replied
   FROM v_outreach_meeting_candidates WHERE is_marketing GROUP BY meeting_key)
 SELECT count(*) AS candidates,
    count(*) FILTER (WHERE NOT was_emailed) AS rejected_never_emailed,
    count(*) FILTER (WHERE was_emailed AND NOT attributed) AS rejected_before_outreach,
    count(*) FILTER (WHERE attributed) AS attributed,
    count(*) FILTER (WHERE attributed_replied) AS attributed_with_reply,
    count(*) FILTER (WHERE was_emailed) AS influenced_report_basis
   FROM per_meeting;

CREATE VIEW v_outreach_meeting_opportunities WITH (security_invoker = true) AS
 WITH attributed AS (
   SELECT DISTINCT meeting_key, meeting_id, activity_date, contact_email, sequence_id, sequence_name, seller, sequence_region, is_marketing
   FROM v_outreach_meetings_v2)
 SELECT 'direct'::text AS link_type, a.meeting_id, a.activity_date AS meeting_date, a.contact_email, a.sequence_id, a.sequence_name,
    a.seller, a.sequence_region, a.is_marketing, o.opp_id, o.opp_name, o.account_name, o.campaign_name, o.stage_name, o.is_won,
    o.is_closed, o.amount_eur, o.margin_eur, o.created_date, o.created_date - a.activity_date AS days_after_meeting
   FROM attributed a
     JOIN fact_meeting fm ON fm.meeting_id = a.meeting_id AND fm.what_type = 'Opportunity'::text
     JOIN fact_opportunity o ON o.opp_id = fm.what_id
 UNION ALL
 SELECT 'account'::text, a.meeting_id, a.activity_date, a.contact_email, a.sequence_id, a.sequence_name,
    a.seller, a.sequence_region, a.is_marketing, o.opp_id, o.opp_name, o.account_name, o.campaign_name, o.stage_name, o.is_won,
    o.is_closed, o.amount_eur, o.margin_eur, o.created_date, o.created_date - a.activity_date
   FROM attributed a
     JOIN fact_meeting fm ON fm.meeting_id = a.meeting_id AND fm.what_type = 'Account'::text
     JOIN fact_opportunity o ON o.account_id = fm.what_id
  WHERE o.created_date >= a.activity_date AND NOT (EXISTS (SELECT 1 FROM fact_meeting fm2
          WHERE fm2.meeting_id = a.meeting_id AND fm2.what_type = 'Opportunity'::text AND fm2.what_id = o.opp_id));

CREATE FUNCTION public.get_outreach_meetings_rule(p_quarter integer DEFAULT NULL::integer, p_year integer DEFAULT 2026, p_region text DEFAULT NULL::text, p_workstream text DEFAULT NULL::text)
 RETURNS TABLE(candidates bigint, rejected_never_emailed bigint, rejected_before_outreach bigint, attributed bigint, attributed_with_reply bigint, influenced_report_basis bigint)
 LANGUAGE sql STABLE SET search_path TO 'public', 'pg_temp'
AS $function$
  WITH scoped AS (
    SELECT c.* FROM public.v_outreach_meeting_candidates c
    JOIN public.dim_date d ON d.date_id = c.activity_date
    LEFT JOIN public.dim_region r ON r.region_id = c.region_id
    WHERE c.is_marketing AND d.year = p_year
      AND (p_quarter IS NULL OR d.quarter = p_quarter)
      AND (p_region IS NULL OR r.region_code = p_region)
      AND (p_workstream IS NULL OR c.sequence_name ~* CASE p_workstream
             WHEN 'Historic Data Reactivation' THEN '^cwsi secure .*outbound'
             WHEN 'Outbound Prospecting · SoPro' THEN '^cwsi - sopro'
             WHEN 'Outbound Prospecting · Microsoft TUM' THEN '^cwsi - microsoft'
             ELSE '$^' END)
  ), per_meeting AS (
    SELECT meeting_key, bool_or(was_emailed) AS was_emailed,
           bool_or(was_emailed AND after_first_touch) AS attributed,
           bool_or(was_emailed AND after_first_touch AND person_replied) AS attributed_replied
    FROM scoped GROUP BY 1)
  SELECT count(*), count(*) FILTER (WHERE NOT was_emailed), count(*) FILTER (WHERE was_emailed AND NOT attributed),
         count(*) FILTER (WHERE attributed), count(*) FILTER (WHERE attributed_replied), count(*) FILTER (WHERE was_emailed)
  FROM per_meeting;
$function$;

REVOKE ALL ON v_outreach_attributed_opps, v_outreach_meeting_candidates, v_outreach_meetings_v2,
  v_outreach_meetings_v2_summary, v_outreach_meeting_opportunities FROM anon;
GRANT SELECT ON v_outreach_attributed_opps, v_outreach_meeting_candidates, v_outreach_meetings_v2,
  v_outreach_meetings_v2_summary, v_outreach_meeting_opportunities TO authenticated;
REVOKE ALL ON FUNCTION public.get_outreach_meetings_rule(integer, integer, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_outreach_meetings_rule(integer, integer, text, text) TO authenticated, service_role;
