const ALLOWED_UPSTREAM_HOST_SUFFIXES = [
  "terabox.com",
  "terabox.app",
  "terabox.fun",
  "1024tera.com",
  "1024tera.cn",
  "1024terabox.com",
  "teraboxcdn.com",
  "tboxcdn.com",
  "duboxcdn.com",
  "freeterabox.com",
  "teraboxapp.com",
  "nephobox.com",
  "dubox.com",
  "4funbox.com",
  "baidupcs.com",
  "baidu.com",
  "bdstatic.com",
] as const;

const IPV4_REGEX = /^\d{1,3}(\.\d{1,3}){3}$/;

export function isSafePublicHttpsUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }

  if (parsed.protocol !== "https:") {
    return false;
  }

  if (parsed.username || parsed.password) {
    return false;
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (
    !host ||
    !host.includes(".") ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return false;
  }

  if (IPV4_REGEX.test(host) || host.includes(":")) {
    return false;
  }

  return true;
}

export function isAllowedUpstreamUrl(rawUrl: string): boolean {
  if (!isSafePublicHttpsUrl(rawUrl)) {
    return false;
  }

  const host = new URL(rawUrl).hostname.toLowerCase().replace(/\.$/, "");
  return ALLOWED_UPSTREAM_HOST_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`)
  );
}

export function sanitizeFilename(rawName: string): string {
  const cleaned = rawName
    .replace(/[\r\n\t\0]/g, "")
    .replace(/[/\\:*?"<>|]/g, "_")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned || cleaned === "." || cleaned === "..") {
    return "download.bin";
  }

  return cleaned.slice(0, 180);
}

export function buildContentDisposition(rawName: string): string {
  const safe = sanitizeFilename(rawName);
  const asciiFallback = safe.replace(/[^\x20-\x7E]/g, "_").replace(/"/g, "'");
  const encoded = encodeURIComponent(safe);
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}
