"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { TERABOX_SHARE_DOMAINS } from "@/lib/terabox/domains";
import { isSubtitleFile } from "@/lib/terabox/subtitle";
import type {
  BatchResolveEntry,
  ResolveShareResult,
  TeraBoxFileItem,
} from "@/lib/terabox/types";
import { ExportModal } from "./ExportModal";
import { FileExplorer } from "./FileExplorer";
import { HistoryDrawer, type HistoryItem } from "./HistoryDrawer";
import {
  ClipboardIcon,
  HistoryIcon,
  InstallIcon,
  MoonIcon,
  SunIcon,
} from "./Icons";
import { ImagePreviewModal } from "./ImagePreviewModal";
import { MediaPreviewModal } from "./MediaPreviewModal";
import { TurnstileWidget } from "./TurnstileWidget";
import { VideoPlayerModal } from "./VideoPlayerModal";

interface HealthPayload {
  status: "ready" | "unconfigured";
  cookiePool: { total: number; healthy: number; coolingDown: number };
  fallbackEnabled: boolean;
  turnstileEnabled: boolean;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface SavedSessionState {
  inputMode: "single" | "batch";
  rawInput: string;
  batchEntries: BatchResolveEntry[];
  activeEntryIndex: number;
}

const HISTORY_STORAGE_KEY = "tbdler-history-v1";
const SESSION_STORAGE_KEY = "tbdler-session-v1";
const THEME_STORAGE_KEY = "tbdler-theme";
const MAX_HISTORY_ITEMS = 30;

export function DownloaderWorkspace() {
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const initHandledRef = useRef(false);
  const suppressSessionSaveRef = useRef(false);
  const resolveLinksRef = useRef<(overrideInput?: string, overridePwd?: string) => Promise<void>>(
    async () => {}
  );
  const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [inputMode, setInputMode] = useState<"single" | "batch">("single");
  const [rawInput, setRawInput] = useState("");
  const [passcode, setPasscode] = useState("");
  const [showPasscode, setShowPasscode] = useState(false);

  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);

  const [loading, setLoading] = useState(false);
  const [loadingFolder, setLoadingFolder] = useState(false);
  const [zipBusy, setZipBusy] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [invalidUrls, setInvalidUrls] = useState<string[]>([]);
  const [batchEntries, setBatchEntries] = useState<BatchResolveEntry[]>([]);
  const [activeEntryIndex, setActiveEntryIndex] = useState(0);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [playingItem, setPlayingItem] = useState<TeraBoxFileItem | null>(null);
  const [previewImageIndex, setPreviewImageIndex] = useState<number | null>(null);
  const [previewMediaItem, setPreviewMediaItem] = useState<TeraBoxFileItem | null>(null);
  const [exportItem, setExportItem] = useState<TeraBoxFileItem | null>(null);
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const persistHistory = useCallback((entries: BatchResolveEntry[]) => {
    const successes = entries.filter((e): e is BatchResolveEntry & { data: ResolveShareResult } =>
      Boolean(e.ok && e.data)
    );
    if (successes.length === 0) return;

    setHistory((prev) => {
      const map = new Map<string, HistoryItem>();
      for (const s of successes) {
        map.set(s.inputUrl, {
          url: s.inputUrl,
          title: s.data.title,
          fileCount: s.data.items.length,
          savedAt: s.data.resolvedAt,
        });
      }
      for (const old of prev) {
        if (!map.has(old.url)) map.set(old.url, old);
      }
      const next = Array.from(map.values()).slice(0, MAX_HISTORY_ITEMS);
      try {
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore quota errors
      }
      return next;
    });
  }, []);

  const resolveLinks = useCallback(
    async (overrideInput?: string, overridePwd?: string) => {
      const payloadInput = (overrideInput ?? rawInput).trim();
      const effectivePwd = (overridePwd ?? passcode).trim();
      if (!payloadInput) {
        setErrorBanner("Paste at least one TeraBox share link before fetching.");
        inputRef.current?.focus();
        return;
      }

      if (turnstileSiteKey && !turnstileToken) {
        setErrorBanner("Complete the Cloudflare verification check first.");
        return;
      }

      setLoading(true);
      setErrorBanner(null);
      setInvalidUrls([]);

      try {
        const res = await fetch("/api/resolve", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            urls: payloadInput,
            pwd: effectivePwd || undefined,
            turnstileToken: turnstileToken || undefined,
          }),
        });

