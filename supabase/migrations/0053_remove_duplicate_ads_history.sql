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
