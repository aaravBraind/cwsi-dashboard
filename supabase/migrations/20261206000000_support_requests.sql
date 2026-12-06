-- "Raise a request" (Braind dashboard-ticketing, 6 Dec 2026): anyone signed in
-- to the CWSI dashboard can send a bug, change or idea, with screenshots and
-- the page (plus region and quarter) it was on. It is posted to
-- #int-cwsi-mktg-dashboard as "CWSI Dashboard requests" through n8n's Slack
-- bot ("Slack account 2", the n8n.cloud app). Tickets are closed on the
-- dashboard's Requests page and the Slack message is redrawn to match.
-- No buttons in Slack.
--
--   1. public.is_admin(): who may see every ticket and close it. Decided
--      6 Dec 2026: EVERY signed-in user is an admin, so this is simply
--      "signed in". Change this one function to narrow it later (e.g. to an
--      admins table); the table policy, the storage policy and the n8n
--      "manage" workflow all ask it.
--   2. public.support_requests: one row per ticket, saved BEFORE posting to
--      Slack, so nothing is lost if Slack is down (slack_error says why).
--      Written only by the n8n workflows "CWSI Dashboard requests - raise" and
--      "- manage" (service role; scripts/build_support_request_workflows.py).
--      No client write policies. A user reads their own rows; admins read all.
--   3. Realtime on the table, so a change by another admin shows on an open
--      Requests page without a reload. Realtime keeps row security.
--   4. Storage bucket request-screenshots: private, PNG/JPG/WebP up to 5 MB.
--      Only admins can read (signed URLs on the Requests page); only the
--      service role writes.
--
-- Same design as TrueDoc's build (Braind-IO/low_quotes_dashbaord,
-- schema/031_support_requests.sql), with CWSI's admin rule.
--
-- Idempotent: safe to re-run. Undo at the bottom.

-- ── 1. Admin check ─────────────────────────────────────────────────────────
create or replace function public.is_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  -- Every signed-in user is an admin (decided 6 Dec 2026).
  select auth.uid() is not null
$$;

comment on function public.is_admin() is
  'Who may see and close every "Raise a request" ticket. 6 Dec 2026: every signed-in user.';

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated, service_role;

-- ── 2. Table ───────────────────────────────────────────────────────────────
create table if not exists public.support_requests (
  id                bigint generated always as identity primary key,
  -- Made by the form, so a retry or double click never makes two tickets.
  request_id        uuid not null unique,
  created_at        timestamptz not null default now(),
  created_by        uuid not null,
  reporter_name     text,
  reporter_email    text,
  type              text not null check (type in ('bug', 'change', 'idea')),
  problem           text not null check (char_length(problem) between 1 and 2000),
  wanted            text not null check (char_length(wanted) between 1 and 2000),
  example           text check (char_length(example) <= 500),
  urgency           text not null check (urgency in ('today', 'week', 'whenever')),
  -- Kept for parity with other Braind dashboards; CWSI has no sign-off step
  -- (decided 6 Dec 2026), so this stays null.
  signed_off        text check (signed_off in ('yes', 'no')),
  -- Where it was raised, when the "this page" toggle was on: an app path with
  -- its query string, e.g. /?page=campaigns&region=UKI&quarter=q4, and the
  -- title the person saw, e.g. "Campaigns · UKI · Q4".
  page_path         text,
  page_title        text,
  -- Paths in the request-screenshots bucket.
  screenshots       text[] not null default '{}',
  -- The Slack message, its link, and why posting failed if it did.
  slack_ts          text,
  slack_url         text,
  slack_error       text,
  status            text not null default 'open' check (status in ('open', 'fixed', 'wont_do')),
  status_changed_at timestamptz,
  -- The admin's display name. 'slack' is kept for parity with other Braind dashboards.
  status_changed_by text,
  status_source     text check (status_source in ('app', 'slack'))
);

create index if not exists support_requests_created_at_idx on public.support_requests (created_at desc);
create index if not exists support_requests_status_idx on public.support_requests (status, created_at desc);

comment on table public.support_requests is
  'Tickets raised with "Raise a request" in the CWSI dashboard. Written by the n8n workflows '
  '"CWSI Dashboard requests - raise / manage"; posted to #int-cwsi-mktg-dashboard as CWSI Dashboard requests.';

alter table public.support_requests enable row level security;

drop policy if exists "Read own requests; admins read all" on public.support_requests;
create policy "Read own requests; admins read all"
  on public.support_requests for select to authenticated
  using (created_by = (select auth.uid()) or (select public.is_admin()));

-- Supabase grants new tables to anon automatically: take it back.
revoke all on public.support_requests from anon, public;
revoke all on public.support_requests from authenticated;
grant select on public.support_requests to authenticated;
grant all on public.support_requests to service_role;

-- ── 3. Realtime ────────────────────────────────────────────────────────────
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'support_requests'
  ) then
    alter publication supabase_realtime add table public.support_requests;
  end if;
end $$;

-- ── 4. Screenshot bucket ───────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('request-screenshots', 'request-screenshots', false, 5242880,
        array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "Admins read request screenshots" on storage.objects;
create policy "Admins read request screenshots"
  on storage.objects for select to authenticated
  using (bucket_id = 'request-screenshots' and (select public.is_admin()));

-- Undo:
--   drop policy if exists "Admins read request screenshots" on storage.objects;
--   alter publication supabase_realtime drop table public.support_requests;
--   drop table if exists public.support_requests;
--   drop function if exists public.is_admin();
--   then empty and delete the request-screenshots bucket in Storage
--   (Supabase blocks deleting storage objects with SQL).
