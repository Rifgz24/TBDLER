export function isSubtitleFile(filename: string): boolean {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  return ext === "srt" || ext === "vtt";
}

export function isPdfFile(filename: string): boolean {
  return filename.toLowerCase().endsWith(".pdf");
}

const TEXT_PREVIEW_EXTS = new Set([
  "txt",
  "md",
  "csv",
  "json",
  "log",
  "srt",
  "vtt",
  "xml",
  "yaml",
  "yml",
  "ini",
]);

export function isTextPreviewFile(filename: string): boolean {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  return TEXT_PREVIEW_EXTS.has(ext);
}

/**
 * Converts SubRip (.srt) text into standard WebVTT for HTML5 <track>.
 * Leaves valid WebVTT content intact.
 */
export function convertSrtToVtt(rawContent: string): string {
  const normalized = rawContent.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
  if (!normalized) return "WEBVTT\n\n";

  if (normalized.startsWith("WEBVTT")) {
    return `${normalized}\n`;
  }

  const vttBody = normalized
    .replace(
      /(\d{2}:\d{2}:\d{2}),(\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}),(\d{3})/g,
      "$1.$2 --> $3.$4"
    )
    // Remove numeric-only cue index lines right before timestamp lines
    .replace(/^\d+\n(?=\d{2}:\d{2}:\d{2}\.\d{3}\s*-->)/gm, "");

  return `WEBVTT\n\n${vttBody}\n`;
}
