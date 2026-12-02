-- ============================================================================
-- Catch-up: every database update since the members site (0042-0045), in one
-- go. Paste the whole file into Supabase -> SQL Editor -> New query, press Run.
--
-- Safe to run even if you already ran some of these: each step only adds what
-- is missing (and re-running the store merge or the November figure changes
-- nothing). It is just migrations 0046-0051, one after another - generated
-- from supabase/migrations/, don't edit it by hand.
--   0046 marketing budget planner      0049 "How did you find us?" form
--   0047 merge each store's POS        0050 Shopify online orders
--   0048 POS products for search       0051 November Meta ad spend
-- ============================================================================



-- ---------------------------------------------------------------------------
-- 0046_budget_planner.sql
-- ---------------------------------------------------------------------------

-- Marketing budget planner (/planning/budget): extra marketing money to
-- shift large or old piles of the core items (Affine, Kavash, Linen
-- Pants, Origin), and when in the year to ask for it.
--
-- Marketing (or admin) proposes a "push" - extra spend on one item in one
-- month - ops confirms the stock is there, and the CEO approves or
-- rejects. Every step is kept in marketing_push_events so each department
-- sees who did what and why.

-- Each variant's cost price (Odoo product.product.standard_price), filled
-- by the stock sync. Null = Odoo has no cost for it; nothing is guessed.
alter table products add column if not exists cost_price numeric(14, 2);

-- How long stock has been sitting: Odoo's stock.quant "in_date" (when the
-- stock arrived at that location), summed per product, location and
-- arrival day. Replaced on every stock sync, like stock_levels.
create table if not exists stock_lot_ages (
  product_id bigint not null references products (id) on delete cascade,
  location_id bigint not null references stock_locations (id) on delete cascade,
  received_on date not null,
  qty numeric(14, 3) not null,
  synced_at timestamptz not null default now(),
  primary key (product_id, location_id, received_on)
);
alter table stock_lot_ages enable row level security;

-- Who approves pushes (the CEO). Ticked by an admin on the planner page.
alter table profiles add column if not exists can_approve_budget boolean not null default false;

create table if not exists marketing_pushes (
  id bigint generated always as identity primary key,
  -- One of the planner's core items (src/lib/budget/items.ts).
  item_key text not null,
  -- The month the extra money is spent in (first of the month).
  month date not null check (extract(day from month) = 1),
  amount_idr numeric(14, 0) not null check (amount_idr > 0),
  -- The proposer's expectation: units of this item per Instagram-driven
  -- store sale. Null = the item's normal share of store sales.
  units_per_ig_sale numeric(8, 4) check (units_per_ig_sale is null or units_per_ig_sale > 0),
  reason text,
  status text not null default 'proposed'
    check (status in ('proposed', 'confirmed', 'approved', 'rejected', 'withdrawn')),
  proposed_by text not null,
  proposed_at timestamptz not null default now(),
  confirmed_by text,
  confirmed_at timestamptz,
  decided_by text,
  decided_at timestamptz,
  -- What the model predicted when it was proposed, kept so the result can
  -- be compared against what actually sold once the month is over.
  predicted_units numeric(12, 1),
  predicted_revenue_idr numeric(14, 0),
  predicted_profit_idr numeric(14, 0),
  updated_at timestamptz not null default now()
);
create index if not exists marketing_pushes_month_idx on marketing_pushes (month);
alter table marketing_pushes enable row level security;

create table if not exists marketing_push_events (
  id bigint generated always as identity primary key,
  push_id bigint not null references marketing_pushes (id) on delete cascade,
  actor text not null,
  actor_role text,
  action text not null
    check (action in ('proposed', 'edited', 'confirmed', 'approved', 'rejected', 'withdrawn', 'commented')),
  note text,
  created_at timestamptz not null default now()
);
create index if not exists marketing_push_events_push_idx on marketing_push_events (push_id, created_at);
alter table marketing_push_events enable row level security;

