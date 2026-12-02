-- ============================================================================
-- November 2026: paste this whole file into Supabase -> SQL Editor -> New
-- query and press Run. Safe to run more than once.
--   0052  November from the master sheet (Full Data, Ecom Breakdown, Ads Data
--         history and top ads, nationality)
--   0053  removes the duplicate September ads-history rows
-- Generated from supabase/migrations/ - don't edit it by hand.
-- ============================================================================


-- ---- 0052_seed_november_2026_master_sheet.sql ----

-- November 2026, from the master sheet "ASASI Marketing & Financial Report"
-- (read-only export, 2 Dec 2026) - generated from the workbook, not retyped:
--   Full Data row 27, Ecom Breakdown row 25 -> facts_daily (financials_sheet,
--     ecom_breakdown_sheet), same metrics as every earlier month (0034 for
--     October). WA Messages ("—") and KOL Opportunity Cost (the text
--     "MODEL & KOL list") are skipped as before.
--   Ads Data rows 27-28 -> ad_monthly_history (November's two rows, replaced
--     if this is run again).
--   Ads Data rows 44-55 (Top Ads, 12 ranked) -> ad_monthly_highlights,
--     replaced in full. "2.78M" / "5.64M" spends stay empty, as before.
--   Source rows 21-82 (Nationality, 62 rows, 3,310) -> visitor_geography,
--     replaced in full.
-- Purchases: only real purchases count. November's Meta export has no
-- Purchases column - the sheet's "1" per campaign (and on the two November
-- top ads) are checkouts started (initiate checkout), so purchases and cost
-- per purchase are left empty ("no data") for November.
-- Visitors row 26 isn't here: November's customer sources come from the
-- in-store form live (src/lib/marketing/survey-sync.ts) and already match.
-- Online sales, orders and AOV are stored as the sheet has them; where the
-- app shows Shopify's figures instead is decided in src/lib/shopify/months.ts.
-- Safe to run more than once.

insert into facts_daily (date, source, entity_type, entity_id, metric, value) values
  ('2026-11-01', 'financials_sheet', 'company', 'asasi', 'instore_sales_orders', 13),
  ('2026-11-01', 'financials_sheet', 'company', 'asasi', 'wa_sales_orders', 0),
  ('2026-11-01', 'financials_sheet', 'company', 'asasi', 'online_sales_idr', 22531836),
  ('2026-11-01', 'financials_sheet', 'company', 'asasi', 'meta_ad_spend_idr', 10442533),
  ('2026-11-01', 'financials_sheet', 'company', 'asasi', 'marketing_cost_idr', 3500000),
  ('2026-11-01', 'financials_sheet', 'company', 'asasi', 'total_spend_idr', 13942533),
  ('2026-11-01', 'financials_sheet', 'company', 'asasi', 'total_budget_idr', 15000000),
  ('2026-11-01', 'ecom_breakdown_sheet', 'company', 'asasi', 'orders_online', 11),
  ('2026-11-01', 'ecom_breakdown_sheet', 'company', 'asasi', 'orders_offline', 13),
  ('2026-11-01', 'ecom_breakdown_sheet', 'company', 'asasi', 'orders_wa', 0),
  ('2026-11-01', 'ecom_breakdown_sheet', 'company', 'asasi', 'meta_roas_online', 2.16),
  ('2026-11-01', 'ecom_breakdown_sheet', 'company', 'asasi', 'blended_roas_online', 2),
  ('2026-11-01', 'ecom_breakdown_sheet', 'company', 'asasi', 'meta_cac_online_idr', 1305317),
  ('2026-11-01', 'ecom_breakdown_sheet', 'company', 'asasi', 'meta_cac_offline_wa_idr', 435105),
  ('2026-11-01', 'ecom_breakdown_sheet', 'company', 'asasi', 'blended_cac_online_idr', 1305317),
  ('2026-11-01', 'ecom_breakdown_sheet', 'company', 'asasi', 'blended_cac_offline_wa_idr', 435105),
  ('2026-11-01', 'ecom_breakdown_sheet', 'company', 'asasi', 'first_time_contribution_online_idr', -76308),
  ('2026-11-01', 'ecom_breakdown_sheet', 'company', 'asasi', 'meta_pn_idr', 12089303),
  ('2026-11-01', 'ecom_breakdown_sheet', 'company', 'asasi', 'full_marketing_pn_idr', 3076569),
  ('2026-11-01', 'ecom_breakdown_sheet', 'company', 'asasi', 'aov_online_idr', 2048349)
on conflict (date, source, entity_type, entity_id, metric) do update set value = excluded.value;

delete from ad_monthly_history where scheduled_month = '2026-11-01';
insert into ad_monthly_history (month_label, scheduled_month, ad_label, spend_idr, purchases, impressions, reach, link_clicks, cpm_idr, cost_per_reach_idr, cost_per_purchase_idr, style_tag, pct_change_vs_previous_month) values
  ('Nov ''26', '2026-11-01', 'Warm Campaign', 1954590, null, 130917, 56435, null, 14930, 35, null, 'New structure (VID)', '-37%'),
  ('Nov ''26', '2026-11-01', 'Cold Campaign', 8487943, null, 538700, 216427, null, 15756, 39, null, 'New structure (VID)', '+9%');

