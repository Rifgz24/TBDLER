export type FileCategory =
  | "video"
  | "image"
  | "audio"
  | "archive"
  | "document"
  | "folder"
  | "other";

export type TeraBoxErrorCode =
  | "INVALID_URL"
  | "NOT_FOUND"
  | "PASSWORD_REQUIRED"
  | "COOKIE_UNAVAILABLE"
  | "RATE_LIMITED"
  | "TURNSTILE_FAILED"
  | "UPSTREAM_ERROR";

export interface StreamQualityOption {
  label: string;
  height: number;
  url: string;
}

export interface TeraBoxFileItem {
  fsId: string;
  name: string;
  path: string;
  size: number;
  isDir: boolean;
  category: FileCategory;
  thumbnail: string | null;
  dlink: string | null;
  proxyUrl: string | null;
  streamUrl: string | null;
  streamQualities: StreamQualityOption[];
  md5: string | null;
}

export interface ResolveShareResult {
  inputUrl: string;
  shortUrl: string;
  shareId: string;
  uk: string;
  title: string;
  dir: string;
  items: TeraBoxFileItem[];
  hasMore: boolean;
  provider: "cookie-pool" | "fallback-api";
  resolvedAt: string;
}

export interface BatchResolveEntry {
  inputUrl: string;
  ok: boolean;
  data?: ResolveShareResult;
  error?: {
    code: TeraBoxErrorCode;
    message: string;
  };
}

export interface ParsedTeraBoxLink {
  originalUrl: string;
  host: string;
  shortCode: string;
  surlParam: string;
  canonicalUrl: string;
}

export class TeraBoxResolveError extends Error {
  readonly code: TeraBoxErrorCode;
  readonly retryable: boolean;

  constructor(code: TeraBoxErrorCode, message: string, retryable = false) {
    super(message);
    this.name = "TeraBoxResolveError";
    this.code = code;
    this.retryable = retryable;
  }
}
