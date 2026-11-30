type Bucket = { n: number; reset: number };

const buckets = new Map<string, Bucket>();

export function clientIp(req: Request) {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]?.trim() || "unknown";
  return req.headers.get("x-real-ip") || "local";
}

function prune(now: number) {
  if (buckets.size <= 4000) return;
  for (const [k, b] of buckets) {
    if (b.reset < now) buckets.delete(k);
  }
}

export function rateLimitPeek(key: string, windowMs: number) {
  const now = Date.now();
  const prev = buckets.get(key);
  if (!prev || prev.reset < now) return 0;
  return prev.n;
}

export function rateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  prune(now);
  const prev = buckets.get(key);
  if (!prev || prev.reset < now) {
    buckets.set(key, { n: 1, reset: now + windowMs });
    return true;
  }
  if (prev.n >= limit) return false;
  prev.n += 1;
  return true;
}

const CHECKOUT_WINDOW_MS = 15 * 60 * 1000;
const CHECKOUT_GLOBAL_MAX = 800;
const CHECKOUT_IP_QUIET = 80;
const CHECKOUT_IP_BURST = 150;
const CHECKOUT_BURST_AFTER = 25;

/** Por IP: 80/15 min; si hay ráfaga global (≥25 checkouts/15 min) sube a 150 (wifi de recinto). */
export function allowCheckout(ip: string) {
  const globalN = rateLimitPeek("checkout:global", CHECKOUT_WINDOW_MS);
  const ipLimit = globalN >= CHECKOUT_BURST_AFTER ? CHECKOUT_IP_BURST : CHECKOUT_IP_QUIET;
  if (!rateLimit(`checkout:${ip}`, ipLimit, CHECKOUT_WINDOW_MS)) {
    return { ok: false as const, status: 429 as const, error: "Demasiados intentos. Probá en un rato." };
  }
  if (!rateLimit("checkout:global", CHECKOUT_GLOBAL_MAX, CHECKOUT_WINDOW_MS)) {
    return { ok: false as const, status: 503 as const, error: "Hay mucha demanda. Reintentá en un minuto." };
  }
  return { ok: true as const, ipLimit };
}
