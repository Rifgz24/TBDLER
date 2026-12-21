"use client";

import { zipSync } from "fflate";
import type { ResolveShareResult, TeraBoxFileItem } from "./types";

export interface ZipProgressState {
  phase: "scanning" | "downloading" | "zipping";
  current: number;
  total: number;
  currentFile: string;
}

interface CollectedZipFile {
  zipPath: string;
  proxyUrl: string;
  size: number;
}

const MAX_ZIP_FILES = 150;
const MAX_ZIP_TOTAL_BYTES = 600 * 1024 * 1024; // 600 MB browser Blob safety cap

function cleanZipSegment(name: string): string {
  return name.replace(/[\\:*?"<>|]/g, "_").replace(/^\/+|\/+$/g, "") || "file";
}

function buildRelativePath(
  itemPath: string,
  baseDir: string,
  fallbackName: string
): string {
  const normalizedBase =
    baseDir && baseDir !== "/" ? `${baseDir.replace(/\/+$/g, "")}/` : "/";
  let rel = itemPath;
  if (rel.startsWith(normalizedBase)) {
    rel = rel.slice(normalizedBase.length);
  }
  rel = rel.replace(/^\/+/, "");
  if (!rel) return cleanZipSegment(fallbackName);
  return rel
    .split("/")
    .map(cleanZipSegment)
    .filter(Boolean)
    .join("/");
}

async function fetchFolderItems(
  shareUrl: string,
  dir: string,
  pwd: string | undefined,
  signal: AbortSignal
): Promise<TeraBoxFileItem[]> {
  const res = await fetch("/api/folder", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: shareUrl, dir, pwd }),
    signal,
  });
  if (!res.ok) {
    throw new Error(`Could not list folder "${dir}" (HTTP ${res.status}).`);
  }
  const json = (await res.json()) as { data?: ResolveShareResult };
  return json.data?.items ?? [];
}

export async function downloadSelectionAsZip(options: {
  selectedItems: TeraBoxFileItem[];
  shareUrl: string;
  baseDir: string;
  zipName: string;
  pwd?: string;
  signal: AbortSignal;
  onProgress: (state: ZipProgressState) => void;
}): Promise<{ fileCount: number; skippedCount: number }> {
  const { selectedItems, shareUrl, baseDir, zipName, pwd, signal, onProgress } = options;

  const collected: CollectedZipFile[] = [];
  const seenPaths = new Set<string>();
  const folderQueue: string[] = [];

  for (const item of selectedItems) {
    if (item.isDir) {
      folderQueue.push(item.path);
    } else if (item.proxyUrl) {
      const zipPath = buildRelativePath(item.path, baseDir, item.name);
      if (!seenPaths.has(zipPath)) {
        seenPaths.add(zipPath);
        collected.push({ zipPath, proxyUrl: item.proxyUrl, size: item.size });
      }
    }
  }

  let scannedFolders = 0;
  while (folderQueue.length > 0 && collected.length < MAX_ZIP_FILES) {
    if (signal.aborted) throw new Error("Cancelled");
    const nextDir = folderQueue.shift()!;
    scannedFolders += 1;
    onProgress({
      phase: "scanning",
      current: scannedFolders,
      total: scannedFolders + folderQueue.length,
      currentFile: nextDir,
    });

    const children = await fetchFolderItems(shareUrl, nextDir, pwd, signal);
    for (const child of children) {
      if (child.isDir) {
        folderQueue.push(child.path);
      } else if (child.proxyUrl && collected.length < MAX_ZIP_FILES) {
        const zipPath = buildRelativePath(child.path, baseDir, child.name);
        if (!seenPaths.has(zipPath)) {
          seenPaths.add(zipPath);
          collected.push({ zipPath, proxyUrl: child.proxyUrl, size: child.size });
        }
      }
    }
  }

  if (collected.length === 0) {
    throw new Error("No downloadable files found in the selected items or folders.");
  }

  const totalBytes = collected.reduce((sum, f) => sum + (f.size || 0), 0);
  if (totalBytes > MAX_ZIP_TOTAL_BYTES) {
    throw new Error(
      `Selection is too large for browser ZIP (${Math.round(totalBytes / (1024 * 1024))} MB, max 600 MB). Select fewer files or copy the Aria2 script instead.`
    );
  }

  const zipEntries: Record<string, Uint8Array> = {};
  let skippedCount = 0;

  for (let i = 0; i < collected.length; i++) {
    if (signal.aborted) throw new Error("Cancelled");
    const file = collected[i];
    onProgress({
      phase: "downloading",
      current: i + 1,
      total: collected.length,
      currentFile: file.zipPath,
    });

    try {
      const res = await fetch(file.proxyUrl, { signal });
      if (!res.ok) {
        skippedCount += 1;
        continue;
      }
      const buffer = await res.arrayBuffer();
      zipEntries[file.zipPath] = new Uint8Array(buffer);
    } catch (err) {
      if (signal.aborted) throw err;
      skippedCount += 1;
    }
  }

  const includedCount = Object.keys(zipEntries).length;
  if (includedCount === 0) {
    throw new Error("Failed to download files for ZIP. Try resolving the link again.");
  }

  onProgress({
    phase: "zipping",
    current: includedCount,
    total: includedCount,
    currentFile: `${zipName}.zip`,
  });

  // Level 0 (STORE) avoids slow mobile CPU recompression on photos/videos/archives
  const zippedBytes = zipSync(zipEntries, { level: 0 });
  const safeArchiveBuffer = new Uint8Array(zippedBytes.byteLength);
  safeArchiveBuffer.set(zippedBytes);
  const blob = new Blob([safeArchiveBuffer], { type: "application/zip" });
  const blobUrl = URL.createObjectURL(blob);

  const safeArchiveName = `${cleanZipSegment(zipName || "tbdler-files")}.zip`;
  const anchor = document.createElement("a");
  anchor.href = blobUrl;
  anchor.download = safeArchiveName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);

  return { fileCount: includedCount, skippedCount };
}
