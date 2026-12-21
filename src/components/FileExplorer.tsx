"use client";

import { useMemo, useState } from "react";
import { formatBytes } from "@/lib/terabox/domains";
import { buildBatchAria2Script, buildBatchLinkList } from "@/lib/terabox/export";
import type {
  FileCategory,
  ResolveShareResult,
  TeraBoxFileItem,
} from "@/lib/terabox/types";
import {
  ArchiveIcon,
  AudioIcon,
  CheckIcon,
  ChevronRightIcon,
  CopyIcon,
  DownloadIcon,
  EyeIcon,
  FileIcon,
  FolderIcon,
  ImageIcon,
  PlayIcon,
  QrIcon,
  SearchIcon,
  VideoIcon,
} from "./Icons";

interface FileExplorerProps {
  share: ResolveShareResult;
  loadingFolder: boolean;
  onNavigateDir: (dirPath: string) => void;
  onPlayVideo: (item: TeraBoxFileItem) => void;
  onPreviewImage: (item: TeraBoxFileItem) => void;
  onOpenExport: (item: TeraBoxFileItem) => void;
}

type CategoryFilter = "all" | FileCategory;
type SortMode = "name" | "size-desc" | "size-asc";

function CategoryGlyph({ category }: { category: FileCategory }) {
  switch (category) {
    case "folder":
      return <FolderIcon width={20} height={20} />;
    case "video":
      return <VideoIcon width={20} height={20} />;
    case "image":
      return <ImageIcon width={20} height={20} />;
    case "audio":
      return <AudioIcon width={20} height={20} />;
    case "archive":
      return <ArchiveIcon width={20} height={20} />;
    default:
      return <FileIcon width={20} height={20} />;
  }
}

