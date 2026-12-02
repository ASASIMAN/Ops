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
