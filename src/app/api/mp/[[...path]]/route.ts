import { NextResponse } from "next/server";
import { currentUser } from "@/lib/server/auth";
import { fulfillOrder } from "@/lib/server/fulfill";
import {
  getPayment,
  mpOAuthAuthorizeUrl,
  mpOAuthConfigured,
  mpOAuthExchangeCode,
  mpPublicUrl,
  signOAuthState,
  verifyMpSignature,
  verifyOAuthState,
} from "@/lib/server/mp";
import { getOrder, getOrganizerProfile, organizerMonthlyGmv, putOrder, saveMpTokens } from "@/lib/server/store";
import { MONTHLY_PLAN_ARS, platformPctFor } from "@/lib/pricing";
import { site } from "@/lib/site";

async function handleOAuthStart() {
  const user = await currentUser();
  if (!user || (user.role !== "organizer" && user.role !== "admin")) {
    return NextResponse.redirect(`${mpPublicUrl()}/login?as=organizer&next=/organizador`);
  }
  if (!mpOAuthConfigured()) {
    return NextResponse.json(
      {
        error:
          "Falta MP_CLIENT_SECRET. En Mercado Pago → tu aplicación, copiá Client ID y Client Secret, y poné redirect https://tickeame.com.ar/api/mp/oauth/callback",
      },
      { status: 503 },
    );
  }
  const state = signOAuthState(user.id);
  const url = mpOAuthAuthorizeUrl(state);
  const res = NextResponse.redirect(url);
  res.cookies.set("mp_oauth_state", state, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.VERCEL === "1",
    maxAge: 15 * 60,
  });
  return res;
}

async function handleOAuthCallback(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const base = mpPublicUrl();
  const fail = (reason: string) => NextResponse.redirect(`${base}/organizador?mp=${encodeURIComponent(reason)}`);
  if (!code) return fail("missing_code");
  const userId = verifyOAuthState(state);
  if (!userId) return fail("invalid_state");
  const user = await currentUser();
  if (!user || user.id !== userId) return fail("session");
  try {
    const tokens = await mpOAuthExchangeCode(code);
    await saveMpTokens(user.id, tokens);
    return NextResponse.redirect(`${base}/organizador?mp=ok`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "oauth_error";
    return fail(msg.slice(0, 80));
  }
}

async function handleWebhook(req: Request) {
  const url = new URL(req.url);
  let type = url.searchParams.get("type") || url.searchParams.get("topic");
  let dataId = url.searchParams.get("data.id") || url.searchParams.get("id");
  try {
    const body = (await req.json()) as { type?: string; action?: string; data?: { id?: string } };
    type = type || body.type || body.action || null;
    dataId = dataId || body.data?.id || null;
  } catch {
    /* query-only notification */
  }
  if (!dataId || (type && !String(type).includes("payment"))) {
    return NextResponse.json({ ok: true });
  }
  if (!verifyMpSignature(req, String(dataId))) {
    return NextResponse.json({ error: "Firma inválida" }, { status: 401 });
  }
  const payment = await getPayment(String(dataId));
  if (!payment?.external_reference) return NextResponse.json({ ok: true });
  const order = await getOrder(payment.external_reference);
  if (!order) return NextResponse.json({ ok: true });
  order.mpPaymentId = String(payment.id);
  if (payment.status === "approved") {
    order.status = "paid";
    await putOrder(order);
    await fulfillOrder(order.id);
  } else if (payment.status === "rejected" || payment.status === "cancelled") {
    order.status = "failed";
    await putOrder(order);
  } else {
    await putOrder(order);
  }
  return NextResponse.json({ ok: true });
}

async function handleStatus() {
  const user = await currentUser();
  if (!user || (user.role !== "organizer" && user.role !== "admin")) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  const profile = await getOrganizerProfile(user.id);
  const monthlyGmv = await organizerMonthlyGmv(user.id);
  const plan = profile?.feePlan ?? "percent";
  const { pct, tierLabel } = platformPctFor(monthlyGmv, plan);
  return NextResponse.json({
    oauthConfigured: mpOAuthConfigured(),
    connected: Boolean(profile?.mpConnected),
    mpUserId: profile?.mpUserId ?? null,
    plan,
    monthlyGmv,
    platformPct: pct,
    tierLabel,
    monthlyPrice: MONTHLY_PLAN_ARS,
    cuit: profile?.cuit ?? null,
    razonSocial: profile?.razonSocial ?? null,
  });
}

async function handleReturn(req: Request) {
  const url = new URL(req.url);
  const status = url.searchParams.get("status") || url.searchParams.get("collection_status");
  const paymentId = url.searchParams.get("payment_id") || url.searchParams.get("collection_id");
  const ext = url.searchParams.get("external_reference");
  let orderId = ext;
  if (paymentId) {
    const payment = await getPayment(paymentId);
    if (payment?.external_reference) orderId = payment.external_reference;
    if (payment && orderId) {
      const order = await getOrder(orderId);
      if (order) {
        order.mpPaymentId = String(payment.id);
        if (payment.status === "approved") {
          order.status = "paid";
          await putOrder(order);
          await fulfillOrder(order.id);
        } else {
          await putOrder(order);
        }
      }
    }
  }
  if (status === "failure") {
    return NextResponse.redirect(new URL(`/checkout?error=pago`, site.url));
  }
  let token = "";
  if (orderId) {
    const order = await getOrder(orderId);
    token = order?.viewToken || "";
  }
  const dest = orderId
    ? `/confirmacion?order=${encodeURIComponent(orderId)}${token ? `&t=${encodeURIComponent(token)}` : ""}`
    : "/confirmacion";
  return NextResponse.redirect(new URL(dest, site.url));
}

export async function GET(
  req: Request,
  ctx: { params: Promise<{ path?: string[] }> },
) {
  const { path } = await ctx.params;
  const p = path || [];
  if (p[0] === "oauth" && p[1] === "start") return handleOAuthStart();
  if (p[0] === "oauth" && p[1] === "callback") return handleOAuthCallback(req);
  if (p[0] === "status") return handleStatus();
  if (p[0] === "return") return handleReturn(req);
  if (p[0] === "webhook") return NextResponse.json({ ok: true });
  return NextResponse.json({ error: "Not found" }, { status: 404 });
}

export async function POST(
  req: Request,
  ctx: { params: Promise<{ path?: string[] }> },
) {
  const { path } = await ctx.params;
  const p = path || [];
  if (p[0] === "webhook") return handleWebhook(req);
  return NextResponse.json({ error: "Not found" }, { status: 404 });
}