export function FileExplorer({
  share,
  loadingFolder,
  onNavigateDir,
  onPlayVideo,
  onPreviewImage,
  onOpenExport,
}: FileExplorerProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const [sortMode, setSortMode] = useState<SortMode>("name");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [brokenThumbs, setBrokenThumbs] = useState<Set<string>>(new Set());
  const [batchFeedback, setBatchFeedback] = useState<string>("");

  const breadcrumbs = useMemo(() => {
    const clean = share.dir && share.dir !== "/" ? share.dir.replace(/^\/+|\/+$/g, "") : "";
    const segments = clean ? clean.split("/") : [];
    const crumbs: { label: string; path: string }[] = [{ label: "Root", path: "/" }];
    let acc = "";
    for (const seg of segments) {
      acc += `/${seg}`;
      crumbs.push({ label: seg, path: acc });
    }
    return crumbs;
  }, [share.dir]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: share.items.length };
    for (const item of share.items) {
      counts[item.category] = (counts[item.category] ?? 0) + 1;
    }
    return counts;
  }, [share.items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = share.items.filter((item) => {
      if (categoryFilter !== "all" && item.category !== categoryFilter) {
        return false;
      }
      if (q && !item.name.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      if (sortMode === "size-desc") return b.size - a.size;
      if (sortMode === "size-asc") return a.size - b.size;
      return a.name.localeCompare(b.name);
    });
  }, [share.items, searchQuery, categoryFilter, sortMode]);

  const selectableFiles = useMemo(
    () => filteredItems.filter((item) => !item.isDir),
    [filteredItems]
  );

  const selectedItems = useMemo(
    () => share.items.filter((item) => !item.isDir && selectedIds.has(item.fsId)),
    [share.items, selectedIds]
  );

  function toggleItem(fsId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(fsId)) {
        next.delete(fsId);
      } else {
        next.add(fsId);
      }
      return next;
    });
  }

  function toggleAllVisible() {
    const allSelected =
      selectableFiles.length > 0 &&
      selectableFiles.every((item) => selectedIds.has(item.fsId));

    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(selectableFiles.map((item) => item.fsId)));
    }
  }

  async function copyBatch(kind: "links" | "aria2") {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const text =
      kind === "aria2"
        ? buildBatchAria2Script(selectedItems, origin)
        : buildBatchLinkList(selectedItems, origin);
    if (!text) return;

    try {
      await navigator.clipboard.writeText(text);
      setBatchFeedback(
        kind === "aria2"
          ? `Copied ${selectedItems.length} Aria2 commands`
          : `Copied ${selectedItems.length} download links`
      );
      window.setTimeout(() => setBatchFeedback(""), 2200);
    } catch {
      setBatchFeedback("Clipboard permission blocked by browser.");
    }
  }

  const filterChips: { id: CategoryFilter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "video", label: "Video" },
    { id: "image", label: "Image" },
    { id: "audio", label: "Audio" },
    { id: "archive", label: "Archive" },
    { id: "document", label: "Document" },
    { id: "folder", label: "Folder" },
  ];

  return (
    <section
      aria-label="Resolved files"
      className="rounded-[20px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-6"
    >
      <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] pb-4 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <h2 className="apple-display truncate text-xl font-semibold text-[var(--ink-primary)] sm:text-2xl">
            {share.title}
          </h2>
          <nav
            aria-label="Folder breadcrumbs"
            className="mt-1.5 flex flex-wrap items-center gap-1 text-xs text-[var(--ink-secondary)]"
          >
            {breadcrumbs.map((crumb, index) => {
              const isLast = index === breadcrumbs.length - 1;
              return (
                <span key={crumb.path} className="inline-flex items-center gap-1">
                  {index > 0 && <ChevronRightIcon width={14} height={14} />}
                  <button
                    type="button"
                    disabled={isLast || loadingFolder}
                    onClick={() => onNavigateDir(crumb.path)}
                    className={`rounded px-1.5 py-1 transition-colors ${
                      isLast
                        ? "font-semibold text-[var(--ink-primary)]"
                        : "text-[var(--accent)] hover:underline"
                    }`}
                  >
                    {crumb.label}
                  </button>
                </span>
              );
            })}
          </nav>
        </div>

        <p className="shrink-0 text-xs tabular-nums text-[var(--ink-secondary)]">
          {share.items.length} {share.items.length === 1 ? "item" : "items"} · Source:{" "}
          {share.provider === "cookie-pool" ? "Direct Session" : "Fallback API"}
        </p>
      </div>

      <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1 max-w-md">
          <label htmlFor="folder-search" className="sr-only">
            Search files in this folder
          </label>
          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--ink-secondary)]">
            <SearchIcon width={16} height={16} />
          </span>
          <input
            id="folder-search"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search files by name..."
            className="min-h-[44px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] pl-10 pr-4 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-secondary)]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="sort-files" className="text-xs font-medium text-[var(--ink-secondary)]">
            Sort
          </label>
          <select
            id="sort-files"
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            className="min-h-[44px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 text-sm text-[var(--ink-primary)]"
          >
            <option value="name">Name (A-Z)</option>
            <option value="size-desc">Largest first</option>
            <option value="size-asc">Smallest first</option>
          </select>

          {selectableFiles.length > 1 && (
            <button
              type="button"
              onClick={toggleAllVisible}
              className="min-h-[44px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3.5 text-sm font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-surface-hover)]"
            >
              {selectableFiles.every((f) => selectedIds.has(f.fsId))
                ? "Unselect All"
                : "Select All Files"}
            </button>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Filter by file type">
        {filterChips.map((chip) => {
          const count = categoryCounts[chip.id] ?? 0;
          if (chip.id !== "all" && count === 0) return null;
          const active = categoryFilter === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              aria-pressed={active}
              onClick={() => setCategoryFilter(chip.id)}
              className={`min-h-[40px] rounded-full px-3.5 text-xs font-medium transition-colors ${
                active
                  ? "bg-[var(--ink-primary)] text-[var(--bg-page)]"
                  : "border border-[var(--border-subtle)] bg-[var(--bg-page)] text-[var(--ink-primary)] hover:bg-[var(--bg-surface-hover)]"
              }`}
            >
              {chip.label} ({count})
            </button>
          );
        })}
      </div>

      {selectedItems.length > 0 && (
        <div
          role="region"
          aria-label="Batch selection actions"
          className="mt-4 flex flex-col gap-2.5 rounded-xl border border-[var(--accent)] bg-[var(--accent-tint)] p-3.5 sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="text-sm font-medium text-[var(--ink-primary)]">
            {selectedItems.length} {selectedItems.length === 1 ? "file" : "files"} selected
            {batchFeedback ? `: ${batchFeedback}` : ""}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => copyBatch("links")}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-xs font-medium text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)]"
            >
              {batchFeedback.includes("links") ? (
                <CheckIcon width={15} height={15} />
              ) : (
                <CopyIcon width={15} height={15} />
              )}
              <span>Copy Links</span>
            </button>
            <button
              type="button"
              onClick={() => copyBatch("aria2")}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-page)] px-4 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-surface-hover)]"
            >
              <span>Copy Aria2 Script</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="min-h-[44px] rounded-full px-3 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      <div className="mt-4">
        {loadingFolder ? (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl bg-[var(--bg-page)] p-8 text-center text-sm text-[var(--ink-secondary)]"
          >
            Loading folder contents...
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="rounded-xl bg-[var(--bg-page)] p-8 text-center">
            <p className="text-sm font-medium text-[var(--ink-primary)]">
              No files match your filter.
            </p>
            <p className="mt-1 text-xs text-[var(--ink-secondary)]">
              Reset your search query or switch back to All file types.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setCategoryFilter("all");
              }}
              className="mt-3 min-h-[44px] rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-surface-hover)]"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <ul className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)]">
            {filteredItems.map((item) => {
              const checked = selectedIds.has(item.fsId);
              return (
                <li
                  key={`${item.fsId}-${item.path}`}
                  className="flex flex-col gap-3 p-3.5 transition-colors hover:bg-[var(--bg-surface)] md:flex-row md:items-center md:justify-between"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    {!item.isDir ? (
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleItem(item.fsId)}
                        aria-label={`Select ${item.name}`}
                        className="h-5 w-5 shrink-0 rounded accent-[var(--accent)]"
                      />
                    ) : (
                      <span className="h-5 w-5 shrink-0" aria-hidden="true" />
                    )}

                    <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[var(--bg-surface)] text-[var(--ink-secondary)]">
                      {item.thumbnail && !brokenThumbs.has(item.fsId) ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.thumbnail}
                          alt={`Thumbnail for ${item.name}`}
                          width={48}
                          height={48}
                          loading="lazy"
                          onError={() =>
                            setBrokenThumbs((prev) => new Set(prev).add(item.fsId))
                          }
                          className="h-12 w-12 object-cover"
                        />
                      ) : (
                        <CategoryGlyph category={item.category} />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      {item.isDir ? (
                        <button
                          type="button"
                          onClick={() => onNavigateDir(item.path)}
                          className="block max-w-full truncate text-left text-sm font-semibold text-[var(--accent)] hover:underline"
                        >
                          {item.name}
                        </button>
                      ) : item.category === "image" ? (
                        <button
                          type="button"
                          onClick={() => onPreviewImage(item)}
                          className="block max-w-full truncate text-left text-sm font-medium text-[var(--ink-primary)] hover:text-[var(--accent)] hover:underline"
                        >
                          {item.name}
                        </button>
                      ) : item.category === "video" ? (
                        <button
                          type="button"
                          onClick={() => onPlayVideo(item)}
                          className="block max-w-full truncate text-left text-sm font-medium text-[var(--ink-primary)] hover:text-[var(--accent)] hover:underline"
                        >
                          {item.name}
                        </button>
                      ) : (
                        <p className="truncate text-sm font-medium text-[var(--ink-primary)]">
                          {item.name}
                        </p>
                      )}
                      <p className="mt-0.5 text-xs tabular-nums text-[var(--ink-secondary)]">
                        {item.isDir
                          ? "Folder"
                          : `${formatBytes(item.size)} · ${item.category}`}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pl-8 md:pl-0">
                    {item.isDir ? (
                      <button
                        type="button"
                        onClick={() => onNavigateDir(item.path)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-xs font-medium text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)]"
                      >
                        <FolderIcon width={15} height={15} />
                        <span>Open Folder</span>
                      </button>
                    ) : (
                      <>
                        {item.category === "image" && (
                          <button
                            type="button"
                            onClick={() => onPreviewImage(item)}
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-surface-hover)]"
                          >
                            <EyeIcon width={15} height={15} />
                            <span>Preview</span>
                          </button>
                        )}
                        {item.category === "video" && (
                          <button
                            type="button"
                            onClick={() => onPlayVideo(item)}
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-surface-hover)]"
                          >
                            <PlayIcon width={14} height={14} />
                            <span>Watch</span>
                          </button>
                        )}
                        {item.dlink && (
                          <a
                            href={item.dlink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-xs font-medium text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)]"
                          >
                            <DownloadIcon width={15} height={15} />
                            <span>Direct</span>
                          </a>
                        )}
                        {item.proxyUrl && (
                          <a
                            href={item.proxyUrl}
                            download={item.name}
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-surface-hover)]"
                          >
                            <span>Proxy</span>
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenExport(item)}
                          aria-label={`QR code and download manager export for ${item.name}`}
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-surface-hover)]"
                        >
                          <QrIcon width={16} height={16} />
                          <span className="hidden sm:inline">QR / Export</span>
                        </button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
