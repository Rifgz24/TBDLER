"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  buildAria2Command,
  buildCurlCommand,
  buildVlcCommand,
} from "@/lib/terabox/export";
import type { TeraBoxFileItem } from "@/lib/terabox/types";
import { CheckIcon, CloseIcon, CopyIcon } from "./Icons";

interface ExportModalProps {
  item: TeraBoxFileItem | null;
  onClose: () => void;
}

type ExportTab = "direct" | "aria2" | "curl" | "vlc";

export function ExportModal({ item, onClose }: ExportModalProps) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const [qrMode, setQrMode] = useState<"direct" | "proxy">("direct");
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [activeTab, setActiveTab] = useState<ExportTab>("direct");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!item) return;
    setQrMode(item.dlink ? "direct" : "proxy");
    setActiveTab("direct");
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

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const fullProxyUrl = item?.proxyUrl ? `${origin}${item.proxyUrl}` : "";
  const fullStreamUrl = item?.streamUrl ? `${origin}${item.streamUrl}` : "";
  const preferredDownloadUrl =
    qrMode === "direct" && item?.dlink ? item.dlink : fullProxyUrl || item?.dlink || "";

  useEffect(() => {
    if (!item || !preferredDownloadUrl) {
      setQrDataUrl("");
      return;
    }
    let active = true;
    QRCode.toDataURL(preferredDownloadUrl, {
      width: 220,
      margin: 2,
      color: { dark: "#1D1D1F", light: "#FFFFFF" },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl("");
      });
    return () => {
      active = false;
    };
  }, [item, preferredDownloadUrl]);

  const commandText = useMemo(() => {
    if (!item) return "";
    const dlTarget = preferredDownloadUrl;
    switch (activeTab) {
      case "direct":
        return dlTarget;
      case "aria2":
        return dlTarget ? buildAria2Command(item.name, dlTarget) : "";
      case "curl":
        return dlTarget ? buildCurlCommand(item.name, dlTarget) : "";
      case "vlc":
        return fullStreamUrl
          ? buildVlcCommand(fullStreamUrl)
          : dlTarget
            ? buildVlcCommand(dlTarget)
            : "";
    }
  }, [item, activeTab, preferredDownloadUrl, fullStreamUrl]);

  if (!item) return null;

  async function handleCopy(text: string, key: string) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // clipboard denied
    }
  }

  const tabs: { id: ExportTab; label: string }[] = [
    { id: "direct", label: "IDM / URL" },
    { id: "aria2", label: "Aria2" },
    { id: "curl", label: "cURL" },
    { id: "vlc", label: "VLC" },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-[20px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)]"
        style={{ boxShadow: "var(--modal-shadow)" }}
      >
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="min-w-0">
            <h2
              id="export-modal-title"
              className="truncate text-base font-semibold text-[var(--ink-primary)]"
            >
              QR Code &amp; Download Managers
            </h2>
            <p className="truncate text-xs text-[var(--ink-secondary)]">{item.name}</p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close export dialog"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full text-[var(--ink-secondary)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)]"
          >
            <CloseIcon />
          </button>
        </div>

        <div className="space-y-5 p-5">
          <div className="flex flex-col items-center gap-4 rounded-xl bg-[var(--bg-surface)] p-4 sm:flex-row">
            <div className="flex h-[168px] w-[168px] shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-2">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR code to download ${item.name}`}
                  width={152}
                  height={152}
                  className="h-[152px] w-[152px]"
                />
              ) : (
                <span className="text-center text-xs text-[#515154]">
                  No download link available
                </span>
              )}
            </div>

            <div className="flex-1 space-y-3 text-center sm:text-left">
              <p className="text-sm font-medium text-[var(--ink-primary)]">
                Scan with your phone camera to start downloading right away.
              </p>
              <div className="inline-flex rounded-xl bg-[var(--bg-page)] p-1 border border-[var(--border-subtle)]">
                <button
                  type="button"
                  disabled={!item.dlink}
                  onClick={() => setQrMode("direct")}
                  className={`min-h-[38px] rounded-lg px-3.5 text-xs font-medium transition-colors ${
                    qrMode === "direct"
                      ? "bg-[var(--accent)] text-[var(--accent-ink)]"
                      : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] disabled:opacity-40"
                  }`}
                >
                  Direct CDN
                </button>
                <button
                  type="button"
                  disabled={!item.proxyUrl}
                  onClick={() => setQrMode("proxy")}
                  className={`min-h-[38px] rounded-lg px-3.5 text-xs font-medium transition-colors ${
                    qrMode === "proxy"
                      ? "bg-[var(--accent)] text-[var(--accent-ink)]"
                      : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] disabled:opacity-40"
                  }`}
                >
                  Server Proxy
                </button>
              </div>
              <p className="text-xs text-[var(--ink-secondary)]">
                Direct CDN is fastest for multi-GB files. Switch to Server Proxy if your mobile browser gets a 403 error.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap gap-2" role="tablist" aria-label="Export format">
              {tabs.map((tab) => {
                const selected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setActiveTab(tab.id)}
                    className={`min-h-[44px] rounded-full px-4 text-sm font-medium transition-colors ${
                      selected
                        ? "bg-[var(--ink-primary)] text-[var(--bg-page)]"
                        : "border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-surface-hover)]"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5">
              <pre className="max-h-32 overflow-x-auto whitespace-pre-wrap break-all font-mono text-xs leading-relaxed text-[var(--ink-primary)]">
                {commandText || "No link available for this format."}
              </pre>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={!commandText}
                onClick={() => handleCopy(commandText, activeTab)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[var(--accent)] px-5 text-sm font-medium text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                {copiedKey === activeTab ? (
                  <CheckIcon width={16} height={16} />
                ) : (
                  <CopyIcon width={16} height={16} />
                )}
                <span>{copiedKey === activeTab ? "Copied" : "Copy Command"}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
