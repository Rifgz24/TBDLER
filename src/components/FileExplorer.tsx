"use client";

import { useEffect, useMemo, useRef, useState } from "react";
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

function triggerBrowserDownload(url: string, filename: string) {
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener noreferrer";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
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
  const [batchProgress, setBatchProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const cancelBatchRef = useRef(false);

  useEffect(() => {
    return () => {
      cancelBatchRef.current = true;
    };
  }, []);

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
    () => filteredItems.filter((item) => !item.isDir && Boolean(item.proxyUrl)),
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

  async function startBatchDownload(itemsToDownload: TeraBoxFileItem[]) {
    const queue = itemsToDownload.filter((item) => !item.isDir && item.proxyUrl);
    if (queue.length === 0) return;

    cancelBatchRef.current = false;
    setBatchFeedback("");
    setBatchProgress({ current: 0, total: queue.length });

    for (let i = 0; i < queue.length; i++) {
      if (cancelBatchRef.current) break;
      const item = queue[i];
      setBatchProgress({ current: i + 1, total: queue.length });
      if (item.proxyUrl) {
        triggerBrowserDownload(item.proxyUrl, item.name);
      }
      if (i < queue.length - 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 750));
      }
    }

    const cancelled = cancelBatchRef.current;
    setBatchProgress(null);
    setBatchFeedback(
      cancelled
        ? "Batch download stopped."
        : `Started ${queue.length} ${queue.length === 1 ? "download" : "downloads"}.`
    );
    window.setTimeout(() => setBatchFeedback(""), 3000);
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
          : `Copied ${selectedItems.length} links`
      );
      window.setTimeout(() => setBatchFeedback(""), 2200);
    } catch {
      setBatchFeedback("Clipboard permission blocked.");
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
      className="rounded-[20px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 sm:p-6"
    >
      <div className="flex flex-col gap-2.5 border-b border-[var(--border-subtle)] pb-4 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <h2 className="apple-display break-words text-lg font-semibold text-[var(--ink-primary)] sm:text-2xl">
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

        <div className="flex flex-wrap items-center justify-between gap-2 md:justify-end">
          <p className="text-xs tabular-nums text-[var(--ink-secondary)]">
            {share.items.length} {share.items.length === 1 ? "item" : "items"}
          </p>
          {selectableFiles.length > 1 && (
            <button
              type="button"
              disabled={batchProgress !== null}
              onClick={() => startBatchDownload(selectableFiles)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-60"
            >
              <DownloadIcon width={15} height={15} />
              <span>Download All ({selectableFiles.length})</span>
            </button>
          )}
        </div>
      </div>

      <div className="mt-4 flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1 lg:max-w-md">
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
            placeholder="Search files..."
            className="min-h-[44px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] pl-10 pr-4 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-secondary)]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="sort-files" className="sr-only">
            Sort files
          </label>
          <select
            id="sort-files"
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            className="min-h-[44px] flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 text-sm text-[var(--ink-primary)] sm:flex-none"
          >
            <option value="name">Name (A-Z)</option>
            <option value="size-desc">Largest first</option>
            <option value="size-asc">Smallest first</option>
          </select>

          {selectableFiles.length > 1 && (
            <button
              type="button"
              onClick={toggleAllVisible}
              className="min-h-[44px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3.5 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-surface-hover)] sm:text-sm"
            >
              {selectableFiles.every((f) => selectedIds.has(f.fsId))
                ? "Unselect All"
                : "Select All"}
            </button>
          )}
        </div>
      </div>

      <div
        className="mt-3 flex gap-2 overflow-x-auto pb-1"
        role="group"
        aria-label="Filter by file type"
      >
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
              className={`min-h-[40px] shrink-0 rounded-full px-3.5 text-xs font-medium transition-colors ${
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

      {(selectedItems.length > 0 || batchProgress || batchFeedback) && (
        <div
          role="region"
          aria-label="Batch download actions"
          className="mt-3.5 flex flex-col gap-2.5 rounded-xl border border-[var(--accent)] bg-[var(--accent-tint)] p-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="text-xs font-medium text-[var(--ink-primary)] sm:text-sm">
            {batchProgress
              ? `Downloading ${batchProgress.current} / ${batchProgress.total}...`
              : selectedItems.length > 0
                ? `${selectedItems.length} ${selectedItems.length === 1 ? "file" : "files"} selected${batchFeedback ? `: ${batchFeedback}` : ""}`
                : batchFeedback}
          </p>

          <div className="flex flex-wrap items-center gap-2">
            {batchProgress ? (
              <button
                type="button"
                onClick={() => {
                  cancelBatchRef.current = true;
                }}
                className="min-h-[44px] rounded-full bg-[var(--danger-bg)] px-4 text-xs font-semibold text-[var(--danger-ink)] border border-[var(--danger-border)]"
              >
                Stop Batch
              </button>
            ) : selectedItems.length > 0 ? (
              <>
                <button
                  type="button"
                  onClick={() => startBatchDownload(selectedItems)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)]"
                >
                  <DownloadIcon width={15} height={15} />
                  <span>Download ({selectedItems.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => copyBatch("aria2")}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3.5 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-surface-hover)]"
                >
                  {batchFeedback.includes("Aria2") ? (
                    <CheckIcon width={14} height={14} />
                  ) : (
                    <CopyIcon width={14} height={14} />
                  )}
                  <span>Aria2</span>
                </button>
                <button
                  type="button"
                  onClick={() => copyBatch("links")}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3.5 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-surface-hover)]"
                >
                  <span>Links</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="min-h-[44px] rounded-full px-3 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                >
                  Clear
                </button>
              </>
            ) : null}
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
              const downloadHref = item.proxyUrl || null;
              return (
                <li
                  key={`${item.fsId}-${item.path}`}
                  className="flex flex-col gap-3 p-3 transition-colors hover:bg-[var(--bg-surface)] sm:p-3.5 md:flex-row md:items-center md:justify-between"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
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

                    <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[var(--bg-surface)] text-[var(--ink-secondary)] sm:h-12 sm:w-12">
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
                          className="h-full w-full object-cover"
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
                          className="line-clamp-2 break-words text-left text-sm font-semibold text-[var(--accent)] hover:underline"
                        >
                          {item.name}
                        </button>
                      ) : item.category === "image" ? (
                        <button
                          type="button"
                          onClick={() => onPreviewImage(item)}
                          className="line-clamp-2 break-words text-left text-sm font-medium text-[var(--ink-primary)] hover:text-[var(--accent)] hover:underline"
                        >
                          {item.name}
                        </button>
                      ) : item.category === "video" ? (
                        <button
                          type="button"
                          onClick={() => onPlayVideo(item)}
                          className="line-clamp-2 break-words text-left text-sm font-medium text-[var(--ink-primary)] hover:text-[var(--accent)] hover:underline"
                        >
                          {item.name}
                        </button>
                      ) : (
                        <p className="line-clamp-2 break-words text-sm font-medium text-[var(--ink-primary)]">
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

                  <div className="flex items-center justify-end gap-2 pl-7 md:shrink-0 md:pl-0">
                    {item.isDir ? (
                      <button
                        type="button"
                        onClick={() => onNavigateDir(item.path)}
                        aria-label={`Open folder ${item.name}`}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-xs font-medium text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)]"
                      >
                        <FolderIcon width={15} height={15} />
                        <span>Open</span>
                      </button>
                    ) : (
                      <>
                        {item.category === "image" && (
                          <button
                            type="button"
                            onClick={() => onPreviewImage(item)}
                            title="Preview image"
                            aria-label={`Preview ${item.name}`}
                            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-surface-hover)] md:px-3.5"
                          >
                            <EyeIcon width={16} height={16} />
                            <span className="hidden md:inline">Preview</span>
                          </button>
                        )}
                        {item.category === "video" && (
                          <button
                            type="button"
                            onClick={() => onPlayVideo(item)}
                            title="Watch video"
                            aria-label={`Watch ${item.name}`}
                            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-surface-hover)] md:px-3.5"
                          >
                            <PlayIcon width={15} height={15} />
                            <span className="hidden md:inline">Play</span>
                          </button>
                        )}
                        {downloadHref && (
                          <a
                            href={downloadHref}
                            download={item.name}
                            title={`Download ${item.name}`}
                            aria-label={`Download ${item.name}`}
                            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 text-xs font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] md:px-4"
                          >
                            <DownloadIcon width={16} height={16} />
                            <span className="hidden md:inline">Download</span>
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenExport(item)}
                          title="QR code and export commands"
                          aria-label={`QR code and export for ${item.name}`}
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-surface-hover)] md:px-3.5"
                        >
                          <QrIcon width={16} height={16} />
                          <span className="hidden lg:inline">QR</span>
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
