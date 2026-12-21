import type { TeraBoxFileItem } from "./types";

function escapeDoubleQuotes(value: string): string {
  return value.replace(/["\\`$]/g, "_").replace(/[\r\n\t]/g, " ").trim();
}

export function buildAria2Command(filename: string, url: string): string {
  const safeName = escapeDoubleQuotes(filename || "download.bin");
  const safeUrl = url.replace(/["\r\n]/g, "");
  return `aria2c -x 16 -s 16 -k 1M -o "${safeName}" "${safeUrl}"`;
}

export function buildCurlCommand(filename: string, url: string): string {
  const safeName = escapeDoubleQuotes(filename || "download.bin");
  const safeUrl = url.replace(/["\r\n]/g, "");
  return `curl -L -C - -o "${safeName}" "${safeUrl}"`;
}

export function buildVlcCommand(streamUrl: string): string {
  const safeUrl = streamUrl.replace(/["\r\n]/g, "");
  return `vlc "${safeUrl}"`;
}

export function resolvePreferredDownloadUrl(
  item: TeraBoxFileItem,
  origin: string
): string | null {
  if (item.proxyUrl) return `${origin}${item.proxyUrl}&redirect=1`;
  if (item.dlink) return item.dlink;
  return null;
}

export function buildBatchAria2Script(
  items: TeraBoxFileItem[],
  origin: string
): string {
  const lines: string[] = [];
  for (const item of items) {
    if (item.isDir) continue;
    const targetUrl = resolvePreferredDownloadUrl(item, origin);
    if (!targetUrl) continue;
    lines.push(buildAria2Command(item.name, targetUrl));
  }
  return lines.join("\n");
}

export function buildBatchLinkList(
  items: TeraBoxFileItem[],
  origin: string
): string {
  return items
    .filter((item) => !item.isDir)
    .map((item) => resolvePreferredDownloadUrl(item, origin) ?? "")
    .filter(Boolean)
    .join("\n");
}
