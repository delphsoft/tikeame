import { NextResponse } from "next/server";
import { quoteFees, type PaymentMethod } from "@/lib/pricing";
import { currentUser } from "@/lib/server/auth";
import { resolveCatalogEvent } from "@/lib/server/catalog";
import { demoPayAllowed, hosted, publicRequestOrigin, supabaseConfigured } from "@/lib/server/env";
import { fulfillOrder } from "@/lib/server/fulfill";
import { getProvider, listProviders } from "@/lib/server/payments";
import { allowCheckout, clientIp } from "@/lib/server/rate-limit";
import { expireStalePending, releaseOrder, RESERVATION_MINUTES } from "@/lib/server/settle";
import {
  getOrganizerProfile,
  newOrderId,
  newViewToken,
  organizerMonthlyGmv,
  organizerPaidTickets,
  putOrder,
  reserveTickets,
  type OrderItem,
  type OrderRow,
} from "@/lib/server/store";

export const maxDuration = 30;

function checkoutJson(
  body: unknown,
  init: { status?: number; t0: number; processorMs?: number; ipLimit?: number },
) {
  const processorMs = init.processorMs ?? 0;
  const appMs = Math.max(0, Date.now() - init.t0 - processorMs);
  const res = NextResponse.json(body, { status: init.status ?? 200 });
  const timing = [`app;dur=${appMs}`];
  if (init.processorMs != null) timing.push(`processor;dur=${processorMs}`);
  res.headers.set("Server-Timing", timing.join(", "));
  if (init.ipLimit) res.headers.set("X-RateLimit-Limit", String(init.ipLimit));
  return res;
}

