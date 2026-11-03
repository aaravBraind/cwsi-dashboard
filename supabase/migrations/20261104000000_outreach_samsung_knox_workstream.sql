-- Samsung Knox becomes the FOURTH marketing workstream on the Outreach page (4 Nov 2026).
--
-- The page counts a sequence only if its name matches one of the marketing workstreams. Until now
-- that was three (Historic Data Reactivation / SoPro / Microsoft TUM), so "CWSI - Samsung Knox UKI"
-- (created 30 Oct, 330 people) was classed "Other" and left out of every Outreach figure.
--
-- The same name rule is repeated in four database objects; each gets "^cwsi - samsung knox" added,
-- and the meetings function learns the new workstream label. Nothing else in the definitions changes.
-- The app-side rule lives in src/data/queries.js (outreachWorkstream / OUTREACH_OUTBOUND_RE) and
-- must stay in step with this.
--
-- No Salesforce campaign exists for Knox yet ("2026 - Outreach ... Workflow"), so
-- v_outreach_attributed_opps is untouched: Knox shows no opportunities until one is created.

CREATE OR REPLACE VIEW public.v_outreach_attributed_meetings WITH (security_invoker = true) AS
 SELECT m.meeting_id,
    m.subject,
    m.activity_date,
    m.who_id,
    m.contact_email,
    m.region_id,
    r.region_code,
    dd.year,
    dd.quarter,
    p.sequence_id,
    p.sequence_name,
    (p.sequence_name ~* '^cwsi - sopro|^cwsi - microsoft|^cwsi secure .*outbound|^cwsi - samsung knox'::text) AS is_marketing,
    p.state AS prospect_state
   FROM (((fact_meeting m
     JOIN fact_outreach_prospect p ON ((lower(p.email) = lower(m.contact_email))))
     LEFT JOIN dim_region r ON ((r.region_id = m.region_id)))
     LEFT JOIN dim_date dd ON ((dd.date_id = m.activity_date)))
  WHERE ((m.contact_email IS NOT NULL) AND (m.contact_email <> ''::text) AND (p.state <> ALL (ARRAY['pending'::text, 'failed'::text, 'bounced'::text])));

CREATE OR REPLACE VIEW public.v_outreach_meeting_candidates WITH (security_invoker = true) AS
 WITH first_meeting AS (
         SELECT lower(fact_meeting.contact_email) AS email,
            min(fact_meeting.activity_date) AS first_meeting_at
           FROM fact_meeting
          WHERE ((fact_meeting.contact_email IS NOT NULL) AND (fact_meeting.contact_email <> ''::text))
          GROUP BY (lower(fact_meeting.contact_email))
        )
 SELECT ((lower(regexp_replace(regexp_replace(m.subject, '^\s*(following|re|fw|fwd|accepted|updated|invitation)\s*:\s*'::text, ''::text, 'i'::text), '\s+'::text, ' '::text, 'g'::text)) || '|'::text) || (m.activity_date)::text) AS meeting_key,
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
    (COALESCE(st.active_at, st.created_at))::date AS first_touch_at,
    (st.deliver_count > st.bounce_count) AS was_emailed,
    (m.activity_date >= (COALESCE(st.active_at, st.created_at))::date) AS after_first_touch,
    (st.reply_count > 0) AS person_replied,
    (s.name ~* '^cwsi - sopro|^cwsi - microsoft|^cwsi secure .*outbound|^cwsi - samsung knox'::text) AS is_marketing,
    st.replied_at,
    ((st.reply_count > 0) OR ((st.replied_at IS NOT NULL) AND (st.deliver_count > st.bounce_count) AND ((st.replied_at)::date >= (COALESCE(st.active_at, st.created_at))::date))) AS replied_to_outreach,
    COALESCE((m.activity_date <= ((st.replied_at)::date + 90)), false) AS within_reply_window,
    COALESCE((fm.first_meeting_at < (COALESCE(st.active_at, st.created_at))::date), false) AS existing_relationship
   FROM ((((((fact_meeting m
     JOIN outreach_prospect p ON ((lower(p.email) = lower(m.contact_email))))
     JOIN outreach_sequence_state st ON ((st.prospect_id = p.id)))
     JOIN outreach_sequence s ON ((s.id = st.sequence_id)))
     LEFT JOIN outreach_mailbox mb ON ((mb.id = st.mailbox_id)))
     LEFT JOIN outreach_user mu ON ((mu.id = mb.user_id)))
     LEFT JOIN first_meeting fm ON ((fm.email = lower(m.contact_email))))
  WHERE ((m.contact_email IS NOT NULL) AND (m.contact_email <> ''::text));

CREATE OR REPLACE VIEW public.v_outreach_run_vs_ongoing WITH (security_invoker = true) AS
 SELECT
        CASE s.region_code
            WHEN 'UK&I'::text THEN 'UKI'::text
            ELSE s.region_code
        END AS region_code,
    s.programme,
    (date_trunc('quarter'::text, COALESCE(st.active_at, st.created_at)))::date AS first_touch_quarter,
    (COALESCE(st.active_at, st.created_at))::date AS first_touch_at,
    count(*) AS prospects,
    count(*) FILTER (WHERE (st.deliver_count > 0)) AS prospects_emailed,
    sum(st.deliver_count) AS delivered,
    count(*) FILTER (WHERE (st.reply_count > 0)) AS people_replied,
    count(*) FILTER (WHERE (st.state = 'active'::text)) AS still_active
   FROM (outreach_sequence_state st
     JOIN outreach_sequence s ON ((s.id = st.sequence_id)))
  WHERE (s.name ~* '^cwsi - sopro|^cwsi - microsoft|^cwsi secure .*outbound|^cwsi - samsung knox'::text)
  GROUP BY
        CASE s.region_code
            WHEN 'UK&I'::text THEN 'UKI'::text
            ELSE s.region_code
        END, s.programme, ((date_trunc('quarter'::text, COALESCE(st.active_at, st.created_at)))::date), ((COALESCE(st.active_at, st.created_at))::date);

CREATE OR REPLACE FUNCTION public.get_outreach_meetings_rule(p_quarter integer DEFAULT NULL::integer, p_year integer DEFAULT 2026, p_region text DEFAULT NULL::text, p_workstream text DEFAULT NULL::text)
 RETURNS TABLE(candidates bigint, rejected_never_emailed bigint, rejected_before_outreach bigint, rejected_no_reply bigint, rejected_outside_window bigint, rejected_existing_relationship bigint, attributed bigint, influenced_report_basis bigint)
 LANGUAGE sql
 STABLE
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
             WHEN 'Outbound Prospecting · Samsung Knox'  THEN '^cwsi - samsung knox'
             ELSE '$^'
           END)
  ), per_meeting AS (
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
