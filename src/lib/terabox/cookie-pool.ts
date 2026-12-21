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

function normalizeCookieEntry(raw: string): string {
  const cleaned = raw.trim();
  if (!cleaned) return "";
  if (cleaned.includes("=")) return cleaned;
  return `ndus=${cleaned}`;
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
