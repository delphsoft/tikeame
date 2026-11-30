#!/usr/bin/env node
/**
 * Carga concurrente contra un host Tickeame.
 *   BASE=http://localhost:3000 node scripts/load-checkout.mjs
 * Producción crea checkouts Mobbex (sandbox si MOBBEX_TEST=1). Usá CHECKOUT_N chico ahí.
 */
const BASE = process.env.BASE || "http://localhost:3000";
const CHECKOUT_N = Number(process.env.CHECKOUT_N || 40);
const GET_N = Number(process.env.GET_N || 80);
const SAME_IP_N = Number(process.env.SAME_IP_N || 90);
const CONCURRENCY = Number(process.env.CONCURRENCY || 20);
const SKIP_CHECKOUT = process.env.SKIP_CHECKOUT === "1";

function stats(ms) {
  const s = [...ms].filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (!s.length) return { n: 0 };
  const pct = (p) => s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
  return { n: s.length, min: s[0], p50: pct(50), p95: pct(95), max: s[s.length - 1] };
}

async function pool(items, limit, fn) {
  const out = [];
  let i = 0;
  async function worker() {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

function parseTiming(header) {
  const out = { app: null, processor: null };
  if (!header) return out;
  for (const part of header.split(",")) {
    const [name, ...rest] = part.trim().split(";");
    const dur = rest.find((r) => r.trim().startsWith("dur="));
    if (!dur) continue;
    const n = Number(dur.split("=")[1]);
    if (name === "app") out.app = n;
    if (name === "processor") out.processor = n;
  }
  return out;
}

async function timed(fn) {
  const t0 = Date.now();
  try {
    const res = await fn();
    const ms = Date.now() - t0;
    let extra = "";
    try {
      const j = await res.clone().json();
      extra = j.mode || j.error || "";
    } catch {
      extra = "";
    }
    const timing = parseTiming(res.headers.get("server-timing"));
    const ipLimit = res.headers.get("x-ratelimit-limit");
    return {
      ok: res.ok,
      status: res.status,
      ms,
      err: extra || null,
      appMs: timing.app,
      processorMs: timing.processor,
      ipLimit: ipLimit ? Number(ipLimit) : null,
    };
  } catch (e) {
    return {
      ok: false,
      status: 0,
      ms: Date.now() - t0,
      err: e instanceof Error ? e.message : "fail",
      appMs: null,
      processorMs: null,
      ipLimit: null,
    };
  }
}

function summarize(label, rows) {
  const ok = rows.filter((r) => r.ok);
  const by = {};
  for (const r of rows) {
    const k = r.err ? `${r.status}:${String(r.err).slice(0, 48)}` : String(r.status);
    by[k] = (by[k] || 0) + 1;
  }
  console.log(`\n=== ${label} ===`);
  console.log("status", by);
  console.log("ok", ok.length, "/", rows.length);
  console.log("total_ms", stats(rows.map((r) => r.ms)));
  const app = rows.map((r) => r.appMs).filter((n) => n != null);
  const proc = rows.map((r) => r.processorMs).filter((n) => n != null);
  if (app.length) console.log("app_ms (Tickeame)", stats(app));
  if (proc.length) console.log("processor_ms (Mobbex)", stats(proc));
  const limits = [...new Set(rows.map((r) => r.ipLimit).filter((n) => n != null))];
  if (limits.length) console.log("ipLimit header", limits);
}

async function getPath(path) {
  return timed(() => fetch(`${BASE}${path}`, { headers: { "cache-control": "no-store" } }));
}

async function postCheckout(ip, n) {
  return timed(() =>
    fetch(`${BASE}/api/checkout`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": ip,
        origin: BASE,
      },
      body: JSON.stringify({
        eventSlug: "neon",
        qty: { general: 1 },
        name: `Load ${n}`,
        email: `load${n}@tickeame.test`,
        dni: "29608937",
        iva: "Consumidor Final",
        paymentMethod: "card",
      }),
    }),
  );
}

console.log(`BASE=${BASE} GET_N=${GET_N} CHECKOUT_N=${CHECKOUT_N} SAME_IP_N=${SAME_IP_N} conc=${CONCURRENCY}`);

const warmup = await getPath("/");
console.log("warmup", warmup.status, warmup.ms, "ms");

const reads = Array.from({ length: GET_N }, (_, i) => i);
const getJob = pool(reads, CONCURRENCY, async (i) => {
  const path = i % 3 === 0 ? "/" : i % 3 === 1 ? "/eventos/neon" : "/api/events";
  const r = await getPath(path);
  return { ...r, path };
});

if (SKIP_CHECKOUT) {
  const waveGet = await getJob;
  summarize(`GET mix n=${GET_N} conc=${CONCURRENCY}`, waveGet);
  console.log("\nDone (SKIP_CHECKOUT).");
  process.exit(0);
}

// Same-IP primero, con global en 0 → cupo quiet 80. Después unique IPs + GET en paralelo.
const sameIp = Array.from({ length: SAME_IP_N }, (_, i) => i);
const waveLimit = await pool(sameIp, 25, (i) => postCheckout("203.0.113.10", i));
summarize(`POST /api/checkout SAME IP n=${SAME_IP_N} (quiet 80 / burst 150)`, waveLimit);
const sameOk = waveLimit.filter((r) => r.ok).length;
const same429 = waveLimit.filter((r) => r.status === 429).length;
const same503 = waveLimit.filter((r) => r.status === 503).length;
console.log(`IP capacity: ${sameOk} allowed, ${same429} x 429, ${same503} x 503 of ${SAME_IP_N}`);

const many = Array.from({ length: CHECKOUT_N }, (_, i) => i);
const buyJob = pool(many, CONCURRENCY, (i) => postCheckout(`198.51.100.${(i % 250) + 1}`, 2000 + i));

const [waveGet, waveBuy] = await Promise.all([getJob, buyJob]);
summarize(`GET mix DURANTE checkout n=${GET_N} conc=${CONCURRENCY}`, waveGet);
summarize(`POST /api/checkout unique IP n=${CHECKOUT_N} conc=${CONCURRENCY}`, waveBuy);
console.log("Done.");