-- Bulk-sets cost prices from the stock sync: [{"id": <odoo product id>, "cost": <number|null>}].
-- Returns how many products changed.
create or replace function set_product_costs(p_costs jsonb)
returns integer
language sql
volatile
set search_path = public
as $$
  with input as (
    select (x ->> 'id')::integer as odoo_product_id, (x ->> 'cost')::numeric as cost
    from jsonb_array_elements(p_costs) x
  ),
  updated as (
    update products p
       set cost_price = i.cost
      from input i
     where p.odoo_product_id = i.odoo_product_id
       and p.cost_price is distinct from i.cost
    returning 1
  )
  select count(*)::integer from updated;
$$;

notify pgrst, 'reload schema';


-- ---------------------------------------------------------------------------
-- 0047_store_merges.sql
-- ---------------------------------------------------------------------------

-- Merges every Odoo POS config of the same physical store into that
-- store's live row. ASASI's company-profile change in Odoo left two POS
-- configs per store, e.g. "ASASI Pererenan" (old company) next to
-- "ASASI. PERERENAN" (current) - confirmed by the business (2026-11-18)
-- for all four stores: Pererenan, Canggu, Nusa Dua, Ubud.
--
-- stores.merged_into_store_id records the merge explicitly: a row with it
-- set is another POS config for that store. Its orders are moved onto the
-- live store here, and the Odoo sync stores any order it later reads for
-- that config against the live store too (src/lib/odoo/sync.ts). Nothing
-- is deleted; the old rows stay, inactive.
--
-- Which rows: any store row without a slug whose name, lowercased with
-- everything but letters and digits removed, contains the live store's
-- slug without its hyphen ("asasipererenan" contains "pererenan",
-- "asasinusadua" contains "nusadua"). The four live rows themselves have
-- slugs (migration 0006), so they're never matched.
--
-- Safe to re-run.

alter table stores
  add column if not exists merged_into_store_id bigint references stores (id);

comment on column stores.merged_into_store_id is
  'Set when this row is another Odoo POS config for the same physical store: orders on it are stored against this store id instead. See migration 0047.';

with live as (
  select id, replace(slug, '-', '') as key
  from stores
  where slug in ('pererenan', 'canggu', 'nusa-dua', 'ubud')
)
update stores s
set merged_into_store_id = live.id,
    active = false
from live
where s.slug is null
  and s.id <> live.id
  and regexp_replace(lower(s.name), '[^a-z0-9]', '', 'g') like '%' || live.key || '%';

update orders o
set store_id = s.merged_into_store_id
from stores s
where o.store_id = s.id
  and s.merged_into_store_id is not null;

-- To check the result:
--   select s.id, s.name, s.active, m.name as merged_into
--   from stores s left join stores m on m.id = s.merged_into_store_id
--   order by coalesce(s.merged_into_store_id, s.id), s.id;


-- ---------------------------------------------------------------------------
-- 0048_products_in_pos.sql
-- ---------------------------------------------------------------------------

-- Which products are actually sold in the POS, so product pickers (the
-- /forecast product search) list only those - not services, samples,
-- marketing/building costs or archived items that also live in Odoo's
-- product table.
--
-- Copied from Odoo on every sync (stock sync and the sales sync's
-- catalogue refresh), for every company the API user can see:
--   available_in_pos - product.template's "Available in POS" checkbox
--   odoo_active      - false once the product or variant is archived
-- Both stay null until the first sync after this migration runs; while
-- every row is null the app lists all products, as before.

alter table products add column if not exists available_in_pos boolean;
alter table products add column if not exists odoo_active boolean;

create or replace function set_product_pos_flags(p_flags jsonb)
returns integer
language sql
volatile
set search_path = public
as $$
  with input as (
    select
      (x ->> 'id')::integer as odoo_product_id,
      (x ->> 'pos')::boolean as available_in_pos,
      (x ->> 'active')::boolean as odoo_active
    from jsonb_array_elements(p_flags) x
  ),
  updated as (
    update products p
       set available_in_pos = i.available_in_pos,
           odoo_active = i.odoo_active
      from input i
     where p.odoo_product_id = i.odoo_product_id
       and (p.available_in_pos is distinct from i.available_in_pos
            or p.odoo_active is distinct from i.odoo_active)
    returning 1
  )
  select count(*)::integer from updated;
$$;

notify pgrst, 'reload schema';


