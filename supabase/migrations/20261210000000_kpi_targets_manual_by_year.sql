-- KPI targets and manually-entered KPIs become PER YEAR (year picker, 10 Dec 2026).
--
-- Until now both tables held ONE set of values with no year, so opening 2027 would have
-- shown the FY26 targets against 2027 actuals. Every existing row is 2026's.
--
-- Backward compatible with the app version deployed before the year picker: that version
-- reads every row (still only 2026 rows) and updates kpi_targets by kpi_key (still unique
-- while no 2027 row exists). 2027 rows are only ever created by the new app, on first edit.
--
-- kpi_manual keeps its (kpi_key, period) primary key for now, because the older app
-- upserts ON CONFLICT (kpi_key, period). Swap it with
-- 20261210000001_kpi_manual_pk_by_year.sql once the year-picker build is live, before
-- anyone enters a 2027 manual value.

-- ---- kpi_targets ------------------------------------------------------------
alter table public.kpi_targets add column if not exists year integer;
update public.kpi_targets set year = 2026 where year is null;
alter table public.kpi_targets alter column year set not null;
alter table public.kpi_targets alter column year set default 2026;
alter table public.kpi_targets drop constraint if exists kpi_targets_pkey;
alter table public.kpi_targets add constraint kpi_targets_pkey primary key (kpi_key, year);
comment on column public.kpi_targets.year is
  'Calendar year the targets are for (year picker). One row per KPI per year; 2027 rows are created when a 2027 target is first entered.';

-- ---- kpi_manual -------------------------------------------------------------
alter table public.kpi_manual add column if not exists year integer;
update public.kpi_manual set year = 2026 where year is null;
alter table public.kpi_manual alter column year set not null;
alter table public.kpi_manual alter column year set default 2026;
-- The key the new app upserts on. Redundant with the PK until the swap (see header).
create unique index if not exists kpi_manual_key_year_period_uidx
  on public.kpi_manual (kpi_key, year, period);
comment on column public.kpi_manual.year is
  'Calendar year the manually-entered KPI value/target is for (year picker).';
