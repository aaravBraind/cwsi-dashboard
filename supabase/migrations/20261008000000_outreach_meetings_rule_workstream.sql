-- Meetings rule follows the "Type of Outreach" filter (8 Oct 2026).
--
-- The Outreach page's engagement figures narrow to one workstream when the filter is set, but
-- the meetings figure and this rule's working did not: the client saw Microsoft TUM engagement
-- (164 prospects / 498 emails) beside an all-workstream meetings count and read it as wrong.
--
-- p_workstream takes the page's workstream labels and maps them with the SAME name patterns as
-- outreachWorkstream() in src/data/queries.js. NULL keeps the all-workstream behaviour. Within
-- a workstream, a meeting is judged only on that workstream's sequences (emailed by one of them,
-- after first touch on one of them) — the same rows the app filters for the meetings card.

DROP FUNCTION IF EXISTS public.get_outreach_meetings_rule(integer, integer, text);

CREATE FUNCTION public.get_outreach_meetings_rule(
    p_quarter integer DEFAULT NULL::integer,
    p_year integer DEFAULT 2026,
    p_region text DEFAULT NULL::text,
    p_workstream text DEFAULT NULL::text
)
 RETURNS TABLE(candidates bigint, rejected_never_emailed bigint, rejected_before_outreach bigint, attributed bigint, attributed_with_reply bigint, influenced_report_basis bigint)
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
      -- region comes from the MEETING (its account/contact), the same basis the rest of the
      -- page's regional figures use
      AND (p_region IS NULL OR r.region_code = p_region)
      AND (p_workstream IS NULL OR c.sequence_name ~* CASE p_workstream
             WHEN 'Historic Data Reactivation'           THEN '^cwsi secure .*outbound'
             WHEN 'Outbound Prospecting · SoPro'         THEN '^cwsi - sopro'
             WHEN 'Outbound Prospecting · Microsoft TUM' THEN '^cwsi - microsoft'
             ELSE '$^' -- unknown label matches nothing rather than silently everything
           END)
  ), per_meeting AS (
    SELECT meeting_key,
           bool_or(was_emailed) AS was_emailed,
           bool_or(was_emailed AND after_first_touch) AS attributed,
           bool_or(was_emailed AND after_first_touch AND person_replied) AS attributed_replied
    FROM scoped GROUP BY 1
  )
  SELECT count(*),
         count(*) FILTER (WHERE NOT was_emailed),
         count(*) FILTER (WHERE was_emailed AND NOT attributed),
         count(*) FILTER (WHERE attributed),
         count(*) FILTER (WHERE attributed_replied),
         count(*) FILTER (WHERE was_emailed)
  FROM per_meeting;
$function$;

REVOKE ALL ON FUNCTION public.get_outreach_meetings_rule(integer, integer, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_outreach_meetings_rule(integer, integer, text, text) TO authenticated, service_role;
