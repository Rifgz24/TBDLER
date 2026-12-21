"use client";

import { useEffect, useRef, useState } from "react";
import { formatBytes } from "@/lib/terabox/domains";
import { isPdfFile, isTextPreviewFile } from "@/lib/terabox/subtitle";
import type { TeraBoxFileItem } from "@/lib/terabox/types";
import { ArrowLeftIcon, AudioIcon, DownloadIcon, QrIcon } from "./Icons";

interface MediaPreviewModalProps {
  item: TeraBoxFileItem | null;
  onClose: () => void;
  onOpenExport: (item: TeraBoxFileItem) => void;
}

const MAX_TEXT_PREVIEW_BYTES = 2 * 1024 * 1024;

export function MediaPreviewModal({
  item,
  onClose,
  onOpenExport,
}: MediaPreviewModalProps) {
  const backBtnRef = useRef<HTMLButtonElement | null>(null);
  const [textContent, setTextContent] = useState<string>("");
  const [loadingText, setLoadingText] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [audioFallbackRelay, setAudioFallbackRelay] = useState(false);

  const isAudio = item?.category === "audio";
  const isPdf = Boolean(item && isPdfFile(item.name));
  const isText = Boolean(item && isTextPreviewFile(item.name));

  useEffect(() => {
    if (!item) return;
    backBtnRef.current?.focus();
    setErrorMsg("");
    setTextContent("");
    setAudioFallbackRelay(false);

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

  useEffect(() => {
    if (!item || !isText || !item.proxyUrl) return;
    if (item.size > MAX_TEXT_PREVIEW_BYTES) {
      setErrorMsg("File is larger than 2 MB. Download it to open locally.");
      return;
    }

    const controller = new AbortController();
    setLoadingText(true);
    setErrorMsg("");

    fetch(`${item.proxyUrl}&inline=1`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      })
      .then((content) => {
        setTextContent(content);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setErrorMsg(
          err instanceof Error
            ? `Could not load text preview (${err.message}).`
            : "Could not load text preview."
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingText(false);
      });

    return () => controller.abort();
  }, [item, isText]);

  if (!item) return null;

  const inlineProxyUrl = item.proxyUrl ? `${item.proxyUrl}&inline=1` : null;
  const audioSrc = item.proxyUrl
    ? audioFallbackRelay
      ? `${item.proxyUrl}&inline=1`
      : `${item.proxyUrl}&inline=1&redirect=1`
    : null;
  const downloadHref = item.proxyUrl ? `${item.proxyUrl}&redirect=1` : null;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[var(--bg-page)] text-[var(--ink-primary)]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="media-preview-title"
    >
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            ref={backBtnRef}
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3.5 text-sm font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-surface-hover)]"
          >
            <ArrowLeftIcon width={16} height={16} />
            <span>Back</span>
          </button>

          <div className="min-w-0">
            <h2
              id="media-preview-title"
              className="truncate text-sm font-semibold text-[var(--ink-primary)] sm:text-base"
            >
              {item.name}
            </h2>
            <p className="text-xs tabular-nums text-[var(--ink-secondary)]">
              {formatBytes(item.size)} · {isAudio ? "Audio" : isPdf ? "PDF" : "Text"}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenExport(item)}
            aria-label={`QR code and export for ${item.name}`}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-surface-hover)]"
          >
            <QrIcon width={16} height={16} />
            <span className="hidden sm:inline">QR</span>
          </button>
          {downloadHref && (
            <a
              href={downloadHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)]"
            >
              <DownloadIcon width={15} height={15} />
              <span className="hidden sm:inline">Download</span>
            </a>
          )}
        </div>
      </header>

      <div className="flex flex-1 flex-col overflow-hidden">
        {isAudio && (
          <div className="flex flex-1 items-center justify-center p-6">
            <div className="w-full max-w-lg rounded-[20px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--bg-page)] text-[var(--accent)] border border-[var(--border-subtle)]">
                <AudioIcon width={28} height={28} />
              </div>
              <p className="mt-4 break-words text-base font-semibold text-[var(--ink-primary)]">
                {item.name}
              </p>
              <p className="mt-1 text-xs tabular-nums text-[var(--ink-secondary)]">
                {formatBytes(item.size)}
              </p>

              {audioSrc ? (
                <audio
                  key={audioSrc}
                  controls
                  autoPlay
                  src={audioSrc}
                  onError={() => {
                    if (!audioFallbackRelay) {
                      setAudioFallbackRelay(true);
                    } else {
                      setErrorMsg(
                        "Browser could not decode this audio format. Use Download or VLC."
                      );
                    }
                  }}
                  className="mt-6 w-full"
                />
              ) : (
                <p className="mt-4 text-xs text-[var(--danger-ink)]">
                  Audio source is unavailable.
                </p>
              )}

              {errorMsg && (
                <p
                  role="alert"
                  className="mt-4 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-2.5 text-xs text-[var(--danger-ink)]"
                >
                  {errorMsg}
                </p>
              )}
            </div>
          </div>
        )}

        {isPdf && inlineProxyUrl && (
          <iframe
            src={inlineProxyUrl}
            title={`PDF preview for ${item.name}`}
            width={1200}
            height={900}
            className="h-full w-full flex-1 border-0 bg-[var(--bg-surface)]"
          />
        )}

        {isText && (
          <div className="flex-1 overflow-auto p-4 sm:p-6">
            {loadingText ? (
              <p
                role="status"
                aria-live="polite"
                className="text-center text-sm text-[var(--ink-secondary)]"
              >
                Loading text file...
              </p>
            ) : errorMsg ? (
              <div
                role="alert"
                className="mx-auto max-w-lg rounded-2xl border border-[var(--danger-border)] bg-[var(--danger-bg)] p-5 text-sm text-[var(--danger-ink)]"
              >
                {errorMsg}
              </div>
            ) : (
              <pre className="mx-auto max-w-4xl whitespace-pre-wrap break-words rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 font-mono text-xs leading-relaxed text-[var(--ink-primary)] sm:p-6 sm:text-sm">
                {textContent}
              </pre>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
