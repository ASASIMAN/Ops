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
