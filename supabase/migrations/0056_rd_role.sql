-- R&D role: a staff login that only reaches the dashboard and the
-- Research and Development pages (/research/...). Which sections a role
-- sees comes from config/modules.json; src/middleware.ts sends an "rd"
-- user anywhere else back to /dashboard. Safe to run more than once.
--
-- Give someone the role:
--   update profiles set role = 'rd' where email = 'name@studioasasi.com';

alter table profiles drop constraint if exists profiles_role_check;
alter table profiles
  add constraint profiles_role_check check (role in ('admin', 'marketing', 'ops', 'viewer', 'rd'));
