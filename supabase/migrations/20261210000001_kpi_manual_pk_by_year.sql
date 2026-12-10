-- STEP 2 of 20261210000000_kpi_targets_manual_by_year.sql. Apply ONLY once the
-- year-picker build of the dashboard is live (the older build upserts kpi_manual
-- ON CONFLICT (kpi_key, period) and would fail after this).
--
-- Makes (kpi_key, year, period) the primary key so a 2027 value can sit beside the
-- 2026 one for the same KPI and period.
alter table public.kpi_manual drop constraint if exists kpi_manual_pkey;
alter table public.kpi_manual add constraint kpi_manual_pkey primary key (kpi_key, year, period);
drop index if exists public.kpi_manual_key_year_period_uidx;
