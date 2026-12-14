"use client";

import { useEffect, useRef, useState } from "react";
import type { AddSavedResult, SavedItem } from "../actions";

/**
 * A dropdown of saved names with a "+ Add ..." button beside it that saves a
 * new name to its table and selects it - the form's Article and
 * Vendor/Supplier fields. The list lives in the parent so a name added or
 * deleted here is reflected everywhere the form uses it.
 */
export function SavedListField({
  id,
  label,
  noun,
  required = false,
  items,
  setItems,
  value,
  onChange,
  add,
  deleteTool,
  error,
  selectRef,
}: {
  id: string;
  label: string;
  /** Lower-case name of one item, for placeholders and messages: "article", "vendor/supplier". */
  noun: string;
  required?: boolean;
  items: SavedItem[];
  setItems: React.Dispatch<React.SetStateAction<SavedItem[]>>;
  /** The selected id as a string; "" = none. */
  value: string;
  onChange: (value: string) => void;
  add: (name: string) => Promise<AddSavedResult>;
  /** The delete control for the selected item; call `onDeleted` once it's gone. */
  deleteTool?: (item: SavedItem, onDeleted: () => void) => React.ReactNode;
  error?: string;
  selectRef?: (el: HTMLSelectElement | null) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [saving, setSaving] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const newNameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (adding) newNameRef.current?.focus();
  }, [adding]);

  const selected = items.find((i) => String(i.id) === value) ?? null;
  const errorId = error ? `${id}-error` : undefined;
  const addErrorId = addError ? `${id}-new-error` : undefined;

  async function save() {
    if (!newName.trim()) {
      setAddError(`Enter the ${noun} name.`);
      newNameRef.current?.focus();
      return;
    }
    setSaving(true);
    setAddError(null);
    const result = await add(newName);
    setSaving(false);
    if (!result.ok) {
      setAddError(result.error);
      return;
    }
    setItems((list) =>
      list.some((i) => i.id === result.item.id) ? list : [...list, result.item].sort((a, b) => a.name.localeCompare(b.name)),
    );
    onChange(String(result.item.id));
    setNewName("");
    setAdding(false);
  }

  function cancel() {
    setAdding(false);
    setNewName("");
    setAddError(null);
  }

  return (
    <div className="rd-field">
      <label htmlFor={id} className="rd-label">
        {label} {required && <span className="rd-required" aria-hidden>*</span>}
      </label>
      <div className="rd-inline">
        <select
          id={id}
          ref={selectRef}
          className="as-input rd-input"
          value={value}
          required={required}
          aria-invalid={!!error || undefined}
          aria-describedby={errorId}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">{items.length ? `Choose ${article(noun)} ${noun}` : `No ${noun}s yet - add one`}</option>
          {items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
        </select>
        {!adding && (
          <button type="button" className="as-btn as-btn-quiet rd-tap" onClick={() => setAdding(true)}>
            + Add {noun}
          </button>
        )}
      </div>
      {!adding && selected && deleteTool && (
        <div className="rd-article-tools">
          {deleteTool(selected, () => {
            setItems((list) => list.filter((i) => i.id !== selected.id));
            onChange("");
          })}
        </div>
      )}
      {adding && (
        <div className="rd-add-article">
          <label htmlFor={`${id}-new`} className="rd-sublabel">
            New {noun} name
          </label>
          <div className="rd-inline">
            <input
              id={`${id}-new`}
              ref={newNameRef}
              className="as-input rd-input"
              value={newName}
              maxLength={120}
              autoComplete="off"
              aria-invalid={!!addError || undefined}
              aria-describedby={addErrorId}
              onChange={(e) => {
                setNewName(e.target.value);
                setAddError(null);
              }}
              onKeyDown={(e) => {
                // Enter saves the name, not the whole form.
                if (e.key === "Enter") {
                  e.preventDefault();
                  void save();
                }
                if (e.key === "Escape") cancel();
              }}
            />
            <button type="button" className="as-btn rd-tap" onClick={() => void save()} disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </button>
            <button type="button" className="as-btn as-btn-quiet rd-tap" onClick={cancel}>
              Cancel
            </button>
          </div>
          {addError && (
            <p id={addErrorId} className="rd-error">
              {addError}
            </p>
          )}
        </div>
      )}
      {error && (
        <p id={errorId} className="rd-error">
          {error}
        </p>
      )}
    </div>
  );
}

function article(noun: string): string {
  return /^[aeiou]/i.test(noun) ? "an" : "a";
}