delete from ad_monthly_highlights;
insert into ad_monthly_highlights (rank, ad_label, reason, month_label, spend_idr, purchases, cpm_idr, best_ad_label, instore_purchase_count) values
  (1, 'Laskar – March Pic Carousel warm', '• Lowest CPA of the entire period (181,459) • Warm/retargeting • Spend fell -59% and still converted', 'June ''26', 181459, 1, 30616, 'March Pic Carousel warm', 20),
  (2, 'Laskar – June – Warm', '• 2nd-lowest CPA (277,658), best of August • Warm audience, mid-size budget', 'Aug ''26', 832973, 3, 35246, 'June Warm', 12),
  (3, 'Laskar – March 02 (shop)', '• 3rd-lowest CPA (314,114) • Cold audience, low spend, still converted', 'May ''26', 314114, 1, 28676, 'March 02', 27),
  (4, 'Laskar – June 02 – Warm', '• CPA 490,917 on 2 results • Warm, consistent converter across two months', 'Aug ''26', 981834, 2, 27805, 'June 02 Warm', 12),
  (5, 'Laskar – Sept Cold – Best Sellers', '• Best CPA of September (522,684) • Cold, best-sellers creative • Highest-volume converter of the month (4 results, 2 purchases)', 'Sep ''26', 2090737, 4, 22049, 'Sept Cold Best Sellers', 8),
  (6, '2610 – WARM – Shop The Look – VID v1', '• NEW. Best CPA of November (540,788) • Only warm converter under the new structure • Low CPM (10,765) on modest spend', 'Nov ''26', 540788, null, 10765, 'Shop The Look', null),
  (7, 'Laskar – June 02', '• CPA 654,295 • Delivered 2 of July''s 3 results on just 12% of spend', 'July ''26', 1308590, 2, 22906, 'June 02', 24),
  (8, 'New Store (canggu)', '• Scalable • Strong CPA • Only Jan converter', 'Jan ''26', null, 4, 16573, 'New Store', 13),
  (9, 'Laskar – Sept Cold – Best Sellers Vid', '• CPA 855,555 on 2 results • Video creative, cold audience', 'Sep ''26', 1711110, 2, 33338, 'Sept Cold BS Vid', 8),
  (10, '2611 – COLD – Canggu Storefront – VID v1', '• NEW. CPA 872,915 on 1 result • Cold, new November creative', 'Nov ''26', 872915, null, 16434, 'Canggu Storefront', null),
  (11, 'Gifting Ad', '• Best CPA by far • Lowest CPM • Proven converter', 'Dec ''25', null, 3, 20110, 'Gifting', 13),
  (12, 'Dec Store', '• Volume driver • High clicks', 'Dec ''25', null, null, null, null, null);

delete from visitor_geography;
insert into visitor_geography (location, approx_visitors, pct_share) values
  ('Live in Bali', 759, 23),
  ('Australia', 602, 18),
  ('UK', 231, 7),
  ('Russia', 217, 7),
  ('USA', 184, 6),
  ('France', 151, 5),
  ('Germany', 151, 5),
  ('Saudi Arabia', 130, 4),
  ('India', 104, 3),
  ('Jakarta (Domestic)', 97, 3),
  ('China', 95, 3),
  ('Singapore', 57, 2),
  ('New Zealand', 46, 1),
  ('Japan', 43, 1),
  ('Canada', 38, 1),
  ('Italy', 37, 1),
  ('Netherlands', 36, 1),
  ('Indonesia (other)', 31, 1),
  ('Dubai (UAE)', 27, 1),
  ('Taiwan', 24, 1),
  ('Korea', 20, 1),
  ('Hong Kong', 17, 1),
  ('Argentina', 15, 0),
  ('Spain', 13, 0),
  ('Africa (unspecified)', 12, 0),
  ('Malaysia', 12, 0),
  ('Belgium', 11, 0),
  ('Colombia', 11, 0),
  ('Romania', 11, 0),
  ('Turkey', 10, 0),
  ('Europe (unspecified)', 9, 0),
  ('Poland', 9, 0),
  ('Switzerland', 9, 0),
  ('Denmark', 7, 0),
  ('Brazil', 6, 0),
  ('Greece', 6, 0),
  ('Ukraine', 6, 0),
  ('Finland', 5, 0),
  ('Hungary', 5, 0),
  ('Philippines', 5, 0),
  ('Morocco', 4, 0),
  ('Portugal', 4, 0),
  ('Sweden', 4, 0),
  ('Thailand', 4, 0),
  ('Austria', 3, 0),
  ('Chile', 3, 0),
  ('Estonia', 3, 0),
  ('Iran', 3, 0),
  ('Israel', 3, 0),
  ('South Africa', 3, 0),
  ('Vietnam', 3, 0),
  ('Albania', 2, 0),
  ('Kazakhstan', 2, 0),
  ('Mexico', 2, 0),
  ('Bulgaria', 1, 0),
  ('Czech Republic', 1, 0),
  ('Ireland', 1, 0),
  ('Lebanon', 1, 0),
  ('Lithuania', 1, 0),
  ('Maldives', 1, 0),
  ('Norway', 1, 0),
  ('Unknown / Not Asked', 1, 0);


-- ---- 0053_remove_duplicate_ads_history.sql ----

-- September 2026's ads history went in twice (0025 and 0029 both loaded it),
-- so Paid media listed September's Warm and Cold campaigns twice. Removes
-- any row that's an exact copy of an earlier one (same month, ad and
-- figures), keeping the first. Safe to run more than once.

delete from ad_monthly_history later
using ad_monthly_history earlier
where later.id > earlier.id
  and later.month_label = earlier.month_label
  and later.scheduled_month is not distinct from earlier.scheduled_month
  and later.ad_label = earlier.ad_label
  and later.spend_idr is not distinct from earlier.spend_idr
  and later.purchases is not distinct from earlier.purchases
  and later.impressions is not distinct from earlier.impressions
  and later.reach is not distinct from earlier.reach
  and later.cost_per_purchase_idr is not distinct from earlier.cost_per_purchase_idr
  and later.style_tag is not distinct from earlier.style_tag;
