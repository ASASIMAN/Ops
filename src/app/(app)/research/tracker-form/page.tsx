import type { Metadata } from "next";
import { canAccessModule } from "@/components/shell/nav-config";
import { EmptyState } from "@/components/ui/card";
import { getShellContext } from "@/lib/shell/context";

export const metadata: Metadata = { title: "Project Tracker Form" };

export default async function Page() {
  const { role } = await getShellContext();
  if (!canAccessModule(role, "research_development")) {
    return (
      <EmptyState title="Not part of your role">
        Research and Development is open to admin and ops.
      </EmptyState>
    );
  }

  return (
    <>
      <div className="as-page-head">
        <div>
          <h1 className="as-page-title">Project Tracker Form</h1>
          <p className="as-page-desc">Where a new R&D project is started and described.</p>
        </div>
      </div>
      <EmptyState title="In progress">
        This form is still being built. Nothing can be submitted yet.
      </EmptyState>
    </>
  );
}
