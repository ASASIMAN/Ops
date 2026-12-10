-- Research and Development: the R&D Tracking Form (/research/tracker-form)
-- and its responses (/research/projects).
--
-- Same access model as the rest of the app: RLS is on with no policies, so
-- the anon/authenticated keys can't read or write these tables directly.
-- The app reads and writes them server-side with the service-role client,
-- after checking the signed-in user's role (module "research_development"
-- in config/modules.json). Safe to run more than once.

-- Articles a tracking entry is about. Kept in their own table so an article
-- added from the form ("+ Add article") is there for every later form.
create table if not exists rd_articles (
  id bigint generated always as identity primary key,
  name text not null check (btrim(name) <> ''),
  created_by text,
  created_at timestamptz not null default now()
);
-- One row per article name, ignoring case and surrounding spaces.
create unique index if not exists rd_articles_name_idx on rd_articles (lower(btrim(name)));
alter table rd_articles enable row level security;

create table if not exists rd_tracking_entries (
  id bigint generated always as identity primary key,
  article_id bigint not null references rd_articles (id) on delete restrict,
  entry_date date not null,
  -- Ticked options (labels as shown on the form) plus the "+ Other" text.
  categories text[] not null default '{}',
  category_other text,
  discussion_platforms text[] not null default '{}',
  discussion_platform_other text,
  asasi_notes text,
  vendor_notes text,
  priority text not null default 'normal' check (priority in ('normal', 'urgent')),
  due_date date,
  -- [{"path": "<object path in the rd-attachments bucket>", "name": "...", "type": "image/jpeg", "size": 12345}, ...]
  attachments jsonb not null default '[]'::jsonb check (jsonb_typeof(attachments) = 'array'),
  -- Who has signed off: any of 'vendor', 'sample_maker', 'designer', 'head_of_design', 'director'.
  sign_offs text[] not null default '{}',
  submitted_by text,
  created_at timestamptz not null default now(),
  -- At least one category: a ticked option or the "+ Other" text.
  constraint rd_tracking_entries_category_check
    check (cardinality(categories) > 0 or nullif(btrim(category_other), '') is not null)
);
create index if not exists rd_tracking_entries_created_idx on rd_tracking_entries (created_at desc);
create index if not exists rd_tracking_entries_article_idx on rd_tracking_entries (article_id);
alter table rd_tracking_entries enable row level security;

-- Attachments (photos, PDF, Word, Excel). Private bucket with no
-- storage.objects policies: the browser uploads with a one-time signed
-- upload URL the server hands out after its role check, and the entry page
-- shows files through short-lived signed URLs.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'rd-attachments',
  'rd-attachments',
  false,
  20971520, -- 20 MB per file
  array[
    'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif',
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ]
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

notify pgrst, 'reload schema';
