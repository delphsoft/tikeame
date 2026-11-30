#!/usr/bin/env node
/**
 * Carga concurrente contra un host Tickeame.
 *   BASE=http://localhost:3000 node scripts/load-checkout.mjs
 * No uses producción con --checkout a lo loco: crea órdenes Mobbex.
 */
const BASE = process.env.BASE || "http://localhost:3000";
const CHECKOUT_N = Number(process.env.CHECKOUT_N || 40);
const GET_N = Number(process.env.GET_N || 80);
const SAME_IP_N = Number(process.env.SAME_IP_N || 25);
const CONCURRENCY = Number(process.env.CONCURRENCY || 20);

function stats(ms) {
  const s = [...ms].sort((a, b) => a - b);
  if (!s.length) return { n: 0 };
  const pct = (p) => s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
  return {
    n: s.length,
    min: s[0],
    p50: pct(50),
    p95: pct(95),
    max: s[s.length - 1],
  };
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
    return { ok: res.ok, status: res.status, ms, err: extra || null };
  } catch (e) {
    return { ok: false, status: 0, ms: Date.now() - t0, err: e instanceof Error ? e.message : "fail" };
  }
}

function summarize(label, rows) {
  const ok = rows.filter((r) => r.ok);
  const by = {};
  for (const r of rows) {
    const k = r.err ? `err:${r.err}` : String(r.status);
    by[k] = (by[k] || 0) + 1;
  }
  console.log(`\n=== ${label} ===`);
  console.log("status", by);
  console.log("ok", ok.length, "/", rows.length);
  console.log("latency_ms", stats(rows.map((r) => r.ms)));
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

const reads = Array.from({ length: GET_N }, (_, i) => i);
const waveGet = await pool(reads, CONCURRENCY, async (i) => {
  const path = i % 3 === 0 ? "/" : i % 3 === 1 ? "/eventos/neon" : "/api/events";
  const r = await getPath(path);
  return { ...r, path };
});
summarize(`GET mix n=${GET_N} conc=${CONCURRENCY} ${BASE}`, waveGet);

const sameIp = Array.from({ length: SAME_IP_N }, (_, i) => i);
const waveLimit = await pool(sameIp, 10, (i) => postCheckout("203.0.113.10", i));
summarize(`POST /api/checkout SAME IP n=${SAME_IP_N} (rate limit 20/15min)`, waveLimit);

const many = Array.from({ length: CHECKOUT_N }, (_, i) => i);
const waveBuy = await pool(many, CONCURRENCY, (i) => postCheckout(`198.51.100.${(i % 250) + 1}`, 1000 + i));
summarize(`POST /api/checkout unique IP n=${CHECKOUT_N} conc=${CONCURRENCY}`, waveBuy);

const modes = {};
for (const r of waveBuy) {
  // peek bodies would need rewrite; statuses enough
  const k = r.status;
  modes[k] = (modes[k] || 0) + 1;
}
console.log("\nDone.");
