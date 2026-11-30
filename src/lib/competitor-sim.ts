import { quoteFees, type PaymentMethod } from "@/lib/pricing";
import { fmtARS } from "@/lib/money";

function r2(n: number) {
  return Math.round(n * 100) / 100;
}

export type CompetitorId =
  | "tickeame"
  | "tickean"
  | "passline"
  | "ticketek"
  | "fanz"
  | "qrticket"
  | "mbticket";

export type CompetitorRow = {
  id: CompetitorId;
  name: string;
  note: string;
  buyerPays: number;
  buyerExtra: number;
  organizerNet: number;
  organizerCutPct: number;
  payout: "al instante" | "5–10 días";
  assumption: string;
};

/** Modelos de mercado (docs internos, 2026). El % al comprador es cargo encima del flyer. */
export function competitorRows(
  listPrice: number,
  opts: { method?: PaymentMethod; ticketsSold?: number; monthlyGmv?: number } = {},
): CompetitorRow[] {
  const P = Math.max(0, listPrice);
  const q = quoteFees(P, {
    method: opts.method ?? "card",
    ticketsSold: opts.ticketsSold ?? 0,
    monthlyGmv: opts.monthlyGmv ?? 0,
    provider: "mobbex",
  });

  const mpCard = 0.085;
  const fanzIva = 0.0826 * 1.21;

  const tickeanBuyer = r2(P * 1.15);
  const passlineBuyer = r2(P * 1.08);
  const ticketekBuyer = r2(P * 1.12);
  const mbBuyer = r2(P);

  return [
    {
      id: "tickeame",
      name: "Tickeame",
      note: q.tierLabel,
      buyerPays: q.total,
      buyerExtra: r2(q.total - P),
      organizerNet: q.organizerNet,
      organizerCutPct: q.organizerCostPct,
      payout: "al instante",
      assumption: `Flyer ${fmtARS(P)}. Público = flyer. Sale Mobbex ${q.processorPct}% + Tickeame ${q.platformPct}%.`,
    },
    {
      id: "tickean",
      name: "Tickean",
      note: "~15% al comprador + MP al organizador",
      buyerPays: tickeanBuyer,
      buyerExtra: r2(tickeanBuyer - P),
      organizerNet: r2(P * (1 - mpCard)),
      organizerCutPct: r2(mpCard * 100),
      payout: "al instante",
      assumption: "Público paga +15%. Organizador cobra el flyer menos ~8,5% MP.",
    },
    {
      id: "passline",
      name: "Passline",
      note: "6–10% + demora post-evento",
      buyerPays: passlineBuyer,
      buyerExtra: r2(passlineBuyer - P),
      organizerNet: r2(P * 0.92),
      organizerCutPct: 8,
      payout: "5–10 días",
      assumption: "Cargo ~8% al público. Organizador 8% menos, plata a la semana.",
    },
    {
      id: "ticketek",
      name: "Ticketek",
      note: "cargo alto, opaca, post-evento",
      buyerPays: ticketekBuyer,
      buyerExtra: r2(ticketekBuyer - P),
      organizerNet: r2(P * 0.88),
      organizerCutPct: 12,
      payout: "5–10 días",
      assumption: "Estimado +12% al público y −12% al organizador (no publican tarifa).",
    },
    {
      id: "fanz",
      name: "Fanz",
      note: "8,26%+IVA + procesador aparte (white-label)",
      buyerPays: P,
      buyerExtra: 0,
      organizerNet: r2(P * (1 - fanzIva - mpCard)),
      organizerCutPct: r2((fanzIva + mpCard) * 100),
      payout: "al instante",
      assumption: "Público = flyer. Organizador: 8,26%+IVA (~10%) + MP ~8,5%.",
    },
    {
      id: "qrticket",
      name: "qrTicket",
      note: "crédito por ticket + MP, sin cargo al fan",
      buyerPays: P,
      buyerExtra: 0,
      organizerNet: r2(P * (1 - mpCard) - 250),
      organizerCutPct: P ? r2(((P - (P * (1 - mpCard) - 250)) / P) * 100) : 0,
      payout: "al instante",
      assumption: "Público = flyer. MP ~8,5% + ~$250 crédito/entrada.",
    },
    {
      id: "mbticket",
      name: "MB Ticket",
      note: "~5% plataforma + MP",
      buyerPays: mbBuyer,
      buyerExtra: 0,
      organizerNet: r2(P * (1 - 0.05 - mpCard)),
      organizerCutPct: r2(13.5),
      payout: "al instante",
      assumption: "5% comisión + ~8,5% MP del lado organizador. Público = flyer.",
    },
  ];
}

export function winners(rows: CompetitorRow[]) {
  const instant = rows.filter((r) => r.payout === "al instante");
  const cheapestBuyer = [...rows].sort((a, b) => a.buyerPays - b.buyerPays || b.organizerNet - a.organizerNet)[0];
  const bestOrg = [...instant].sort((a, b) => b.organizerNet - a.organizerNet)[0];
  return { cheapestBuyer, bestOrg };
}
