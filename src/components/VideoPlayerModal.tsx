"use client";

import { useEffect, useRef, useState } from "react";
import type HlsType from "hls.js";
import type { TeraBoxFileItem } from "@/lib/terabox/types";
import { CheckIcon, CloseIcon, CopyIcon, DownloadIcon } from "./Icons";

interface VideoPlayerModalProps {
  item: TeraBoxFileItem | null;
  onClose: () => void;
}

export function VideoPlayerModal({ item, onClose }: VideoPlayerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [useDirectFallback, setUseDirectFallback] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [copiedStream, setCopiedStream] = useState(false);

  useEffect(() => {
    if (!item) return;
    setSelectedIndex(0);
    setUseDirectFallback(item.streamQualities.length === 0);
    setStatusMessage("");
    closeBtnRef.current?.focus();
  }, [item]);

  useEffect(() => {
    if (!item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [item, onClose]);

  const activeQuality = item?.streamQualities[selectedIndex] ?? null;
  const fallbackSrc = item?.proxyUrl || item?.dlink || null;
  const activeSourceUrl = useDirectFallback
    ? fallbackSrc
    : activeQuality?.url ?? fallbackSrc;

  useEffect(() => {
    const video = videoRef.current;
    if (!item || !video || !activeSourceUrl) return;

    let hlsInstance: HlsType | null = null;
    let cancelled = false;
    setStatusMessage("Loading video stream...");

    const isHlsSource = !useDirectFallback && Boolean(activeQuality);

    async function attachStream() {
      if (!video || !activeSourceUrl) return;

      if (!isHlsSource) {
        video.src = activeSourceUrl;
        setStatusMessage("");
        return;
      }

      if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = activeSourceUrl;
        setStatusMessage("");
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
            setStatusMessage(
              "HLS stream unavailable for this file. Switch to Proxy MP4 or download directly."
            );
          }
        });
      } else {
        setStatusMessage(
          "Your browser does not support HLS playback. Switch to Proxy MP4 or copy the URL for VLC."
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
  }, [item, activeSourceUrl, useDirectFallback, activeQuality]);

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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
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
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
          <h2
            id="video-modal-title"
            className="min-w-0 truncate text-base font-semibold text-[var(--ink-primary)]"
          >
            {item.name}
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close video player"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full text-[var(--ink-secondary)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)]"
          >
            <CloseIcon />
          </button>
        </div>

        <div className="bg-black">
          <video
            ref={videoRef}
            controls
            playsInline
            width={1280}
            height={720}
            className="aspect-video w-full bg-black"
          />
        </div>

        <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Video quality">
            {item.streamQualities.map((q, idx) => {
              const selected = !useDirectFallback && idx === selectedIndex;
              return (
                <button
                  key={q.label}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    setUseDirectFallback(false);
                    setSelectedIndex(idx);
                  }}
                  className={`min-h-[44px] rounded-full px-3.5 text-sm font-medium transition-colors ${
                    selected
                      ? "bg-[var(--accent)] text-[var(--accent-ink)]"
                      : "border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-surface-hover)]"
                  }`}
                >
                  {q.label}
                </button>
              );
            })}
            {fallbackSrc && (
              <button
                type="button"
                aria-pressed={useDirectFallback}
                onClick={() => setUseDirectFallback(true)}
                className={`min-h-[44px] rounded-full px-3.5 text-sm font-medium transition-colors ${
                  useDirectFallback
                    ? "bg-[var(--accent)] text-[var(--accent-ink)]"
                    : "border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-surface-hover)]"
                }`}
              >
                Proxy MP4
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyStream}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-surface-hover)]"
            >
              {copiedStream ? <CheckIcon width={16} height={16} /> : <CopyIcon width={16} height={16} />}
              <span>{copiedStream ? "Copied for VLC" : "Copy Stream URL"}</span>
            </button>
            {item.proxyUrl && (
              <a
                href={item.proxyUrl}
                download={item.name}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[var(--accent)] px-4 text-sm font-medium text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)]"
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
            className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3 text-sm text-[var(--ink-secondary)]"
          >
            {statusMessage}
          </div>
        )}
      </div>
    </div>
  );
}
