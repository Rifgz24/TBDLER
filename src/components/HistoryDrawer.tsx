"use client";

import { useEffect, useRef } from "react";
import { CloseIcon, HistoryIcon, TrashIcon } from "./Icons";

export interface HistoryItem {
  url: string;
  title: string;
  fileCount: number;
  savedAt: string;
}

interface HistoryDrawerProps {
  open: boolean;
  items: HistoryItem[];
  onClose: () => void;
  onSelect: (url: string) => void;
  onRemove: (url: string) => void;
  onClearAll: () => void;
}

export function HistoryDrawer({
  open,
  items,
  onClose,
  onSelect,
  onRemove,
  onClearAll,
}: HistoryDrawerProps) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    closeBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="history-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="flex h-full w-full max-w-md flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-elevated)]"
        style={{ boxShadow: "var(--modal-shadow)" }}
      >
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <HistoryIcon />
            <h2
              id="history-drawer-title"
              className="text-base font-semibold text-[var(--ink-primary)]"
            >
              Local History
            </h2>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close history"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[var(--ink-secondary)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)]"
          >
            <CloseIcon />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {items.length === 0 ? (
            <div className="rounded-2xl bg-[var(--bg-surface)] p-6 text-center">
              <p className="text-sm font-medium text-[var(--ink-primary)]">
                No recent links stored yet.
              </p>
              <p className="mt-1.5 text-xs text-[var(--ink-secondary)]">
                Resolved TeraBox links are saved locally in this browser so you can reopen them in one click.
              </p>
            </div>
          ) : (
            <ul className="space-y-2.5">
              {items.map((entry) => (
                <li
                  key={entry.url}
                  className="flex items-start justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelect(entry.url);
                      onClose();
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className="truncate text-sm font-medium text-[var(--ink-primary)]">
                      {entry.title}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-[var(--ink-secondary)]">
                      {entry.url}
                    </p>
                    <p className="mt-1 text-xs tabular-nums text-[var(--ink-secondary)]">
                      {entry.fileCount} {entry.fileCount === 1 ? "item" : "items"} ·{" "}
                      {new Date(entry.savedAt).toLocaleDateString()}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemove(entry.url)}
                    aria-label={`Remove ${entry.title} from history`}
                    className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-[var(--ink-secondary)] transition-colors hover:bg-[var(--bg-surface-hover)] hover:text-[var(--danger-ink)]"
                  >
                    <TrashIcon width={16} height={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {items.length > 0 && (
          <div className="border-t border-[var(--border-subtle)] p-4">
            <button
              type="button"
              onClick={onClearAll}
              className="w-full min-h-[44px] rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm font-medium text-[var(--danger-ink)] transition-colors hover:bg-[var(--danger-bg)]"
            >
              Clear All History
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