export async function POST(req: Request) {
  const t0 = Date.now();
  const gate = allowCheckout(clientIp(req));
  if (!gate.ok) {
    return checkoutJson({ error: gate.error }, { status: gate.status, t0 });
  }

  const ipLimit = gate.ipLimit;

  if (hosted() && !listProviders().some((p) => p.serverEnabled)) {
    return checkoutJson(
      { error: "El cobro en producción requiere credenciales del procesador (MOBBEX_API_KEY / MOBBEX_ACCESS_TOKEN). El pago demo no corre en Vercel." },
      { status: 503, t0, ipLimit },
    );
  }
  if (hosted() && !supabaseConfigured()) {
    return checkoutJson(
      { error: "Falta SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY para persistir órdenes." },
      { status: 503, t0, ipLimit },
    );
  }

  const body = (await req.json()) as {
    eventSlug?: string;
    qty?: Record<string, number>;
    dni?: string;
    iva?: string;
    name?: string;
    email?: string;
    paymentMethod?: PaymentMethod;
  };

  const event = await resolveCatalogEvent(body.eventSlug || "neon");
  if (!event) return checkoutJson({ error: "Evento no encontrado" }, { status: 404, t0, ipLimit });
  const live = Boolean(event.organizerId);
  if (live && event.status !== "on_sale") {
    return checkoutJson(
      { error: event.status === "sold_out" ? "Entradas agotadas" : "El evento no está a la venta" },
      { status: 409, t0, ipLimit },
    );
  }

  const qty = body.qty ?? {};
  const items: OrderItem[] = event.tickets
    .map((t) => ({
      key: t.key,
      name: t.name,
      qty: Math.min(10, Math.max(0, Math.floor(Number(qty[t.key] ?? 0)))),
      unitPrice: t.price,
    }))
    .filter((i) => i.qty > 0);

  if (items.length === 0) {
    return checkoutJson({ error: "Elegí al menos una entrada" }, { status: 400, t0, ipLimit });
  }

  const subtotal = items.reduce((s, i) => s + i.qty * i.unitPrice, 0);
  const method: PaymentMethod = body.paymentMethod === "transfer" ? "transfer" : "card";
  const organizerId = event.organizerId;
  const profile = organizerId ? await getOrganizerProfile(organizerId) : null;
  const monthlyGmv = organizerId ? await organizerMonthlyGmv(organizerId) : 0;
  const ticketsSold = organizerId ? await organizerPaidTickets(organizerId) : 0;
  const provider = getProvider(event.paymentProvider);
  const quote = quoteFees(subtotal, {
    method,
    plan: profile?.feePlan ?? "percent",
    monthlyGmv,
    ticketsSold,
    feePayer: "organizer",
    transferDiscountPct: event.transferDiscountPct,
    provider: provider.id,
  });
  const fee = quote.fee;
  const total = quote.total;
  const user = await currentUser();
  const email = (body.email || user?.email || "").trim().toLowerCase();
  if (!email || !email.includes("@")) {
    return checkoutJson({ error: "Necesitamos un email válido" }, { status: 400, t0, ipLimit });
  }

  const order: OrderRow = {
    id: newOrderId(),
    eventSlug: event.slug,
    eventTitle: `${event.title} — ${event.subtitle}`,
    eventDate: event.dateLabel,
    venue: event.venue,
    email,
    buyerName: body.name?.trim() || user?.name || "Comprador",
    dni: (body.dni || "").trim().slice(0, 20),
    iva: body.iva || "Consumidor Final",
    items,
    // Lo que efectivamente se cobra por las entradas (después del descuento por transferencia).
    subtotal: quote.subtotal,
    fee,
    processorFee: quote.processorFee,
    platformFee: quote.platformFee,
    paymentMethod: method,
    feePayer: quote.feePayer,
    listSubtotal: quote.listPrice,
    discount: quote.discount,
    organizerId,
    total,
    status: "pending",
    mpPreferenceId: null,
    mpPaymentId: null,
    provider: provider.id,
    viewToken: newViewToken(),
    createdAt: new Date().toISOString(),
    reserved: false,
    expiresAt: new Date(Date.now() + RESERVATION_MINUTES * 60 * 1000).toISOString(),
  };

  if (provider.serverEnabled() && organizerId && !(await provider.organizerReady(organizerId))) {
    return checkoutJson(
      { error: `El organizador todavía no conectó ${provider.label}. No se puede cobrar el split.` },
      { status: 503, t0, ipLimit },
    );
  }

  // Cupo: primero liberamos reservas vencidas, después tomamos el cupo de esta orden.
  if (live) {
    await expireStalePending();
    const reserved = await reserveTickets(
      event.slug,
      items.map((i) => ({ key: i.key, qty: i.qty })),
      1,
    );
    if (!reserved.ok) {
      return checkoutJson({ error: reserved.error }, { status: 409, t0, ipLimit });
    }
    order.reserved = true;
  }

  try {
    await putOrder(order);
  } catch (err) {
    if (order.reserved) await releaseOrder(order, "mp_error").catch(() => null);
    const message = err instanceof Error ? err.message : "No se pudo guardar la orden";
    return checkoutJson({ error: message }, { status: 503, t0, ipLimit });
  }

  const origin = publicRequestOrigin(req);

  if (provider.serverEnabled()) {
    try {
      const pay0 = Date.now();
      const checkout = await provider.createCheckout(order, `${event.title} — entradas`, origin);
      const processorMs = Date.now() - pay0;
      if (checkout) {
        order.mpPreferenceId = checkout.id;
        await putOrder(order);
        return checkoutJson(
          {
            orderId: order.id,
            viewToken: order.viewToken,
            checkoutUrl: checkout.url,
            mode: provider.id,
          },
          { t0, processorMs, ipLimit },
        );
      }
    } catch (err) {
      await releaseOrder(order, "mp_error").catch(() => null);
      return checkoutJson(
        { error: err instanceof Error ? err.message : "No se pudo crear el pago" },
        { status: 502, t0, ipLimit },
      );
    }
  }

  if (!demoPayAllowed()) {
    await releaseOrder(order, "mp_error").catch(() => null);
    return checkoutJson({ error: "El procesador de pagos no está configurado." }, { status: 503, t0, ipLimit });
  }

  order.status = "paid";
  await putOrder(order);
  await fulfillOrder(order.id);
  return checkoutJson(
    {
      orderId: order.id,
      viewToken: order.viewToken,
      checkoutUrl: `/confirmacion?order=${encodeURIComponent(order.id)}&t=${encodeURIComponent(order.viewToken)}`,
      mode: "demo",
      quote,
    },
    { t0, ipLimit },
  );
}
