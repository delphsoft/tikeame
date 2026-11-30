"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Footer } from "@/components/Footer";
import { SiteHeader } from "@/components/SiteHeader";
import { competitorRows, winners } from "@/lib/competitor-sim";
import { fmtARS } from "@/lib/money";
import { FREE_TICKETS, formatPct, quoteFees, type PaymentMethod } from "@/lib/pricing";

export default function SimulacionPage() {
  const [price, setPrice] = useState(10000);
  const [qty, setQty] = useState(1);
  const [sold, setSold] = useState(0);
  const [method, setMethod] = useState<PaymentMethod>("card");
  const [gmv, setGmv] = useState(0);

  const list = price * qty;
  const q = useMemo(
    () => quoteFees(list, { method, ticketsSold: sold, monthlyGmv: gmv, provider: "mobbex" }),
    [list, method, sold, gmv],
  );
  const rows = useMemo(
    () => competitorRows(list, { method, ticketsSold: sold, monthlyGmv: gmv }),
    [list, method, sold, gmv],
  );
  const { cheapestBuyer, bestOrg } = winners(rows);
  const tk = rows.find((r) => r.id === "tickeame")!;

  const netPct = list ? (q.organizerNet / list) * 100 : 0;
  const mxPct = list ? (q.processorFee / list) * 100 : 0;
  const tkPctBar = list ? (q.platformFee / list) * 100 : 0;

  return (
    <div className="min-h-screen bg-cream">
      <SiteHeader variant="organizers" />
      <main className="mx-auto max-w-[1240px] px-5 py-10 md:px-12">
        <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-coral">Simulación</p>
        <h1 className="mt-2 font-display text-[40px] uppercase leading-[0.95] text-ink md:text-[56px]">
          Qué paga el público y qué te queda
        </h1>
        <p className="mt-4 max-w-2xl text-[15px] font-semibold text-muted">
          Mobbex no es un recargo en el checkout: se descuenta de tu liquidación, como un posnet.
          Tickeame 0% hasta {FREE_TICKETS} entradas. Después 2,5%. El fan paga el flyer.
        </p>

        <div className="mt-8 grid gap-3 rounded-md border-2 border-ink bg-white p-5 md:grid-cols-4">
          <label className="text-xs font-extrabold uppercase tracking-[0.08em] text-ink">
            Precio flyer (1 entrada)
            <input
              type="range"
              min={2000}
              max={80000}
              step={500}
              value={price}
              onChange={(e) => setPrice(Number(e.target.value))}
              className="mt-2 w-full"
            />
            <div className="mt-1 font-display text-2xl text-coral">{fmtARS(price)}</div>
          </label>
          <label className="text-xs font-extrabold uppercase tracking-[0.08em] text-ink">
            Cantidad en esta compra
            <input
              type="range"
              min={1}
              max={8}
              value={qty}
              onChange={(e) => setQty(Number(e.target.value))}
              className="mt-2 w-full"
            />
            <div className="mt-1 font-display text-2xl">{qty}</div>
          </label>
          <label className="text-xs font-extrabold uppercase tracking-[0.08em] text-ink">
            Entradas ya vendidas (lifetime)
            <input
              type="range"
              min={0}
              max={250}
              value={sold}
              onChange={(e) => setSold(Number(e.target.value))}
              className="mt-2 w-full"
            />
            <div className="mt-1 font-display text-2xl">
              {sold}/{FREE_TICKETS}
            </div>
          </label>
          <div className="text-xs font-extrabold uppercase tracking-[0.08em] text-ink">
            Medio
            <div className="mt-2 flex gap-2">
              {(
                [
                  ["card", "Tarjeta"],
                  ["transfer", "Débito / transf."],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMethod(id)}
                  className={`rounded border-2 px-3 py-2 text-sm font-extrabold ${
                    method === id ? "border-coral bg-coral/10" : "border-border"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="mt-3 block font-bold normal-case tracking-normal text-muted">
              GMV mes (para el 2% si &gt; $10M)
              <input
                type="number"
                value={gmv}
                onChange={(e) => setGmv(Number(e.target.value) || 0)}
                className="mt-1 w-full rounded border border-border px-2 py-1.5 font-sans text-sm font-bold text-ink"
              />
            </label>
          </div>
        </div>

        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          <div className="rounded-[28px] border-2 border-ink bg-[#1a122e] p-5 text-cream shadow-[8px_8px_0_#2b1d4a]">
            <div className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-coral">
              Checkout del público
            </div>
            <div className="mt-3 font-display text-3xl uppercase">NEÓN · General</div>
            <div className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <span>
                  {qty}× entrada
                </span>
                <span>{fmtARS(list)}</span>
              </div>
              <div className="flex justify-between text-teal">
                <span>Cargo de servicio</span>
                <span>$0</span>
              </div>
              <div className="flex justify-between border-t border-white/15 pt-2 font-extrabold">
                <span>Paga hoy</span>
                <span>{fmtARS(q.total)}</span>
              </div>
            </div>
            <div className="mt-5 rounded-xl bg-teal/15 px-4 py-3 text-[13px] font-semibold text-teal">
              Pagás el precio de la entrada. Sin cargo de servicio.
            </div>
            <button type="button" className="mt-4 w-full rounded-xl bg-coral py-3 text-sm font-extrabold text-white">
              Pagar {fmtARS(q.total)} · Mobbex
            </button>
          </div>

          <div className="rounded-md border-2 border-ink bg-white p-5">
            <div className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-coral">
              Liquidación organizador
            </div>
            <div className="mt-2 font-display text-3xl">{fmtARS(q.organizerNet)}</div>
            <p className="text-sm font-bold text-muted">{q.tierLabel} · te llega al instante</p>
            <div className="mt-4 h-8 overflow-hidden rounded-full border-2 border-ink flex">
              <div className="bg-teal" style={{ width: `${netPct}%` }} title="Neto" />
              <div className="bg-ink" style={{ width: `${mxPct}%` }} title="Mobbex" />
              <div className="bg-coral" style={{ width: `${tkPctBar}%` }} title="Tickeame" />
            </div>
            <ul className="mt-4 space-y-2 text-sm font-semibold">
              <li className="flex justify-between">
                <span>Público pagó</span>
                <span>{fmtARS(q.total)}</span>
              </li>
              <li className="flex justify-between text-ink">
                <span>Mobbex {formatPct(q.processorPct)} (procesador)</span>
                <span>−{fmtARS(q.processorFee)}</span>
              </li>
              <li className="flex justify-between text-coral">
                <span>Tickeame {formatPct(q.platformPct)}</span>
                <span>−{fmtARS(q.platformFee)}</span>
              </li>
              <li className="flex justify-between border-t border-border pt-2 font-extrabold">
                <span>Neto en tu cuenta</span>
                <span className="text-teal">{fmtARS(q.organizerNet)}</span>
              </li>
            </ul>
            <p className="mt-3 text-xs text-muted">
              Costo total para vos: {formatPct(q.organizerCostPct)} del flyer. Mobbex se ve acá, no en el
              checkout del fan.
            </p>
          </div>
        </div>

        <h2 className="mt-12 font-display text-3xl uppercase">Misma venta, cada ticketera</h2>
        <p className="mt-2 max-w-2xl text-sm font-semibold text-muted">
          Flyer {fmtARS(list)}. Números de competencia son estimados de mercado (2026), no tarifas
          contractuales. Tickeame usa el motor real de cobro.
        </p>

        <div className="mt-5 overflow-x-auto rounded-md border-2 border-ink bg-white">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="bg-ink text-cream">
              <tr>
                <th className="px-3 py-3 font-extrabold">Plataforma</th>
                <th className="px-3 py-3 font-extrabold">Paga el público</th>
                <th className="px-3 py-3 font-extrabold">Extra vs flyer</th>
                <th className="px-3 py-3 font-extrabold">Te llega</th>
                <th className="px-3 py-3 font-extrabold">Te descuentan</th>
                <th className="px-3 py-3 font-extrabold">Cuándo</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const hiBuyer = row.id === cheapestBuyer.id;
                const hiOrg = row.id === bestOrg.id;
                return (
                  <tr
                    key={row.id}
                    className={`border-t border-border ${row.id === "tickeame" ? "bg-coral/10" : ""}`}
                  >
                    <td className="px-3 py-3">
                      <div className="font-extrabold">{row.name}</div>
                      <div className="text-[11px] text-muted">{row.note}</div>
                    </td>
                    <td className={`px-3 py-3 font-extrabold ${hiBuyer ? "text-teal" : ""}`}>
                      {fmtARS(row.buyerPays)}
                      {hiBuyer && <div className="text-[10px] uppercase">más barato p/ el fan</div>}
                    </td>
                    <td className="px-3 py-3">{row.buyerExtra ? `+${fmtARS(row.buyerExtra)}` : "—"}</td>
                    <td className={`px-3 py-3 font-extrabold ${hiOrg ? "text-teal" : ""}`}>
                      {fmtARS(row.organizerNet)}
                      {hiOrg && <div className="text-[10px] uppercase">más neto al toque</div>}
                    </td>
                    <td className="px-3 py-3">{formatPct(row.organizerCutPct)}</td>
                    <td className="px-3 py-3">{row.payout}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <details className="mt-3 text-xs text-muted">
          <summary className="cursor-pointer font-bold">Supuestos de competencia</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {rows
              .filter((r) => r.id !== "tickeame")
              .map((r) => (
                <li key={r.id}>
                  <b>{r.name}:</b> {r.assumption}
                </li>
              ))}
          </ul>
        </details>

        <section className="mt-12 rounded-md border-2 border-ink bg-ink p-6 text-cream">
          <h2 className="font-display text-3xl uppercase">Dónde sos competitivo</h2>
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            <div>
              <div className="text-coral text-[11px] font-extrabold uppercase">Vs Passline / Ticketek</div>
              <p className="mt-2 text-sm font-semibold">
                El fan paga {fmtARS(tk.buyerPays)} acá vs {fmtARS(rows.find((r) => r.id === "passline")!.buyerPays)} /
                {fmtARS(rows.find((r) => r.id === "ticketek")!.buyerPays)}. Y cobrás hoy, no en 10 días.
              </p>
            </div>
            <div>
              <div className="text-coral text-[11px] font-extrabold uppercase">Vs Tickean</div>
              <p className="mt-2 text-sm font-semibold">
                Ellos le suman ~15% al público ({fmtARS(rows.find((r) => r.id === "tickean")!.buyerPays)}). Vos{" "}
                {fmtARS(tk.buyerPays)}. Neto tuyo {fmtARS(tk.organizerNet)} vs{" "}
                {fmtARS(rows.find((r) => r.id === "tickean")!.organizerNet)} (ellos igual te descuentan MP ~8,5%).
              </p>
            </div>
            <div>
              <div className="text-coral text-[11px] font-extrabold uppercase">Vs Fanz / qrTicket</div>
              <p className="mt-2 text-sm font-semibold">
                Mismo “fan sin cargo”, pero tu procesador es ~3,2% no ~8,5% MP, y Tickeame 0% las primeras{" "}
                {FREE_TICKETS}. All-in ~{formatPct(q.organizerCostPct)} vs ~18% Fanz o MP+créditos en qrTicket.
              </p>
            </div>
          </div>
          <p className="mt-6 text-sm font-bold text-muted2">
            Frase: el público no paga extra; las primeras 100 Tickeame es 0%; después ~{formatPct(q.organizerCostPct)}{" "}
            all-in (Mobbex + Tickeame) y la plata entra al toque.
          </p>
        </section>

        <p className="mt-8 text-sm">
          <Link href="/organizadores" className="font-extrabold text-coral">
            ← Organizadores
          </Link>
          {" · "}
          <Link href="/checkout" className="font-extrabold text-ink">
            Checkout real
          </Link>
        </p>
      </main>
      <Footer />
    </div>
  );
}
