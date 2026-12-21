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
  const [loading, setLoading] = useState(true);
  const [zoomed, setZoomed] = useState(false);

  const item =
    activeIndex !== null && activeIndex >= 0 && activeIndex < images.length
      ? images[activeIndex]
      : null;

  const candidateUrls = useMemo(() => {
    if (!item) return [];
    const list: string[] = [];
    if (item.proxyUrl) list.push(`${item.proxyUrl}&inline=1`);
    if (item.dlink) list.push(item.dlink);
    if (item.thumbnail) list.push(item.thumbnail);
    return list;
  }, [item]);

  useEffect(() => {
    if (!item) return;
    setSourceStep(0);
    setLoading(true);
    setZoomed(false);
  }, [item?.fsId, item?.path, item]);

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

          {(item.proxyUrl || item.dlink) && (
            <a
              href={item.proxyUrl || item.dlink || "#"}
              download={item.name}
              target={item.proxyUrl ? undefined : "_blank"}
              rel={item.proxyUrl ? undefined : "noopener noreferrer"}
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
            className="fixed left-3 top-1/2 z-10 inline-flex min-h-[48px] min-w-[48px] -translate-y-1/2 items-center justify-center rounded-full bg-[#1d1d1f]/90 text-[#f5f5f7] border border-[#38383a] transition-colors hover:bg-[#2c2c2e]"
          >
            <ChevronLeftIcon width={22} height={22} />
          </button>
        )}

        {loading && !failedAll && (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-none absolute inset-0 flex items-center justify-center"
          >
            <p className="rounded-full bg-[#1d1d1f] px-4 py-2 text-xs font-medium text-[#f5f5f7] border border-[#38383a]">
              Loading full image...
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
            onLoad={() => setLoading(false)}
            onError={() => {
              setLoading(true);
              setSourceStep((step) => step + 1);
            }}
            onClick={() => setZoomed((z) => !z)}
            className={`select-none transition-opacity ${
              loading ? "opacity-0" : "opacity-100"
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
                  setLoading(true);
                }}
                className="min-h-[44px] rounded-full bg-[#2c2c2e] px-4 text-xs font-medium text-[#f5f5f7] hover:bg-[#3a3a3c]"
              >
                Retry
              </button>
              {(item.proxyUrl || item.dlink) && (
                <a
                  href={item.proxyUrl || item.dlink || "#"}
                  download={item.name}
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
            className="fixed right-3 top-1/2 z-10 inline-flex min-h-[48px] min-w-[48px] -translate-y-1/2 items-center justify-center rounded-full bg-[#1d1d1f]/90 text-[#f5f5f7] border border-[#38383a] transition-colors hover:bg-[#2c2c2e]"
          >
            <ChevronRightIcon width={22} height={22} />
          </button>
        )}
      </div>
    </div>
  );
}
