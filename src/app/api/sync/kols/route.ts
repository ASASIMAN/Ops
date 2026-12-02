import { NextRequest, NextResponse } from "next/server";
import { cronUnauthorized } from "@/lib/cron-auth";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/**
 * Read-only list of the KOL CRM's records, protected by CRON_SECRET like
 * the sync routes - for comparing the app with the master sheet's KOL tab.
 * Changes nothing.
 */
export async function GET(request: NextRequest) {
  const denied = cronUnauthorized(request);
  if (denied) return denied;
  const { data, error } = await createAdminClient()
    .from("kols")
    .select(
      "id, name, social_handle, gender, category, status, month_label, scheduled_month, booking_date, notes, product_given, opportunity_cost_raw, opportunity_cost_idr, deliverables, content_link, created_at",
    )
    .order("id")
    .abortSignal(new AbortController().signal);
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, count: data?.length ?? 0, kols: data ?? [] });
}
