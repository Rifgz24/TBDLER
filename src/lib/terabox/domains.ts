import type { FileCategory, ParsedTeraBoxLink } from "./types";

export const TERABOX_SHARE_DOMAINS = [
  "terabox.com",
  "terabox.app",
  "terabox.fun",
  "terabox.club",
  "terabox.link",
  "1024terabox.com",
  "1024tera.com",
  "1024tera.co",
  "teraboxapp.com",
  "teraboxlink.com",
  "teraboxlink.me",
  "terasharelink.com",
  "terasharefile.com",
  "terashareus.com",
  "terafileshare.com",
  "freeterabox.com",
  "nephobox.com",
  "4funbox.com",
  "4funbox.co",
  "mirrobox.com",
  "momerybox.com",
  "tibibox.com",
  "dubox.com",
  "teraboxurl.com",
  "teraboxshare.com",
  "teraboxdl.com",
] as const;

const SHORT_CODE_REGEX = /^[A-Za-z0-9_-]{6,64}$/;
const EMBEDDED_URL_REGEX = /https?:\/\/[^\s"'<>()]+/i;

export function isKnownTeraBoxHost(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/\.$/, "");
  return TERABOX_SHARE_DOMAINS.some(
    (domain) => normalized === domain || normalized.endsWith(`.${domain}`)
  );
}

export function parseTeraBoxUrl(raw: string): ParsedTeraBoxLink | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Extract URL if user pasted share text from Telegram/TeraBox mobile app
  const embeddedMatch = trimmed.match(EMBEDDED_URL_REGEX);
  const extracted = embeddedMatch
    ? embeddedMatch[0].replace(/[.,;!?]+$/, "")
    : trimmed;

  const candidate = /^https?:\/\//i.test(extracted)
    ? extracted
    : `https://${extracted}`;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return null;
  }

  if (!isKnownTeraBoxHost(parsed.hostname)) {
    return null;
  }

  let shortCode: string | null = null;
  let fromPathShort = false;

  const pathMatch = parsed.pathname.match(/\/s\/([A-Za-z0-9_-]{6,64})/);
  if (pathMatch) {
    shortCode = pathMatch[1];
    fromPathShort = true;
  } else {
    const surl = parsed.searchParams.get("surl")?.trim();
    if (surl && SHORT_CODE_REGEX.test(surl)) {
      shortCode = surl;
    }
  }

  if (!shortCode || !SHORT_CODE_REGEX.test(shortCode)) {
    return null;
  }

  // Only strip the leading "1" prefix when extracted from /s/1... path links.
  // Query-based ?surl=... already carries the raw surl parameter.
  const surlParam =
    fromPathShort && shortCode.startsWith("1") ? shortCode.slice(1) : shortCode;

  return {
    originalUrl: extracted,
    host: parsed.hostname.toLowerCase(),
    shortCode,
    surlParam,
    canonicalUrl: `https://www.1024terabox.com/sharing/link?surl=${encodeURIComponent(surlParam)}`,
  };
}

export interface BatchParseResult {
  valid: ParsedTeraBoxLink[];
  invalid: string[];
  truncated: boolean;
}

export function parseBatchLinks(rawInput: string, maxLinks = 10): BatchParseResult {
  const tokens = rawInput
    .split(/[\r\n]+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const valid: ParsedTeraBoxLink[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  let truncated = false;

  for (const token of tokens) {
    const parsed = parseTeraBoxUrl(token);
    if (!parsed) {
      invalid.push(token);
      continue;
    }
    if (seen.has(parsed.surlParam)) {
      continue;
    }
    if (valid.length >= maxLinks) {
      truncated = true;
      continue;
    }
    seen.add(parsed.surlParam);
    valid.push(parsed);
  }

  return { valid, invalid, truncated };
}

const VIDEO_EXTS = new Set([
  "mp4",
  "mkv",
  "webm",
  "mov",
  "avi",
  "m4v",
  "flv",
  "wmv",
  "ts",
  "m3u8",
]);
const IMAGE_EXTS = new Set([
  "jpg",
  "jpeg",
  "png",
  "webp",
  "gif",
  "bmp",
  "svg",
  "avif",
  "heic",
]);
const AUDIO_EXTS = new Set(["mp3", "wav", "flac", "aac", "ogg", "m4a", "opus"]);
const ARCHIVE_EXTS = new Set(["zip", "rar", "7z", "tar", "gz", "bz2", "xz", "iso"]);
const DOC_EXTS = new Set([
  "pdf",
  "doc",
  "docx",
  "xls",
  "xlsx",
  "ppt",
  "pptx",
  "txt",
  "md",
  "csv",
  "epub",
]);

export function classifyFileCategory(name: string, isDir: boolean): FileCategory {
  if (isDir) return "folder";
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (VIDEO_EXTS.has(ext)) return "video";
  if (IMAGE_EXTS.has(ext)) return "image";
  if (AUDIO_EXTS.has(ext)) return "audio";
  if (ARCHIVE_EXTS.has(ext)) return "archive";
  if (DOC_EXTS.has(ext)) return "document";
  return "other";
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, idx);
  return `${value >= 100 || idx === 0 ? value.toFixed(0) : value.toFixed(value >= 10 ? 1 : 2)} ${units[idx]}`;
}
