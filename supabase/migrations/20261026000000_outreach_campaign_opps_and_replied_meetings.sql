-- Outreach attribution, rebuilt on the client's own rules (Margot, call 23 Oct 2026).
--
-- "30 prospects engaged would have resulted in 13 opportunities … that's just impossible."
-- "It just shows you all of the meetings that have been booked, regardless of whether they have
--  come through Outreach or not … if we look at the meeting titles, that could have never been an
--  Outreach meeting."
--
-- Both complaints were right. Existing-customer contacts were loaded into the Secure X Outbound
-- sequences on 13 May, so ANY later deal or meeting with them was credited to Outreach: the
-- 20 Sep rule only asked that the person had been emailed and that the deal/meeting came after the
-- first email. Her "13" was Q3 Secure Operations under that rule exactly.
--
-- OPPORTUNITIES — the basis she chose on 20 Aug ("the specific campaign that generated the
-- opportunity, which Salesforce records at the campaign level"): a deal counts for Outreach when
-- its Salesforce primary campaign is one of the dedicated Outreach workflow campaigns. Measured
-- 26 Oct: 65 deals in 2026 under the old rule → 2 (both closed lost, created 12 Jun).
--
-- MEETINGS — a meeting counts only when the person (1) was sent a sequence email, (2) replied to
-- the outreach, (3) met on or after the first email and no later than 90 days after replying, and
-- (4) had no meeting with CWSI before the outreach began (an existing relationship the outreach
-- did not create). Outreach stamps replied_at when a prospect replies to ANY email — including a
-- seller's ordinary one-to-one mail — and finishes the sequence, so a reply date on someone who was
-- never sent a sequence email is not a reply to the outreach.
--
-- Rollback: 20261026000000_outreach_campaign_opps_and_replied_meetings.ROLLBACK.sql

-- 1. Opportunities -----------------------------------------------------------------------------
DROP VIEW IF EXISTS v_outreach_attributed_opps;

CREATE VIEW v_outreach_attributed_opps WITH (security_invoker = true) AS
WITH linked AS (
  SELECT o.*,
         COALESCE(dc.campaign_name, o.campaign_name) AS sf_campaign_name
  FROM fact_opportunity o
  LEFT JOIN dim_campaign dc ON dc.campaign_key = o.campaign_key AND dc.is_current
)
SELECT
    l.opp_id,
    l.opp_name,
    l.account_name,
    l.campaign_key,
    l.sf_campaign_name AS campaign_name,
    CASE
      WHEN l.sf_campaign_name ~* '^2026 - outreach secure .*workflow'     THEN 'Historic Data Reactivation'
      WHEN l.sf_campaign_name ~* '^2026 - outreach sopro workflow'         THEN 'Outbound Prospecting · SoPro'
      WHEN l.sf_campaign_name ~* '^2026 - outreach microsoft tum workflow' THEN 'Outbound Prospecting · Microsoft TUM'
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
    -- compatibility for app builds older than 26 Oct 2026 (they select these); not used by current code
    NULL::text AS sequence_id,
    l.sf_campaign_name AS sequence_name,
    true AS is_marketing
FROM linked l
  LEFT JOIN dim_date dd   ON dd.date_id = l.created_date
  LEFT JOIN dim_region r  ON r.region_code = l.region_code
WHERE l.sf_campaign_name ~* '^2026 - outreach (secure .*|sopro|microsoft tum) workflow';

COMMENT ON VIEW v_outreach_attributed_opps IS
  'Opportunities whose Salesforce primary campaign is one of the dedicated Outreach workflow '
  'campaigns (client basis, 20 Aug 2026; applied 26 Oct 2026), tagged with the marketing workstream.';

REVOKE ALL ON v_outreach_attributed_opps FROM anon;
GRANT SELECT ON v_outreach_attributed_opps TO authenticated;

-- 2. Meeting candidates: same leading columns, four new ones appended ---------------------------
CREATE OR REPLACE VIEW v_outreach_meeting_candidates WITH (security_invoker = true) AS
WITH first_meeting AS (
  SELECT lower(contact_email) AS email, min(activity_date) AS first_meeting_at
  FROM fact_meeting
  WHERE contact_email IS NOT NULL AND contact_email <> ''
  GROUP BY 1
)
SELECT (lower(regexp_replace(regexp_replace(m.subject, '^\s*(following|re|fw|fwd|accepted|updated|invitation)\s*:\s*'::text, ''::text, 'i'::text), '\s+'::text, ' '::text, 'g'::text)) || '|'::text) || m.activity_date::text AS meeting_key,
    m.meeting_id,
    m.subject,
    m.activity_date,
    m.contact_email,
    m.region_id,
    st.sequence_id,
    s.name AS sequence_name,
    s.programme,
        CASE s.region_code
            WHEN 'UK&I'::text THEN 'UKI'::text
            ELSE s.region_code
        END AS sequence_region,
    COALESCE(mu.full_name, 'Not recorded'::text) AS seller,
    COALESCE(st.active_at, st.created_at)::date AS first_touch_at,
    st.deliver_count > st.bounce_count AS was_emailed,
    m.activity_date >= COALESCE(st.active_at, st.created_at)::date AS after_first_touch,
    st.reply_count > 0 AS person_replied,
    s.name ~* '^cwsi - sopro|^cwsi - microsoft|^cwsi secure .*outbound'::text AS is_marketing,
    -- new 26 Oct 2026
    st.replied_at,
    (st.reply_count > 0
      OR (st.replied_at IS NOT NULL
          AND st.deliver_count > st.bounce_count
          AND st.replied_at::date >= COALESCE(st.active_at, st.created_at)::date)) AS replied_to_outreach,
    COALESCE(m.activity_date <= st.replied_at::date + 90, false) AS within_reply_window,
    COALESCE(fm.first_meeting_at < COALESCE(st.active_at, st.created_at)::date, false) AS existing_relationship
   FROM fact_meeting m
     JOIN outreach_prospect p ON lower(p.email) = lower(m.contact_email)
     JOIN outreach_sequence_state st ON st.prospect_id = p.id
     JOIN outreach_sequence s ON s.id = st.sequence_id
     LEFT JOIN outreach_mailbox mb ON mb.id = st.mailbox_id
     LEFT JOIN outreach_user mu ON mu.id = mb.user_id
     LEFT JOIN first_meeting fm ON fm.email = lower(m.contact_email)
  WHERE m.contact_email IS NOT NULL AND m.contact_email <> ''::text;

-- 3. Attributed meetings: all four conditions ---------------------------------------------------
CREATE OR REPLACE VIEW v_outreach_meetings_v2 WITH (security_invoker = true) AS
 SELECT DISTINCT c.meeting_key,
    min(c.meeting_id) OVER (PARTITION BY c.meeting_key) AS meeting_id,
    c.subject,
    c.activity_date,
    c.contact_email,
    c.region_id,
    r.region_code,
    dd.year,
    dd.quarter,
    c.sequence_id,
    c.sequence_name,
    c.programme,
    c.sequence_region,
    c.seller,
    c.first_touch_at,
    c.person_replied,
    c.is_marketing
   FROM v_outreach_meeting_candidates c
     LEFT JOIN dim_region r ON r.region_id = c.region_id
     LEFT JOIN dim_date dd ON dd.date_id = c.activity_date
  WHERE c.was_emailed
    AND c.after_first_touch
    AND c.replied_to_outreach
    AND c.within_reply_window
    AND NOT c.existing_relationship;

-- 4. The rule's working, step by step (each meeting lands in exactly one bucket) ----------------
DROP VIEW IF EXISTS v_outreach_meetings_v2_summary;
DROP FUNCTION IF EXISTS public.get_outreach_meetings_rule(integer, integer, text, text);

CREATE FUNCTION public.get_outreach_meetings_rule(
  p_quarter integer DEFAULT NULL, p_year integer DEFAULT 2026,
  p_region text DEFAULT NULL, p_workstream text DEFAULT NULL)
RETURNS TABLE(candidates bigint, rejected_never_emailed bigint, rejected_before_outreach bigint,
              rejected_no_reply bigint, rejected_outside_window bigint, rejected_existing_relationship bigint,
              attributed bigint, influenced_report_basis bigint)
LANGUAGE sql STABLE
SET search_path TO 'public', 'pg_temp'
AS $function$
  WITH scoped AS (
    SELECT c.*
    FROM public.v_outreach_meeting_candidates c
    JOIN public.dim_date d ON d.date_id = c.activity_date
    LEFT JOIN public.dim_region r ON r.region_id = c.region_id
    WHERE c.is_marketing
      AND d.year = p_year
      AND (p_quarter IS NULL OR d.quarter = p_quarter)
      AND (p_region IS NULL OR r.region_code = p_region)
      AND (p_workstream IS NULL OR c.sequence_name ~* CASE p_workstream
             WHEN 'Historic Data Reactivation'           THEN '^cwsi secure .*outbound'
             WHEN 'Outbound Prospecting · SoPro'         THEN '^cwsi - sopro'
             WHEN 'Outbound Prospecting · Microsoft TUM' THEN '^cwsi - microsoft'
             ELSE '$^'
           END)
  ), per_meeting AS (
    -- cumulative: a meeting passes a step if ANY of its sequence rows passes it and every earlier one
    SELECT meeting_key,
           bool_or(was_emailed) AS s1,
           bool_or(was_emailed AND after_first_touch) AS s2,
           bool_or(was_emailed AND after_first_touch AND replied_to_outreach) AS s3,
           bool_or(was_emailed AND after_first_touch AND replied_to_outreach AND within_reply_window) AS s4,
           bool_or(was_emailed AND after_first_touch AND replied_to_outreach AND within_reply_window
                   AND NOT existing_relationship) AS s5
    FROM scoped GROUP BY 1
  )
  SELECT count(*),
         count(*) FILTER (WHERE NOT s1),
         count(*) FILTER (WHERE s1 AND NOT s2),
         count(*) FILTER (WHERE s2 AND NOT s3),
         count(*) FILTER (WHERE s3 AND NOT s4),
         count(*) FILTER (WHERE s4 AND NOT s5),
         count(*) FILTER (WHERE s5),
         count(*) FILTER (WHERE s1)
  FROM per_meeting;
$function$;

REVOKE ALL ON FUNCTION public.get_outreach_meetings_rule(integer, integer, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_outreach_meetings_rule(integer, integer, text, text) TO authenticated, service_role;
