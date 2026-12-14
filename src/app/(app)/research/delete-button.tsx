"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteArticleAction, deleteEntryAction, deleteVendorAction, type DeleteResult } from "./actions";

/**
 * A small "Delete" link that asks once, inline, before deleting:
 * "Delete this update? Delete / Cancel".
 */
function ConfirmDelete({
  label,
  question,
  run,
  onDone,
}: {
  label: string;
  question: string;
  run: () => Promise<DeleteResult>;
  onDone: (result: Extract<DeleteResult, { ok: true }>) => void;
}) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!asking) {
    return (
      <button type="button" className="rd-delete-link" onClick={() => setAsking(true)}>
        {label}
      </button>
    );
  }
  return (
    <span className="rd-delete-confirm" role="group" aria-label={question}>
      <span>{question}</span>
      <button
        type="button"
        className="rd-delete-yes"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await run();
            if (!result.ok) {
              setError(result.error);
              return;
            }
            setAsking(false);
            onDone(result);
          })
        }
      >
        {pending ? "Deleting…" : "Delete"}
      </button>
      <button
        type="button"
        className="rd-delete-link"
        disabled={pending}
        onClick={() => {
          setAsking(false);
          setError(null);
        }}
      >
        Cancel
      </button>
      {error && (
        <span className="rd-error" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}

/** Deletes one update; goes to the article's latest remaining update, or back to the list. */
export function DeleteEntryButton({ entryId, onlyUpdate }: { entryId: number; onlyUpdate: boolean }) {
  const router = useRouter();
  return (
    <ConfirmDelete
      label="Delete update"
      question={onlyUpdate ? "Delete this update? It's the only one, so the entry will leave the list." : "Delete this update and its files?"}
      run={() => deleteEntryAction(entryId)}
      onDone={({ next }) => {
        router.replace(next ? `/research/projects/${next}` : "/research/projects");
        router.refresh();
      }}
    />
  );
}

/** Deletes an article, every update for it and all their files. */
export function DeleteArticleButton({
  articleId,
  name,
  updates,
  redirectTo,
  onDeleted,
}: {
  articleId: number;
  name: string;
  updates?: number;
  redirectTo?: string;
  onDeleted?: () => void;
}) {
  const router = useRouter();
  const what = updates === undefined ? "all its updates" : `${updates} ${updates === 1 ? "update" : "updates"}`;
  return (
    <ConfirmDelete
      label="Delete article"
      question={`Delete ${name} with ${what} and files?`}
      run={() => deleteArticleAction(articleId)}
      onDone={() => {
        onDeleted?.();
        if (redirectTo) router.replace(redirectTo);
        router.refresh();
      }}
    />
  );
}

/** Deletes a saved vendor/supplier from the form's list; entries that named it keep everything else. */
export function DeleteVendorButton({ vendorId, name, onDeleted }: { vendorId: number; name: string; onDeleted?: () => void }) {
  const router = useRouter();
  return (
    <ConfirmDelete
      label="Delete vendor/supplier"
      question={`Delete ${name} from the list? Entries that name it keep their notes and files.`}
      run={() => deleteVendorAction(vendorId)}
      onDone={() => {
        onDeleted?.();
        router.refresh();
      }}
    />
  );
}
