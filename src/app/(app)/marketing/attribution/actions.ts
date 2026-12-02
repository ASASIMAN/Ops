"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getPlannerUser } from "@/lib/budget/data";
import { runSurveySync } from "@/lib/marketing/survey-sync";

/** "Sync now" for the in-store "How did you find us?" form (admin and marketing). */
export async function syncSurveyAction() {
  const user = await getPlannerUser();
  if (!user) redirect("/login");
  if (user.role !== "admin" && user.role !== "marketing") redirect("/marketing/attribution?syncError=Only%20admin%20and%20marketing%20can%20sync");
  let result;
  try {
    result = await runSurveySync();
  } catch (error) {
    redirect(`/marketing/attribution?syncError=${encodeURIComponent(error instanceof Error ? error.message : "Sync failed")}`);
  }
  revalidatePath("/marketing/attribution");
  redirect(`/marketing/attribution?synced=${result.responses}&skipped=${result.skipped}`);
}
