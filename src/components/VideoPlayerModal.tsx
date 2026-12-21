"use client";

import { useEffect, useRef, useState } from "react";
import type HlsType from "hls.js";
import { convertSrtToVtt } from "@/lib/terabox/subtitle";
import type { TeraBoxFileItem } from "@/lib/terabox/types";
import {
  ArrowLeftIcon,
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  SubtitleIcon,
} from "./Icons";

interface VideoPlayerModalProps {
  item: TeraBoxFileItem | null;
  folderSubtitles?: TeraBoxFileItem[];
  onClose: () => void;
}

const NATIVE_VIDEO_EXTS = new Set(["mp4", "m4v", "webm", "mov"]);

function isBrowserNativeVideo(filename: string): boolean {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  return NATIVE_VIDEO_EXTS.has(ext);
}

type PlaybackMode = "cdn" | "relay" | "hls";

interface ActiveSubtitle {
  label: string;
  url: string;
}

export function VideoPlayerModal({
  item,
  folderSubtitles = [],
  onClose,
}: VideoPlayerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const backBtnRef = useRef<HTMLButtonElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const loadedRef = useRef(false);

  const [mode, setMode] = useState<PlaybackMode>("cdn");
  const [selectedHlsIndex, setSelectedHlsIndex] = useState(0);
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [copiedStream, setCopiedStream] = useState(false);
  const [subtitle, setSubtitle] = useState<ActiveSubtitle | null>(null);
  const [subtitleMenuOpen, setSubtitleMenuOpen] = useState(false);
  const [loadingSub, setLoadingSub] = useState(false);

  const cdnRedirectUrl = item?.proxyUrl ? `${item.proxyUrl}&inline=1&redirect=1` : null;
  const serverRelayUrl = item?.proxyUrl ? `${item.proxyUrl}&inline=1` : null;
  const downloadUrl = item?.proxyUrl ? `${item.proxyUrl}&redirect=1` : null;
  const activeQuality = item?.streamQualities[selectedHlsIndex] ?? null;

  useEffect(() => {
    return () => {
      if (subtitle?.url) URL.revokeObjectURL(subtitle.url);
    };
  }, [subtitle]);

  useEffect(() => {
    if (!item) return;
    setSelectedHlsIndex(0);
    setStatusMessage("");
    setSubtitleMenuOpen(false);
    setSubtitle(null);
    loadedRef.current = false;

    if (item.proxyUrl && isBrowserNativeVideo(item.name)) {
      setMode("cdn");
    } else if (item.streamQualities.length > 0) {
      setMode("hls");
    } else {
      setMode("cdn");
    }
    backBtnRef.current?.focus();
  }, [item]);

  useEffect(() => {
    if (!item) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [item, onClose]);

  const activeSourceUrl =
    mode === "cdn"
      ? cdnRedirectUrl
      : mode === "relay"
        ? serverRelayUrl
        : activeQuality?.url || cdnRedirectUrl;

  useEffect(() => {
    const video = videoRef.current;
    if (!item || !video || !activeSourceUrl) return;

    let hlsInstance: HlsType | null = null;
    let cancelled = false;
    loadedRef.current = false;

    const label =
      mode === "cdn"
        ? "Connecting to CDN stream..."
        : mode === "relay"
          ? "Connecting via server relay..."
          : `Loading HLS ${activeQuality?.label ?? ""}...`;
    setStatusMessage(label);

    const watchdog = window.setTimeout(() => {
      if (cancelled || loadedRef.current) return;
      if (mode === "cdn" && serverRelayUrl) {
        setStatusMessage("CDN stream timed out. Switching to server relay...");
        setMode("relay");
      } else if (mode === "relay" && item.streamQualities.length > 0) {
        setStatusMessage("Relay stream slow or blocked. Trying HLS...");
        setMode("hls");
      } else {
        setStatusMessage(
          "Video is taking too long to buffer in the browser. Use Open Tab, VLC, or Download."
        );
      }
    }, 12_000);

    const isHls = mode === "hls" && Boolean(activeQuality);

    async function attachStream() {
      if (!video || !activeSourceUrl) return;

      if (!isHls) {
        video.src = activeSourceUrl;
        video.load();
        return;
      }

      if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = activeSourceUrl;
        video.load();
        return;
      }

      const HlsModule = await import("hls.js");
      if (cancelled) return;
      const Hls = HlsModule.default;

      if (Hls.isSupported()) {
        hlsInstance = new Hls({ enableWorker: true, lowLatencyMode: false });
        hlsInstance.loadSource(activeSourceUrl);
        hlsInstance.attachMedia(video);
        hlsInstance.on(Hls.Events.MANIFEST_PARSED, () => {
          if (!cancelled) {
            loadedRef.current = true;
            setStatusMessage("");
          }
        });
        hlsInstance.on(Hls.Events.ERROR, (_event, data) => {
          if (!cancelled && data.fatal) {
            if (cdnRedirectUrl && mode === "hls") {
              setStatusMessage(
                "HLS unavailable for this video. Try CDN Fast, Open Tab, or VLC."
              );
            }
          }
        });
      } else if (cdnRedirectUrl) {
        setMode("cdn");
      } else {
        setStatusMessage("Browser does not support HLS. Use Open Tab or VLC.");
      }
    }

    attachStream();

    return () => {
      cancelled = true;
      window.clearTimeout(watchdog);
      if (hlsInstance) {
        hlsInstance.destroy();
      }
      video.removeAttribute("src");
      video.load();
    };
  }, [item, activeSourceUrl, mode, activeQuality, cdnRedirectUrl, serverRelayUrl]);

  if (!item) return null;

  const fullStreamUrl =
    activeSourceUrl && typeof window !== "undefined"
      ? activeSourceUrl.startsWith("http")
        ? activeSourceUrl
        : `${window.location.origin}${activeSourceUrl}`
      : "";

  async function handleCopyStream() {
    if (!fullStreamUrl) return;
    try {
      await navigator.clipboard.writeText(fullStreamUrl);
      setCopiedStream(true);
      window.setTimeout(() => setCopiedStream(false), 1800);
    } catch {
      // clipboard denied
    }
  }

  function applySubtitleText(rawText: string, label: string) {
    const vtt = convertSrtToVtt(rawText);
    const blob = new Blob([vtt], { type: "text/vtt;charset=utf-8" });
    const blobUrl = URL.createObjectURL(blob);
    setSubtitle({ label, url: blobUrl });
    setSubtitleMenuOpen(false);
    setStatusMessage(`Subtitle loaded: ${label}`);
    window.setTimeout(() => {
      setStatusMessage((prev) => (prev.startsWith("Subtitle loaded:") ? "" : prev));
    }, 2500);
  }

  async function handleLoadFolderSubtitle(subFile: TeraBoxFileItem) {
    if (!subFile.proxyUrl) return;
    setLoadingSub(true);
    try {
      const res = await fetch(`${subFile.proxyUrl}&inline=1`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      applySubtitleText(text, subFile.name);
    } catch {
      setStatusMessage(`Could not load subtitle ${subFile.name}.`);
    } finally {
      setLoadingSub(false);
    }
  }

  async function handleLocalSubtitlePick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      applySubtitleText(text, file.name);
    } catch {
      setStatusMessage("Could not read local subtitle file.");
    } finally {
      e.target.value = "";
    }
  }

  function handleNativeVideoError() {
    if (mode === "cdn" && serverRelayUrl) {
      setMode("relay");
      setStatusMessage("Direct CDN blocked by browser. Switching to server relay...");
      return;
    }
    if (mode === "relay" && item && item.streamQualities.length > 0) {
      setMode("hls");
      setStatusMessage("Server relay failed. Trying HLS stream...");
      return;
    }
    setStatusMessage(
      "Could not play this video inline (codec unsupported or session expired). Use Open Tab, VLC, or Download."
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="video-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-4xl overflow-hidden rounded-[20px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)]"
        style={{ boxShadow: "var(--modal-shadow)" }}
      >
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              ref={backBtnRef}
              type="button"
              onClick={onClose}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-sm font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-surface-hover)]"
            >
              <ArrowLeftIcon width={16} height={16} />
              <span>Back</span>
            </button>
            <h2
              id="video-modal-title"
              className="min-w-0 truncate text-sm font-semibold text-[var(--ink-primary)] sm:text-base"
            >
              {item.name}
            </h2>
          </div>

          <button
            type="button"
            onClick={() => setSubtitleMenuOpen((open) => !open)}
            aria-expanded={subtitleMenuOpen}
            aria-label="Subtitle options"
            className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium transition-colors ${
              subtitle
                ? "bg-[var(--accent)] text-[var(--accent-ink)]"
                : "border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-surface-hover)]"
            }`}
          >
            <SubtitleIcon width={16} height={16} />
            <span className="hidden sm:inline">{subtitle ? "CC On" : "Subtitles"}</span>
          </button>
        </div>

        {subtitleMenuOpen && (
          <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 sm:px-5">
            <input
              ref={fileInputRef}
              type="file"
              accept=".srt,.vtt,text/vtt"
              onChange={handleLocalSubtitlePick}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[40px] rounded-full bg-[var(--accent)] px-3.5 text-xs font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]"
            >
              Upload .SRT / .VTT
            </button>

            {folderSubtitles.map((sub) => (
              <button
                key={sub.fsId}
                type="button"
                disabled={loadingSub}
                onClick={() => handleLoadFolderSubtitle(sub)}
                className="min-h-[40px] max-w-[220px] truncate rounded-full border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3.5 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-50"
              >
                {sub.name}
              </button>
            ))}

            {subtitle && (
              <button
                type="button"
                onClick={() => {
                  setSubtitle(null);
                  setSubtitleMenuOpen(false);
                }}
                className="min-h-[40px] rounded-full px-3 text-xs font-medium text-[var(--danger-ink)] hover:bg-[var(--danger-bg)]"
              >
                Turn Off CC
              </button>
            )}
          </div>
        )}

        <div className="bg-black">
          <video
            ref={videoRef}
            controls
            playsInline
            preload="metadata"
            width={1280}
            height={720}
            onLoadedMetadata={() => {
              loadedRef.current = true;
              setStatusMessage("");
            }}
            onCanPlay={() => {
              loadedRef.current = true;
              setStatusMessage("");
            }}
            onError={() => {
              if (mode !== "hls") handleNativeVideoError();
            }}
            className="aspect-video w-full bg-black"
          >
            {subtitle && (
              <track
                key={subtitle.url}
                kind="subtitles"
                src={subtitle.url}
                label={subtitle.label}
                default
              />
            )}
          </video>
        </div>

        <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Playback source">
            {cdnRedirectUrl && (
              <button
                type="button"
                aria-pressed={mode === "cdn"}
                onClick={() => setMode("cdn")}
                className={`min-h-[44px] rounded-full px-3.5 text-xs font-medium transition-colors sm:text-sm ${
                  mode === "cdn"
                    ? "bg-[var(--accent)] text-[var(--accent-ink)]"
                    : "border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-surface-hover)]"
                }`}
              >
                CDN Fast
              </button>
            )}
            {serverRelayUrl && (
              <button
                type="button"
                aria-pressed={mode === "relay"}
                onClick={() => setMode("relay")}
                className={`min-h-[44px] rounded-full px-3.5 text-xs font-medium transition-colors sm:text-sm ${
                  mode === "relay"
                    ? "bg-[var(--accent)] text-[var(--accent-ink)]"
                    : "border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-surface-hover)]"
                }`}
              >
                Relay
              </button>
            )}
            {item.streamQualities.map((q, idx) => {
              const selected = mode === "hls" && idx === selectedHlsIndex;
              return (
                <button
                  key={q.label}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    setSelectedHlsIndex(idx);
                    setMode("hls");
                  }}
                  className={`min-h-[44px] rounded-full px-3.5 text-xs font-medium transition-colors sm:text-sm ${
                    selected
                      ? "bg-[var(--accent)] text-[var(--accent-ink)]"
                      : "border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-surface-hover)]"
                  }`}
                >
                  {q.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {cdnRedirectUrl && (
              <a
                href={cdnRedirectUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-surface-hover)] sm:text-sm"
              >
                Open Tab
              </a>
            )}
            <button
              type="button"
              onClick={handleCopyStream}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-surface-hover)] sm:text-sm"
            >
              {copiedStream ? <CheckIcon width={16} height={16} /> : <CopyIcon width={16} height={16} />}
              <span>{copiedStream ? "Copied" : "VLC"}</span>
            </button>
            {downloadUrl && (
              <a
                href={downloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] sm:text-sm"
              >
                <DownloadIcon width={16} height={16} />
                <span>Download</span>
              </a>
            )}
          </div>
        </div>

        {statusMessage && (
          <div
            role="status"
            aria-live="polite"
            className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3 text-xs text-[var(--ink-secondary)] sm:text-sm"
          >
            {statusMessage}
          </div>
        )}
      </div>
    </div>
  );
}
