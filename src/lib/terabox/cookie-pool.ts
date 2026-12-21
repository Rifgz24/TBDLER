export interface CookieSlot {
  id: number;
  cookieHeader: string;
  failCount: number;
  cooldownUntil: number;
}

export interface CookiePoolStatus {
  total: number;
  healthy: number;
  coolingDown: number;
}

const DEFAULT_COOLDOWN_MS = 5 * 60 * 1000;
const IGNORED_COOKIE_ATTR_PREFIX = /^(expires|max-age|path|domain|samesite|secure|httponly)\b/i;

const RAW_NDUS_VALUE_PATTERN = /^[A-Za-z0-9+/_\-~.%]+={0,2}$/;

function normalizeCookieEntry(raw: string): string {
  const cleaned = raw.trim();
  if (!cleaned) return "";
  if (IGNORED_COOKIE_ATTR_PREFIX.test(cleaned)) return "";

  if (/(^|;\s*)ndus\s*=/i.test(cleaned)) {
    return cleaned;
  }

  // Raw ndus values may end in base64 "=" or "==" padding and must still get prefixed.
  if (RAW_NDUS_VALUE_PATTERN.test(cleaned)) {
    return `ndus=${cleaned}`;
  }

  return "";
}

export class CookiePool {
  private slots: CookieSlot[];
  private cursor = 0;

  constructor(rawEntries: string[]) {
    this.slots = rawEntries
      .map(normalizeCookieEntry)
      .filter(Boolean)
      .map((cookieHeader, idx) => ({
        id: idx,
        cookieHeader,
        failCount: 0,
        cooldownUntil: 0,
      }));
  }

  static fromEnv(envValue = process.env.TERABOX_NDUS_COOKIES ?? ""): CookiePool {
    const entries = envValue
      .split(/[,\n]+/)
      .map((v) => v.trim())
      .filter(Boolean);
    return new CookiePool(entries);
  }

  get size(): number {
    return this.slots.length;
  }

  getById(slotId: number): CookieSlot | null {
    return this.slots.find((s) => s.id === slotId) ?? null;
  }

  getOrderedSlots(preferredId?: number, now = Date.now()): CookieSlot[] {
    if (this.slots.length === 0) return [];
    const ordered: CookieSlot[] = [];
    const seen = new Set<number>();

    if (typeof preferredId === "number") {
      const preferred = this.getById(preferredId);
      if (preferred) {
        ordered.push(preferred);
        seen.add(preferred.id);
      }
    }

    for (const slot of this.slots) {
      if (!seen.has(slot.id) && slot.cooldownUntil <= now) {
        ordered.push(slot);
        seen.add(slot.id);
      }
    }

    for (const slot of this.slots) {
      if (!seen.has(slot.id)) {
        ordered.push(slot);
        seen.add(slot.id);
      }
    }

    return ordered;
  }

  acquire(now = Date.now()): CookieSlot | null {
    if (this.slots.length === 0) return null;

    for (let offset = 0; offset < this.slots.length; offset++) {
      const idx = (this.cursor + offset) % this.slots.length;
      const slot = this.slots[idx];
      if (slot.cooldownUntil <= now) {
        this.cursor = (idx + 1) % this.slots.length;
        return slot;
      }
    }

    return null;
  }

  markFailure(slotId: number, cooldownMs = DEFAULT_COOLDOWN_MS, now = Date.now()): void {
    const slot = this.slots.find((s) => s.id === slotId);
    if (!slot) return;
    slot.failCount += 1;
    slot.cooldownUntil = now + cooldownMs;
  }

  markSuccess(slotId: number): void {
    const slot = this.slots.find((s) => s.id === slotId);
    if (!slot) return;
    slot.failCount = 0;
    slot.cooldownUntil = 0;
  }

  getStatus(now = Date.now()): CookiePoolStatus {
    let healthy = 0;
    let coolingDown = 0;
    for (const slot of this.slots) {
      if (slot.cooldownUntil <= now) {
        healthy += 1;
      } else {
        coolingDown += 1;
      }
    }
    return {
      total: this.slots.length,
      healthy,
      coolingDown,
    };
  }
}

let cachedEnvSignature: string | null = null;
let cachedPool: CookiePool | null = null;

export function getSharedCookiePool(): CookiePool {
  const signature = process.env.TERABOX_NDUS_COOKIES ?? "";
  if (!cachedPool || cachedEnvSignature !== signature) {
    cachedPool = CookiePool.fromEnv(signature);
    cachedEnvSignature = signature;
  }
  return cachedPool;
}
