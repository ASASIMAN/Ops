import type { Metadata } from "next";
import { canAccessModule } from "@/components/shell/nav-config";
import { EmptyState } from "@/components/ui/card";
import { getShellContext } from "@/lib/shell/context";

export const metadata: Metadata = { title: "R&D Project Tracking" };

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
          <h1 className="as-page-title">R&D Project Tracking</h1>
          <p className="as-page-desc">Every R&D project, its stage and what is next.</p>
        </div>
      </div>
      <EmptyState title="In progress">
        This screen is still being built. No projects are listed yet.
      </EmptyState>
    </>
  );
}
