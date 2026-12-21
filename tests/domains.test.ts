import { describe, expect, it } from "vitest";
import {
  classifyFileCategory,
  formatBytes,
  isKnownTeraBoxHost,
  parseBatchLinks,
  parseTeraBoxUrl,
} from "@/lib/terabox/domains";
import { extractJsTokenFromHtml } from "@/lib/terabox/resolver";

describe("TeraBox domain & URL parser", () => {
  it("accepts known mirror domains and subdomains", () => {
    expect(isKnownTeraBoxHost("terabox.com")).toBe(true);
    expect(isKnownTeraBoxHost("www.1024terabox.com")).toBe(true);
    expect(isKnownTeraBoxHost("teraboxapp.com")).toBe(true);
    expect(isKnownTeraBoxHost("evil-terabox.com")).toBe(false);
    expect(isKnownTeraBoxHost("example.com")).toBe(false);
  });

  it("parses /s/ short links and normalizes surl without leading 1", () => {
    const parsed = parseTeraBoxUrl("https://1024terabox.com/s/1AbCdEfGhIjKl");
    expect(parsed).not.toBeNull();
    expect(parsed?.shortCode).toBe("1AbCdEfGhIjKl");
    expect(parsed?.surlParam).toBe("AbCdEfGhIjKl");
    expect(parsed?.canonicalUrl).toBe(
      "https://www.1024terabox.com/sharing/link?surl=AbCdEfGhIjKl"
    );
  });

  it("parses query-based ?surl= share links and scheme-less inputs", () => {
    const parsed = parseTeraBoxUrl("teraboxlink.com/sharing/link?surl=XyZ987654");
    expect(parsed).not.toBeNull();
    expect(parsed?.surlParam).toBe("XyZ987654");

    // Preserve leading "1" when already in ?surl= query format
    const queryWithOne = parseTeraBoxUrl("https://dm.terabox.com/sharing/link?surl=1KeepLeadingOne");
    expect(queryWithOne?.surlParam).toBe("1KeepLeadingOne");

    // Extract embedded URL from copied chat/app text and newer mirror domains
    const fromText = parseTeraBoxUrl("Watch now: https://terasharefile.com/s/1SingleFile99!");
    expect(fromText?.surlParam).toBe("SingleFile99");
  });

  it("rejects non-TeraBox URLs and invalid short codes", () => {
    expect(parseTeraBoxUrl("https://google.com/s/1AbCdEfGh")).toBeNull();
    expect(parseTeraBoxUrl("https://terabox.com/s/ab")).toBeNull();
    expect(parseTeraBoxUrl("javascript:alert(1)")).toBeNull();
  });

  it("deduplicates and caps batch links while reporting invalid lines", () => {
    const input = [
      "https://terabox.com/s/1AlphaBeta1",
      "https://1024terabox.com/s/1AlphaBeta1",
      "https://not-a-valid-site.example/foo",
      "https://teraboxapp.com/s/1GammaDelta2",
      "https://freeterabox.com/s/1EpsilonZeta3",
    ].join("\n");

    const result = parseBatchLinks(input, 2);
    expect(result.valid).toHaveLength(2);
    expect(result.invalid).toEqual(["https://not-a-valid-site.example/foo"]);
    expect(result.truncated).toBe(true);
  });

  it("classifies file categories and formats bytes cleanly", () => {
    expect(classifyFileCategory("movie.mkv", false)).toBe("video");
    expect(classifyFileCategory("photo.webp", false)).toBe("image");
    expect(classifyFileCategory("archive.7z", false)).toBe("archive");
    expect(classifyFileCategory("anything", true)).toBe("folder");
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1536)).toBe("1.50 KB");
    expect(formatBytes(1024 * 1024 * 250)).toBe("250 MB");
  });

  it("extracts 192-char jsToken from encoded TeraBox share page HTML", () => {
    const token192 = "A".repeat(192);
    const html = `<script>eval(decodeURIComponent(\`function%20fn%28a%29%7Bwindow.jsToken%20%3D%20a%7D%3Bfn%28%22${token192}%22%29\`))</script>`;
    expect(extractJsTokenFromHtml(html)).toBe(token192);
  });
});
