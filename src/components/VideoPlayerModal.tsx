"use client";

import { useEffect, useRef, useState } from "react";
import type HlsType from "hls.js";
import type { TeraBoxFileItem } from "@/lib/terabox/types";
import { ArrowLeftIcon, CheckIcon, CopyIcon, DownloadIcon } from "./Icons";

interface VideoPlayerModalProps {
  item: TeraBoxFileItem | null;
  onClose: () => void;
}

const NATIVE_VIDEO_EXTS = new Set(["mp4", "m4v", "webm", "mov"]);

function isBrowserNativeVideo(filename: string): boolean {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  return NATIVE_VIDEO_EXTS.has(ext);
}

type PlaybackMode = "proxy" | "hls";

export function VideoPlayerModal({ item, onClose }: VideoPlayerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const backBtnRef = useRef<HTMLButtonElement | null>(null);
  const [mode, setMode] = useState<PlaybackMode>("proxy");
  const [selectedHlsIndex, setSelectedHlsIndex] = useState(0);
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [copiedStream, setCopiedStream] = useState(false);

  const inlineProxyUrl = item?.proxyUrl ? `${item.proxyUrl}&inline=1` : null;
  const activeQuality = item?.streamQualities[selectedHlsIndex] ?? null;

  useEffect(() => {
    if (!item) return;
    setSelectedHlsIndex(0);
    setStatusMessage("");
    if (item.proxyUrl && isBrowserNativeVideo(item.name)) {
      setMode("proxy");
    } else if (item.streamQualities.length > 0) {
      setMode("hls");
    } else {
      setMode("proxy");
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
    mode === "proxy" ? inlineProxyUrl : activeQuality?.url || inlineProxyUrl;

  useEffect(() => {
    const video = videoRef.current;
    if (!item || !video || !activeSourceUrl) return;

    let hlsInstance: HlsType | null = null;
    let cancelled = false;
    setStatusMessage("Loading video...");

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
          if (!cancelled) setStatusMessage("");
        });
        hlsInstance.on(Hls.Events.ERROR, (_event, data) => {
          if (!cancelled && data.fatal) {
            if (inlineProxyUrl) {
              setStatusMessage(
                "HLS stream unavailable on TeraBox for this file. Switched to Stream automatically."
              );
              setMode("proxy");
            } else {
              setStatusMessage(
                "HLS stream unavailable. Copy the URL for VLC or download the file."
              );
            }
          }
        });
      } else if (inlineProxyUrl) {
        setMode("proxy");
      } else {
        setStatusMessage(
          "Your browser does not support HLS playback. Copy the stream URL for VLC."
        );
      }
    }

    attachStream();

    return () => {
      cancelled = true;
      if (hlsInstance) {
        hlsInstance.destroy();
      }
      video.removeAttribute("src");
      video.load();
    };
  }, [item, activeSourceUrl, mode, activeQuality, inlineProxyUrl]);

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

  function handleNativeVideoError() {
    if (mode === "proxy" && item && item.streamQualities.length > 0) {
      setMode("hls");
      setStatusMessage("Direct stream failed. Trying HLS stream...");
      return;
    }
    setStatusMessage(
      "Could not play this video in browser (codec or session expired). Try Download or Copy for VLC."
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
        </div>

        <div className="bg-black">
          <video
            ref={videoRef}
            controls
            playsInline
            preload="auto"
            width={1280}
            height={720}
            onLoadedMetadata={() => setStatusMessage("")}
            onCanPlay={() => setStatusMessage("")}
            onError={() => {
              if (mode !== "hls") handleNativeVideoError();
            }}
            className="aspect-video w-full bg-black"
          />
        </div>

        <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Playback source">
            {inlineProxyUrl && (
              <button
                type="button"
                aria-pressed={mode === "proxy"}
                onClick={() => setMode("proxy")}
                className={`min-h-[44px] rounded-full px-3.5 text-xs font-medium transition-colors sm:text-sm ${
                  mode === "proxy"
                    ? "bg-[var(--accent)] text-[var(--accent-ink)]"
                    : "border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-surface-hover)]"
                }`}
              >
                Stream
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
            <button
              type="button"
              onClick={handleCopyStream}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-surface-hover)] sm:text-sm"
            >
              {copiedStream ? <CheckIcon width={16} height={16} /> : <CopyIcon width={16} height={16} />}
              <span>{copiedStream ? "Copied" : "VLC URL"}</span>
            </button>
            {item.proxyUrl && (
              <a
                href={item.proxyUrl}
                download={item.name}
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
