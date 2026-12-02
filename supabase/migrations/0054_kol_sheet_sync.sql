-- KOL CRM <- the master sheet's KOL tab (src/lib/marketing/kol-sync.ts).
-- The sheet is the source of truth for every KOL it lists; the app keeps
-- its own extra fields and never writes to the sheet. Safe to run more
-- than once.

-- 1. Columns the sync needs.
alter table kols add column if not exists tiktok text;
-- The sheet's NO. once a record is linked to a row of the KOL tab; null =
-- not on the tab (older history, or added in the app).
alter table kols add column if not exists sheet_no integer;
alter table kols add column if not exists sheet_synced_at timestamptz;
create unique index if not exists kols_sheet_no_idx on kols (sheet_no) where sheet_no is not null;

alter table sync_runs drop constraint if exists sync_runs_sync_type_check;
alter table sync_runs add constraint sync_runs_sync_type_check
  check (sync_type in ('sales', 'stock', 'loyalty', 'store_survey', 'shopify', 'kol_sheet'));

-- 2. The Feb-Aug KOL list was loaded twice (every record has an identical
-- copy). Keep the first half of each group of identical records - so two
-- genuinely repeated rows of the original list ("friends IG stories and
-- tags") stay two. Done once (marker in app_settings), since a second run
-- would otherwise halve those again.
do $$
begin
  if not exists (select 1 from app_settings where key = 'kol_duplicates_removed_0054') then
    with grouped as (
      select id,
             row_number() over (w order by id) as rn,
             -- the whole group's size (no order by here, or it would be a running count)
             count(*) over w as n
      from kols
      window w as (
        partition by name, social_handle, category, status, month_label, scheduled_month, notes, product_given,
          opportunity_cost_raw, content_link, gender, location, follower_count, engagement_rate, priority, pic,
          approved_by, deal_terms, kitas_requirement, deliverables, booking_date, opportunity_cost_idr, performance_notes
      )
    )
    delete from kols where id in (select id from grouped where rn > (n + 1) / 2);
    insert into app_settings (key, value) values ('kol_duplicates_removed_0054', 'true'::jsonb);
  end if;
end $$;

-- 3. Link the August records the old list only knew by first name (no
-- Instagram link to match on) to their KOL-tab rows; the sync then fills
-- them in from the sheet. "Jean" is Jeane Ayu, who already has her own
-- linked record, so the old one goes.
create or replace function pg_temp.link_kol(p_no integer, p_month text, p_name text, p_instagram text)
returns void language sql as $$
  update kols
     set sheet_no = p_no,
         social_handle = coalesce(p_instagram, social_handle)
   where id = (select min(id) from kols where month_label = p_month and name = p_name and sheet_no is null)
     and not exists (select 1 from kols where sheet_no = p_no);
$$;
select pg_temp.link_kol(1, 'July', 'Dika (SOMA)', null);
select pg_temp.link_kol(2, 'August', 'Giulian', 'https://www.instagram.com/giulianmira/');
select pg_temp.link_kol(3, 'August', 'Hannah', 'https://www.instagram.com/hannahlilyford/');
select pg_temp.link_kol(4, 'August', 'Gauthier', null);
select pg_temp.link_kol(5, 'August', 'Isaac', 'https://www.instagram.com/isaaclarose/');
select pg_temp.link_kol(6, 'August', 'Reggy', 'https://www.instagram.com/reggyalexander/');
select pg_temp.link_kol(7, 'August', 'Komang', 'https://www.instagram.com/komanngap/');
select pg_temp.link_kol(9, 'August', 'Simion', 'https://www.instagram.com/simionhh/');
delete from kols
 where month_label = 'August' and name = 'Jean' and sheet_no is null
   and exists (select 1 from kols where social_handle ilike '%instagram.com/jeaneayu%');

notify pgrst, 'reload schema';
