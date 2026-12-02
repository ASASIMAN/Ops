-- The in-store "How did you find us?" Google Form: one response per
-- customer, kept in the linked responses sheet. The app reads that sheet
-- (src/lib/marketing/survey-sync.ts) and keeps:
--
--  * every response here, replaced on each sync so edits and deletions in
--    the sheet come through;
--  * monthly "where did they find us" counts in facts_daily under
--    source 'store_survey_form' - the same walkin_*_count metrics the
--    Visitors sheet used (source 'visitor_attribution_sheet'). Readers take
--    the form's counts for any month it has responses and the Visitors
--    sheet's for earlier months, so the hand-tallied history is never
--    overwritten.

create table if not exists store_survey_responses (
  -- The response's row in the sheet (2 = first response under the header).
  sheet_row integer primary key,
  -- When it was submitted, in the sheet's own local time.
  submitted_local timestamp,
  visit_date date not null,
  store text,
  country text,
  based text,
  first_purchase text,
  -- The answer as typed/picked, and the channel it counts towards.
  discovery text not null,
  channel text not null,
  reason_in text,
  purchased text,
  main_reason text,
  membership text,
  wants_updates text,
  staff_notes text,
  synced_at timestamptz not null default now()
);
create index if not exists store_survey_responses_visit_date_idx on store_survey_responses (visit_date);
alter table store_survey_responses enable row level security;

-- Syncs of the form are logged with the others. 'shopify' (0050) is in the
-- list too, so running this again after 0050 doesn't trip over Shopify's runs.
alter table sync_runs drop constraint if exists sync_runs_sync_type_check;
alter table sync_runs add constraint sync_runs_sync_type_check
  check (sync_type in ('sales', 'stock', 'loyalty', 'store_survey', 'shopify'));

notify pgrst, 'reload schema';