        const data = (await res.json()) as {
          results?: BatchResolveEntry[];
          invalidUrls?: string[];
          error?: { code: string; message: string };
        };

        if (!res.ok) {
          setErrorBanner(data.error?.message || "Failed to resolve the TeraBox link.");
          setInvalidUrls(data.invalidUrls ?? []);
          return;
        }

        const entries = data.results ?? [];
        suppressSessionSaveRef.current = false;
        setBatchEntries(entries);
        setInvalidUrls(data.invalidUrls ?? []);

        const firstOk = entries.findIndex((e) => e.ok);
        setActiveEntryIndex(firstOk >= 0 ? firstOk : 0);
        persistHistory(entries);
      } catch {
        setErrorBanner("Network error while contacting the server. Try again.");
      } finally {
        setLoading(false);
        if (turnstileSiteKey) {
          setTurnstileReset((n) => n + 1);
        }
      }
    },
    [rawInput, passcode, turnstileSiteKey, turnstileToken, persistHistory]
  );

  resolveLinksRef.current = resolveLinks;

  // Confirm before refresh/close when links, results, or ZIP work are active
  useEffect(() => {
    const hasActiveWork =
      rawInput.trim().length > 0 || batchEntries.length > 0 || loading || zipBusy;
    if (!hasActiveWork) return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [rawInput, batchEntries.length, loading, zipBusy]);

  // Persist active workspace in sessionStorage so an accidental refresh survives once
  useEffect(() => {
    if (!initHandledRef.current || suppressSessionSaveRef.current) return;
    try {
      if (!rawInput.trim() && batchEntries.length === 0) {
        sessionStorage.removeItem(SESSION_STORAGE_KEY);
      } else {
        const payload: SavedSessionState = {
          inputMode,
          rawInput,
          batchEntries,
          activeEntryIndex,
        };
        sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(payload));
      }
    } catch {
      // ignore storage limits
    }
  }, [inputMode, rawInput, batchEntries, activeEntryIndex]);

  useEffect(() => {
    const current = document.documentElement.getAttribute("data-theme");
    if (current === "dark" || current === "light") {
      setTheme(current);
    }

    try {
      const saved = localStorage.getItem(HISTORY_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as HistoryItem[];
        if (Array.isArray(parsed)) setHistory(parsed);
      }
    } catch {
      // ignore corrupted storage
    }

    if (!initHandledRef.current) {
      initHandledRef.current = true;
      const params = new URLSearchParams(window.location.search);
      const sharedUrl = params.get("url")?.trim();
      const sharedPwd = params.get("pwd")?.trim() ?? "";

      if (sharedUrl) {
        setInputMode(sharedUrl.includes("\n") ? "batch" : "single");
        setRawInput(sharedUrl);
        if (sharedPwd) {
          setPasscode(sharedPwd);
          setShowPasscode(true);
        }
        if (!turnstileSiteKey) {
          void resolveLinksRef.current(sharedUrl, sharedPwd);
        }
      } else {
        try {
          const savedSession = sessionStorage.getItem(SESSION_STORAGE_KEY);
          if (savedSession) {
            // Consume saved session on first refresh so the second refresh starts empty
            sessionStorage.removeItem(SESSION_STORAGE_KEY);
            suppressSessionSaveRef.current = true;

            const parsed = JSON.parse(savedSession) as SavedSessionState;
            if (parsed.inputMode === "single" || parsed.inputMode === "batch") {
              setInputMode(parsed.inputMode);
            }
            if (typeof parsed.rawInput === "string") setRawInput(parsed.rawInput);
            if (Array.isArray(parsed.batchEntries)) {
              const hasBrokenFiles = parsed.batchEntries.some((entry) =>
                entry.data?.items.some((it) => !it.isDir && !it.proxyUrl)
              );
              if (hasBrokenFiles && parsed.rawInput?.trim() && !turnstileSiteKey) {
                void resolveLinksRef.current(parsed.rawInput);
              } else {
                setBatchEntries(parsed.batchEntries);
              }
            }
            if (typeof parsed.activeEntryIndex === "number") {
              setActiveEntryIndex(parsed.activeEntryIndex);
            }
          }
        } catch {
          // ignore corrupted session
        }
      }
    }

    fetch("/api/health")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: HealthPayload | null) => {
        if (data) setHealth(data);
      })
      .catch(() => {
        // non-blocking
      });

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // ignore in unsupported contexts
      });
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    return () => window.removeEventListener("beforeinstallprompt", onBeforeInstall);
  }, [turnstileSiteKey]);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }

  async function handleNavigateDir(dirPath: string) {
    const active = batchEntries[activeEntryIndex];
    if (!active?.data) return;

    setLoadingFolder(true);
    setErrorBanner(null);
    try {
      const res = await fetch("/api/folder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: active.data.inputUrl,
          dir: dirPath,
          pwd: passcode.trim() || undefined,
        }),
      });
      const json = (await res.json()) as {
        data?: ResolveShareResult;
        error?: { message: string };
      };
      if (!res.ok || !json.data) {
        setErrorBanner(json.error?.message || "Could not open this folder.");
        return;
      }

      setBatchEntries((prev) =>
        prev.map((entry, idx) =>
          idx === activeEntryIndex ? { ...entry, ok: true, data: json.data } : entry
        )
      );
    } catch {
      setErrorBanner("Network error while loading folder.");
    } finally {
      setLoadingFolder(false);
    }
  }

  async function handlePasteClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setRawInput(text);
        if (text.includes("\n")) {
          setInputMode("batch");
        }
        setErrorBanner(null);
      }
    } catch {
      setErrorBanner("Clipboard access was blocked. Paste manually with Ctrl+V or Cmd+V.");
    }
  }

  async function handleInstallPwa() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const result = await installPrompt.userChoice;
    if (result.outcome === "accepted") {
      setInstallPrompt(null);
    }
  }

  function removeHistoryItem(url: string) {
    setHistory((prev) => {
      const next = prev.filter((item) => item.url !== url);
      try {
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }

  function clearHistory() {
    setHistory([]);
    try {
      localStorage.removeItem(HISTORY_STORAGE_KEY);
    } catch {
      // ignore
    }
  }

  function handleResetWorkspace() {
    setRawInput("");
    setBatchEntries([]);
    setErrorBanner(null);
    setInvalidUrls([]);
    try {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
      if (window.location.search) {
        window.history.replaceState({}, "", window.location.pathname);
      }
    } catch {
      // ignore
    }
  }

  const activeEntry = batchEntries[activeEntryIndex] ?? null;
  const activeImages =
    activeEntry?.data?.items.filter((item) => !item.isDir && item.category === "image") ?? [];
  const activeSubtitles =
    activeEntry?.data?.items.filter((item) => !item.isDir && isSubtitleFile(item.name)) ?? [];

  function handlePreviewImage(item: TeraBoxFileItem) {
    const idx = activeImages.findIndex((img) => img.fsId === item.fsId && img.path === item.path);
    setPreviewImageIndex(idx >= 0 ? idx : 0);
  }

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg-page)] text-[var(--ink-primary)]">
      <header className="apple-nav-blur sticky top-0 z-40 border-b border-[var(--border-subtle)]">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <a
            href="#main-workspace"
            onClick={handleResetWorkspace}
            className="apple-display inline-flex min-h-[44px] items-center text-base font-semibold tracking-tight text-[var(--ink-primary)]"
          >
            TBDLER
          </a>

          <nav aria-label="Workspace tools" className="flex items-center gap-1.5 sm:gap-2">
            {installPrompt && (
              <button
                type="button"
                onClick={handleInstallPwa}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-surface-hover)]"
              >
                <InstallIcon width={16} height={16} />
                <span className="hidden sm:inline">Install App</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              aria-label="Open local history"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-surface)]"
            >
              <HistoryIcon width={17} height={17} />
              <span>History{history.length > 0 ? ` (${history.length})` : ""}</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-surface)]"
            >
              {theme === "dark" ? <SunIcon width={18} height={18} /> : <MoonIcon width={18} height={18} />}
            </button>
          </nav>
        </div>
      </header>

      <main
        id="main-workspace"
        className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-10 px-4 py-10 sm:px-6 sm:py-16"
      >
        <section className="mx-auto w-full max-w-2xl text-center">
          <h1
            className="apple-display font-semibold text-[var(--ink-primary)]"
            style={{ fontSize: "clamp(2rem, 5vw, 3.25rem)", lineHeight: 1.08 }}
          >
            TeraBox links, ready to download or stream.
          </h1>
          <p className="mx-auto mt-3.5 max-w-xl text-base leading-relaxed text-[var(--ink-secondary)]">
            Paste one link or a batch of links to browse folders, preview media in the browser, download entire folders as ZIP, or export to IDM, Aria2, and VLC.
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void resolveLinks();
            }}
            className="mt-8 rounded-[20px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-left sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] p-1"
                role="tablist"
                aria-label="Input mode"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={inputMode === "single"}
                  onClick={() => setInputMode("single")}
                  className={`min-h-[38px] rounded-lg px-3.5 text-xs font-medium transition-colors ${
                    inputMode === "single"
                      ? "bg-[var(--ink-primary)] text-[var(--bg-page)]"
                      : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  Single Link
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={inputMode === "batch"}
                  onClick={() => setInputMode("batch")}
                  className={`min-h-[38px] rounded-lg px-3.5 text-xs font-medium transition-colors ${
                    inputMode === "batch"
                      ? "bg-[var(--ink-primary)] text-[var(--bg-page)]"
                      : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  Batch (up to 10)
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowPasscode((s) => !s)}
                  aria-expanded={showPasscode}
                  className="min-h-[44px] rounded-lg px-2.5 text-xs font-medium text-[var(--accent)] hover:underline"
                >
                  {showPasscode ? "Hide Passcode" : "Add Passcode"}
                </button>
                <button
                  type="button"
                  onClick={handlePasteClipboard}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3.5 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-surface-hover)]"
                >
                  <ClipboardIcon width={15} height={15} />
                  <span>Paste</span>
                </button>
              </div>
            </div>

            <div className="mt-4">
              <label
                htmlFor="terabox-url-input"
                className="block text-xs font-medium text-[var(--ink-secondary)]"
              >
                {inputMode === "single"
                  ? "TeraBox share URL"
                  : "TeraBox share URLs (one link per line, max 10)"}
              </label>

              {inputMode === "single" ? (
                <input
                  id="terabox-url-input"
                  ref={(el) => {
                    inputRef.current = el;
                  }}
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  value={rawInput}
                  onChange={(e) => setRawInput(e.target.value)}
                  placeholder="https://1024terabox.com/s/..."
                  className="mt-1.5 min-h-[48px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] px-4 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-secondary)]"
                />
              ) : (
                <textarea
                  id="terabox-url-input"
                  ref={(el) => {
                    inputRef.current = el;
                  }}
                  rows={4}
                  spellCheck={false}
                  value={rawInput}
                  onChange={(e) => setRawInput(e.target.value)}
                  placeholder={"https://terabox.com/s/...\nhttps://1024terabox.com/s/..."}
                  className="mt-1.5 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] p-3.5 text-sm leading-relaxed text-[var(--ink-primary)] placeholder:text-[var(--ink-secondary)]"
                />
              )}
            </div>

            {showPasscode && (
              <div className="mt-3">
                <label
                  htmlFor="terabox-passcode"
                  className="block text-xs font-medium text-[var(--ink-secondary)]"
                >
                  Share passcode (optional)
                </label>
                <input
                  id="terabox-passcode"
                  type="text"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Enter 4-character passcode if required"
                  className="mt-1.5 min-h-[44px] w-full max-w-xs rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3.5 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-secondary)]"
                />
              </div>
            )}

            <TurnstileWidget
              siteKey={turnstileSiteKey}
              theme={theme}
              resetSignal={turnstileReset}
              onToken={setTurnstileToken}
            />

            <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-[var(--ink-secondary)]">
                Supports {TERABOX_SHARE_DOMAINS.length} TeraBox mirror domains.
              </p>
              <button
                type="submit"
                disabled={loading}
                className="min-h-[46px] rounded-full bg-[var(--accent)] px-7 text-sm font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-60"
              >
                {loading ? "Fetching Files..." : "Fetch Files"}
              </button>
            </div>
          </form>
        </section>

        {errorBanner && (
          <div
            role="alert"
            className="mx-auto w-full max-w-3xl rounded-2xl border border-[var(--danger-border)] bg-[var(--danger-bg)] px-5 py-4 text-sm text-[var(--danger-ink)]"
          >
            <p className="font-medium">{errorBanner}</p>
            {invalidUrls.length > 0 && (
              <p className="mt-1.5 text-xs opacity-90">
                Ignored invalid entries: {invalidUrls.join(", ")}
              </p>
            )}
          </div>
        )}

        {loading && (
          <section
            role="status"
            aria-live="polite"
            className="rounded-[20px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center"
          >
            <p className="text-sm font-medium text-[var(--ink-primary)]">
              Resolving TeraBox share links...
            </p>
            <p className="mt-1 text-xs text-[var(--ink-secondary)]">
              Reading folder metadata, direct CDN links, and video streams.
            </p>
          </section>
        )}

        {!loading && batchEntries.length > 0 && (
          <div className="space-y-4">
            {batchEntries.length > 1 && (
              <div
                className="flex flex-wrap gap-2"
                role="tablist"
                aria-label="Resolved links"
              >
                {batchEntries.map((entry, idx) => {
                  const selected = idx === activeEntryIndex;
                  const label = entry.data?.title || entry.inputUrl;
                  return (
                    <button
                      key={`${entry.inputUrl}-${idx}`}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setActiveEntryIndex(idx)}
                      className={`min-h-[44px] max-w-xs truncate rounded-full px-4 text-xs font-medium transition-colors ${
                        selected
                          ? "bg-[var(--accent)] text-[var(--accent-ink)]"
                          : entry.ok
                            ? "border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-surface-hover)]"
                            : "border border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-ink)]"
                      }`}
                    >
                      {entry.ok ? label : `Failed: ${label}`}
                    </button>
                  );
                })}
              </div>
            )}

            {activeEntry?.ok && activeEntry.data ? (
              <FileExplorer
                share={activeEntry.data}
                passcode={passcode.trim() || undefined}
                loadingFolder={loadingFolder}
                onNavigateDir={handleNavigateDir}
                onPlayVideo={setPlayingItem}
                onPreviewImage={handlePreviewImage}
                onPreviewMedia={setPreviewMediaItem}
                onOpenExport={setExportItem}
                onZipBusyChange={setZipBusy}
              />
            ) : activeEntry?.error ? (
              <section
                role="alert"
                className="rounded-[20px] border border-[var(--danger-border)] bg-[var(--danger-bg)] p-6 text-sm text-[var(--danger-ink)]"
              >
                <p className="font-semibold">Could not resolve {activeEntry.inputUrl}</p>
                <p className="mt-1">{activeEntry.error.message}</p>
              </section>
            ) : null}
          </div>
        )}

        {!loading && batchEntries.length === 0 && (
          <section
            aria-label="Getting started"
            className="grid gap-4 border-t border-[var(--border-subtle)] pt-8 md:grid-cols-3"
          >
            <div className="md:col-span-2">
              <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
                Supported Domains
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-[var(--ink-secondary)]">
                {TERABOX_SHARE_DOMAINS.join(", ")}
              </p>
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
                Resolver Status
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-[var(--ink-secondary)]">
                {health === null
                  ? "Checking server configuration..."
                  : health.status === "ready"
                    ? `Active (${health.cookiePool.healthy}/${health.cookiePool.total} session cookies ready${health.fallbackEnabled ? ", fallback API enabled" : ""}).`
                    : "Server needs TERABOX_NDUS_COOKIES or TERABOX_FALLBACK_API_URL configured in environment variables."}
              </p>
            </div>
          </section>
        )}
      </main>

      <footer className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex max-w-5xl flex-col gap-2 px-4 py-5 text-xs text-[var(--ink-secondary)] sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>
            TBDLER is an independent web utility and is not affiliated with TeraBox. Only download files you have permission to access.
          </p>
          <a
            href="https://github.com/Rifgz24/TBDLER"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center font-medium text-[var(--accent)] hover:underline sm:min-h-0"
          >
            GitHub Repository
          </a>
        </div>
      </footer>

      <VideoPlayerModal
        item={playingItem}
        folderSubtitles={activeSubtitles}
        onClose={() => setPlayingItem(null)}
      />
      <ImagePreviewModal
        images={activeImages}
        activeIndex={previewImageIndex}
        onChangeIndex={setPreviewImageIndex}
        onClose={() => setPreviewImageIndex(null)}
        onOpenExport={setExportItem}
      />
      <MediaPreviewModal
        item={previewMediaItem}
        onClose={() => setPreviewMediaItem(null)}
        onOpenExport={setExportItem}
      />
      <ExportModal item={exportItem} onClose={() => setExportItem(null)} />
      <HistoryDrawer
        open={historyOpen}
        items={history}
        onClose={() => setHistoryOpen(false)}
        onSelect={(url) => {
          setInputMode("single");
          setRawInput(url);
          void resolveLinks(url);
        }}
        onRemove={removeHistoryItem}
        onClearAll={clearHistory}
      />
    </div>
  );
}