-- ---------------------------------------------------------------------------
-- 0049_store_survey.sql
-- ---------------------------------------------------------------------------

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


-- ---------------------------------------------------------------------------
-- 0050_shopify_orders.sql
-- ---------------------------------------------------------------------------

-- Shopify online store (studioasasi): orders read through the Admin API
-- (src/lib/shopify/sync.ts), so online sales stop being typed in by hand.
--
-- Monthly figures go to facts_daily under source 'shopify', in the same
-- metrics the Financials / E-com sheets used (online_sales_idr,
-- orders_online, aov_online_idr). Readers use Shopify's for every month it
-- fully covers and the hand-entered figure for earlier months - never both.
-- "Online sales" = Shopify's net sales: line items after discounts and
-- returns, without shipping or tax, every channel except Shopify POS; test
-- and cancelled orders left out. By order date in the shop's time zone.

create table if not exists shopify_orders (
  -- The numeric part of the order's Admin API id (gid://shopify/Order/<id>).
  id bigint primary key,
  name text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  -- Order date in the shop's own time zone (what months are bucketed by).
  local_date date not null,
  cancelled_at timestamptz,
  test boolean not null default false,
  source_name text,
  financial_status text,
  currency text not null,
  taxes_included boolean,
  -- Current values: after edits, discounts and returns.
  subtotal numeric(16, 2) not null,
  tax numeric(16, 2) not null,
  discounts numeric(16, 2) not null,
  shipping numeric(16, 2) not null,
  total numeric(16, 2) not null,
  net_sales numeric(16, 2) not null,
  units integer not null,
  synced_at timestamptz not null default now()
);
create index if not exists shopify_orders_local_date_idx on shopify_orders (local_date);
alter table shopify_orders enable row level security;

create table if not exists shopify_order_lines (
  id bigint primary key,
  order_id bigint not null references shopify_orders (id) on delete cascade,
  title text,
  variant_title text,
  sku text,
  quantity integer not null,
  current_quantity integer not null,
  gross numeric(16, 2) not null
);
create index if not exists shopify_order_lines_order_idx on shopify_order_lines (order_id);
alter table shopify_order_lines enable row level security;

-- Where the sync is up to (one row).
create table if not exists shopify_sync_state (
  id boolean primary key default true check (id),
  -- First month the app holds every order for (earlier months keep the hand-entered figures).
  covered_from date,
  -- Orders updated up to here have been read; the next sync carries on from it.
  updated_through timestamptz,
  -- True once every order back to the start of the marketing history is in (needs read_all_orders).
  full_history boolean not null default false,
  currency text,
  time_zone text,
  scopes text[],
  updated_at timestamptz not null default now()
);
alter table shopify_sync_state enable row level security;

alter table sync_runs drop constraint if exists sync_runs_sync_type_check;
alter table sync_runs add constraint sync_runs_sync_type_check
  check (sync_type in ('sales', 'stock', 'loyalty', 'store_survey', 'shopify'));

notify pgrst, 'reload schema';


-- ---------------------------------------------------------------------------
-- 0051_seed_november_meta_spend.sql
-- ---------------------------------------------------------------------------

-- November 2026 Meta ad spend, from the Ads Manager export
-- "Asasi Socials Ads 1 Nov 2026 - 30 Nov 2026" (per-ad, 1-30 Nov): the
-- sum of "Amount spent (IDR)" over its 8 ads = 10,442,533.
--
-- Goes in with the other monthly figures (source 'financials_sheet', the
-- same metric every earlier month uses), so Financials, the marketing
-- overview, ROAS and the budget planner's Instagram cost per sale pick it
-- up. Only Meta spend: November's other marketing costs, total spend and
-- budget aren't in this export, so they stay "No data" until given. Online
-- sales for November come from Shopify.
--
-- The per-ad figures (spend, impressions, reach, results per ad) go in by
-- uploading the same CSV on Marketing -> Data Import -> Import Meta Ads CSV.

insert into facts_daily (date, source, entity_type, entity_id, metric, value) values
  ('2026-11-01', 'financials_sheet', 'company', 'asasi', 'meta_ad_spend_idr', 10442533)
on conflict (date, source, entity_type, entity_id, metric) do update set value = excluded.value;
