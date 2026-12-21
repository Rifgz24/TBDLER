# Security Policy

## Architectural Safeguards

TBDLER runs from a public repository while keeping all runtime credentials in server environment variables.

- TeraBox `ndus` cookies stay inside `TERABOX_NDUS_COOKIES` on the server and are never serialized to client code or returned by `/api/health`.
- Requests to `/api/proxy` and `/api/stream` require HMAC-SHA256 tokens signed with `PROXY_SIGNING_SECRET`, checked with `timingSafeEqual`, scoped by mode (`download` or `stream`), and expired after 30 minutes.
- Initial upstream targets must match an explicit TeraBox host allowlist. Redirect hops require HTTPS and reject embedded credentials, loopback or local domains, and raw IPv4/IPv6 literals to prevent SSRF.
- IP sliding-window rate limiting guards `/api/resolve` and `/api/folder`, with optional Cloudflare Turnstile verification on public deployments.

## Reporting a Vulnerability

If you find a security issue such as an SSRF bypass, token validation flaw, or credential leak, do not open a public issue with exploit details. Report it privately through GitHub Security Advisories on this repository or contact `@Rifgz24` on GitHub with reproduction steps and affected file paths.
