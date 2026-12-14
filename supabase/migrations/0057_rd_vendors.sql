-- Research and Development: a Vendor/Supplier on each tracking entry.
-- Works like Article: picked from a saved list on the form, and "+ Add
-- vendor/supplier" saves a new one to rd_vendors for every later form.
--
-- Same access model as 0055: RLS on with no policies; the app reads and
-- writes with the service-role client after its role check. Safe to run
-- more than once. Until it's run, the form simply has no Vendor/Supplier
-- field (and says this file is needed).

create table if not exists rd_vendors (
  id bigint generated always as identity primary key,
  name text not null check (btrim(name) <> ''),
  created_by text,
  created_at timestamptz not null default now()
);
-- One row per vendor name, ignoring case and surrounding spaces.
create unique index if not exists rd_vendors_name_idx on rd_vendors (lower(btrim(name)));
alter table rd_vendors enable row level security;

-- Optional on an entry. Deleting a vendor keeps its entries, just without a vendor.
alter table rd_tracking_entries
  add column if not exists vendor_id bigint references rd_vendors (id) on delete set null;
create index if not exists rd_tracking_entries_vendor_idx on rd_tracking_entries (vendor_id);

notify pgrst, 'reload schema';
