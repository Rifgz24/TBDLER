"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { formatBytes } from "@/lib/terabox/domains";
import type { TeraBoxFileItem } from "@/lib/terabox/types";
import {
  ArrowLeftIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  QrIcon,
  ZoomIcon,
} from "./Icons";

interface ImagePreviewModalProps {
  images: TeraBoxFileItem[];
  activeIndex: number | null;
  onChangeIndex: (nextIndex: number) => void;
  onClose: () => void;
  onOpenExport: (item: TeraBoxFileItem) => void;
}

export function ImagePreviewModal({
  images,
  activeIndex,
  onChangeIndex,
  onClose,
  onOpenExport,
}: ImagePreviewModalProps) {
  const backBtnRef = useRef<HTMLButtonElement | null>(null);
  const [sourceStep, setSourceStep] = useState(0);
  const [fullLoaded, setFullLoaded] = useState(false);
  const [zoomed, setZoomed] = useState(false);

  const item =
    activeIndex !== null && activeIndex >= 0 && activeIndex < images.length
      ? images[activeIndex]
      : null;

  // Prefer fast 302 CDN redirect first, then server relay, then thumbnail fallback
  const candidateUrls = useMemo(() => {
    if (!item) return [];
    const list: string[] = [];
    if (item.proxyUrl) {
      list.push(`${item.proxyUrl}&inline=1&redirect=1`);
      list.push(`${item.proxyUrl}&inline=1`);
    }
    if (item.thumbnail) list.push(item.thumbnail);
    return list;
  }, [item]);

  useEffect(() => {
    if (!item) return;
    setSourceStep(0);
    setFullLoaded(false);
    setZoomed(false);
  }, [item?.fsId, item?.path, item]);

  // Preload adjacent photos in the background so Next/Prev feels instant
  useEffect(() => {
    if (activeIndex === null || images.length <= 1 || !fullLoaded) return;
    const neighborIndices = [
      (activeIndex + 1) % images.length,
      (activeIndex - 1 + images.length) % images.length,
    ];
    for (const idx of neighborIndices) {
      const neighbor = images[idx];
      if (neighbor?.proxyUrl) {
        const preloader = new window.Image();
        preloader.src = `${neighbor.proxyUrl}&inline=1&redirect=1`;
      }
    }
  }, [activeIndex, images, fullLoaded]);

  useEffect(() => {
    if (!item) return;
    backBtnRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowLeft" && activeIndex !== null && images.length > 1) {
        onChangeIndex((activeIndex - 1 + images.length) % images.length);
      } else if (e.key === "ArrowRight" && activeIndex !== null && images.length > 1) {
        onChangeIndex((activeIndex + 1) % images.length);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [item, activeIndex, images.length, onChangeIndex, onClose]);

  if (!item || activeIndex === null) return null;

  const activeSrc = candidateUrls[sourceStep] ?? null;
  const failedAll = sourceStep >= candidateUrls.length;
  const hasMultiple = images.length > 1;
  const instantThumb = item.thumbnail && item.thumbnail !== activeSrc ? item.thumbnail : null;

  function goPrev() {
    if (activeIndex === null || !hasMultiple) return;
    onChangeIndex((activeIndex - 1 + images.length) % images.length);
  }

  function goNext() {
    if (activeIndex === null || !hasMultiple) return;
    onChangeIndex((activeIndex + 1) % images.length);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black text-[#f5f5f7]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="image-preview-title"
    >
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[#2c2c2e] bg-[#161617]/95 px-3 py-2.5 sm:px-5">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <button
            ref={backBtnRef}
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full bg-[#2c2c2e] px-4 text-sm font-medium text-[#f5f5f7] transition-colors hover:bg-[#3a3a3c]"
          >
            <ArrowLeftIcon width={16} height={16} />
            <span>Back</span>
          </button>

          <div className="min-w-0">
            <h2
              id="image-preview-title"
              className="truncate text-sm font-semibold text-[#f5f5f7] sm:text-base"
            >
              {item.name}
            </h2>
            <p className="text-xs tabular-nums text-[#a1a1a6]">
              {formatBytes(item.size)}
              {hasMultiple ? ` · ${activeIndex + 1} / ${images.length}` : ""}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setZoomed((z) => !z)}
            aria-pressed={zoomed}
            aria-label={zoomed ? "Fit image to screen" : "Zoom image to original size"}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-full bg-[#2c2c2e] px-3 text-xs font-medium text-[#f5f5f7] transition-colors hover:bg-[#3a3a3c]"
          >
            <ZoomIcon width={16} height={16} />
            <span className="hidden sm:inline">{zoomed ? "Fit" : "Zoom"}</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenExport(item)}
            aria-label={`QR code and export for ${item.name}`}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-full bg-[#2c2c2e] px-3 text-xs font-medium text-[#f5f5f7] transition-colors hover:bg-[#3a3a3c]"
          >
            <QrIcon width={16} height={16} />
            <span className="hidden md:inline">QR / Export</span>
          </button>

          {item.proxyUrl && (
            <a
              href={`${item.proxyUrl}&redirect=1`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#2997ff] px-4 text-xs font-semibold text-black transition-colors hover:bg-[#4eaaff]"
            >
              <DownloadIcon width={15} height={15} />
              <span className="hidden sm:inline">Download</span>
            </a>
          )}
        </div>
      </header>

      <div className="relative flex flex-1 items-center justify-center overflow-auto bg-black p-4">
        {hasMultiple && (
          <button
            type="button"
            onClick={goPrev}
            aria-label="Previous image"
            className="fixed left-3 top-1/2 z-10 inline-flex min-h-[48px] min-w-[48px] -translate-y-1/2 items-center justify-center rounded-full border border-[#38383a] bg-[#1d1d1f]/90 text-[#f5f5f7] transition-colors hover:bg-[#2c2c2e]"
          >
            <ChevronLeftIcon width={22} height={22} />
          </button>
        )}

        {/* Instant thumbnail placeholder while full-resolution image loads */}
        {!fullLoaded && !failedAll && instantThumb && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={instantThumb}
            alt=""
            aria-hidden="true"
            width={850}
            height={600}
            className="pointer-events-none absolute max-h-[calc(100%-2rem)] max-w-[calc(100%-2rem)] object-contain opacity-90"
          />
        )}

        {!fullLoaded && !failedAll && (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-none fixed bottom-5 left-1/2 z-10 -translate-x-1/2"
          >
            <p className="rounded-full border border-[#38383a] bg-[#1d1d1f]/95 px-4 py-2 text-xs font-medium text-[#f5f5f7]">
              {instantThumb ? "Loading HD..." : "Loading image..."}
            </p>
          </div>
        )}

        {!failedAll && activeSrc ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={`${item.fsId}-${sourceStep}`}
            src={activeSrc}
            alt={item.name}
            width={1600}
            height={1200}
            onLoad={() => setFullLoaded(true)}
            onError={() => {
              setFullLoaded(false);
              setSourceStep((step) => step + 1);
            }}
            onClick={() => setZoomed((z) => !z)}
            className={`relative z-[1] select-none transition-opacity duration-150 ${
              fullLoaded ? "opacity-100" : "opacity-0"
            } ${
              zoomed
                ? "h-auto w-auto max-w-none cursor-zoom-out"
                : "max-h-full max-w-full cursor-zoom-in object-contain"
            }`}
          />
        ) : (
          <div className="max-w-sm rounded-2xl border border-[#38383a] bg-[#1d1d1f] p-6 text-center">
            <p className="text-sm font-medium text-[#f5f5f7]">
              Could not preview this image in the browser.
            </p>
            <p className="mt-1.5 text-xs text-[#a1a1a6]">
              Download the original file directly or try reopening the share link.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSourceStep(0);
                  setFullLoaded(false);
                }}
                className="min-h-[44px] rounded-full bg-[#2c2c2e] px-4 text-xs font-medium text-[#f5f5f7] hover:bg-[#3a3a3c]"
              >
                Retry
              </button>
              {item.proxyUrl && (
                <a
                  href={`${item.proxyUrl}&redirect=1`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-center rounded-full bg-[#2997ff] px-4 text-xs font-semibold text-black hover:bg-[#4eaaff]"
                >
                  Download Original
                </a>
              )}
            </div>
          </div>
        )}

        {hasMultiple && (
          <button
            type="button"
            onClick={goNext}
            aria-label="Next image"
            className="fixed right-3 top-1/2 z-10 inline-flex min-h-[48px] min-w-[48px] -translate-y-1/2 items-center justify-center rounded-full border border-[#38383a] bg-[#1d1d1f]/90 text-[#f5f5f7] transition-colors hover:bg-[#2c2c2e]"
          >
            <ChevronRightIcon width={22} height={22} />
          </button>
        )}
      </div>
    </div>
  );
}
