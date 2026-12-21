import { describe, expect, it } from "vitest";
import { createProxyToken, verifyProxyToken } from "@/lib/security/proxy-token";
import { SlidingWindowRateLimiter } from "@/lib/security/rate-limit";
import {
  buildContentDisposition,
  isAllowedUpstreamUrl,
  isSafePublicHttpsUrl,
  sanitizeFilename,
} from "@/lib/security/url-guard";

describe("Security guards", () => {
  it("enforces strict SSRF allowlist on upstream URLs", () => {
    expect(
      isAllowedUpstreamUrl("https://d.1024tera.com/file/12345?sign=abc")
    ).toBe(true);
    expect(
      isAllowedUpstreamUrl("https://data.terabox.com/stream/video.m3u8")
    ).toBe(true);

    // Must block HTTP, localhost, private IPs, arbitrary domains, and embedded creds
    expect(isAllowedUpstreamUrl("http://d.1024tera.com/file/12345")).toBe(false);
    expect(isAllowedUpstreamUrl("https://127.0.0.1/secret")).toBe(false);
    expect(isAllowedUpstreamUrl("https://169.254.169.254/latest/meta-data")).toBe(false);
    expect(isAllowedUpstreamUrl("https://localhost:3000/api/health")).toBe(false);
    expect(isAllowedUpstreamUrl("https://evil-terabox.com/file")).toBe(false);
    expect(isAllowedUpstreamUrl("https://user:pass@d.1024tera.com/file")).toBe(false);

    // Redirect CDN guard allows public HTTPS CDNs but blocks private/local/IP/HTTP
    expect(isSafePublicHttpsUrl("https://d-jp02-zen.teraboxcdn.net/file/123")).toBe(true);
    expect(isSafePublicHttpsUrl("https://169.254.169.254/latest/meta-data")).toBe(false);
    expect(isSafePublicHttpsUrl("https://localhost/internal")).toBe(false);
    expect(isSafePublicHttpsUrl("http://cdn.example.com/file")).toBe(false);
  });

  it("sanitizes filenames against header injection and traversal", () => {
    expect(sanitizeFilename("movie\r\nX-Injected: yes.mp4")).toBe(
      "movieX-Injected_ yes.mp4"
    );
    expect(sanitizeFilename("../../etc/passwd")).toBe(".._.._etc_passwd");
    expect(sanitizeFilename("...")).toBe("...");
    expect(sanitizeFilename("..")).toBe("download.bin");
    expect(buildContentDisposition('clip "demo".mp4')).toContain("attachment;");
  });

  it("signs, verifies, and rejects tampered or expired proxy tokens", () => {
    const secret = "unit-test-secret-with-more-than-32-chars";
    const token = createProxyToken(
      {
        url: "https://d.1024tera.com/file/abc",
        filename: "demo.mp4",
        mode: "download",
      },
      60,
      secret
    );

    const ok = verifyProxyToken(token, "download", secret);
    expect(ok).not.toBeNull();
    expect(ok?.f).toBe("demo.mp4");

    // Wrong mode rejected
    expect(verifyProxyToken(token, "stream", secret)).toBeNull();

    // Tampered token rejected
    const tampered = `${token.slice(0, -2)}xx`;
    expect(verifyProxyToken(tampered, "download", secret)).toBeNull();

    // Expired token rejected
    const farFuture = Math.floor(Date.now() / 1000) + 120;
    expect(verifyProxyToken(token, "download", secret, farFuture)).toBeNull();
  });

  it("enforces sliding-window rate limits per IP", () => {
    const limiter = new SlidingWindowRateLimiter(2, 60);
    expect(limiter.check("1.2.3.4", 1000).allowed).toBe(true);
    expect(limiter.check("1.2.3.4", 2000).allowed).toBe(true);

    const blocked = limiter.check("1.2.3.4", 3000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

    // Separate IP unaffected
    expect(limiter.check("5.6.7.8", 3000).allowed).toBe(true);

    // Recovers after window elapses
    expect(limiter.check("1.2.3.4", 62_000).allowed).toBe(true);
  });
});
