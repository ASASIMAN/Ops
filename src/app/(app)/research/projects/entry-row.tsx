"use client";

import { useRouter } from "next/navigation";

/**
 * A table row that opens its entry when clicked anywhere on it. The article
 * cell also holds a real link, so the row works from the keyboard and can
 * be opened in a new tab.
 */
export function EntryRow({ href, children }: { href: string; children: React.ReactNode }) {
  const router = useRouter();
  return (
    <tr
      className="rd-row"
      // Start loading the entry as soon as the pointer is on its row, so the click feels instant.
      onPointerEnter={() => router.prefetch(href)}
      onClick={(e) => {
        // Let the link itself (and modified clicks on it) behave normally.
        if ((e.target as HTMLElement).closest("a")) return;
        router.push(href);
      }}
    >
      {children}
    </tr>
  );
}
