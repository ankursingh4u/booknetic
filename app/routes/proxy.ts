import { DateTime } from "luxon";
import { z } from "zod";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { authenticate } from "../core/auth/shopify.server";
import { findWorkspaceIdentity, getRawClient, getWorkspaceDatabase } from "../core/db/client.server";
import { previewAvailability } from "../modules/scheduling/availability.server";
import { createHold, ReservationError } from "../modules/reservations/holds.server";
import { HOLD_LINE_PROPERTY } from "../modules/hooks/orders.server";

const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { "Cache-Control": "no-store" } });

async function context(request: Request) {
  const auth = await authenticate.public.appProxy(request);
  if (!auth.session) throw new Response("Store is not connected.", { status: 404 });
  const workspace = await findWorkspaceIdentity(auth.session.shop);
  if (!workspace) throw new Response("Store is not connected.", { status: 404 });
  return { workspace, db: getWorkspaceDatabase(workspace.id) };
}

function failure(error: unknown) {
  if (error instanceof Response) throw error;
  if (error instanceof ReservationError) return json({ error: error.message }, 409);
  if (error instanceof z.ZodError) return json({ error: error.issues[0]?.message ?? "Invalid request." }, 400);
  console.error("Booknetic storefront request failed:", error);
  return json({ error: "Could not complete the request. Please try again." }, 500);
}

/** Matches offerings to a storefront product by variant so the booking block can auto-detect
 * which offering it's selling without the merchant typing an offering ID into block settings —
 * the same numeric-id comparison the widget itself uses, since Liquid only exposes bare numeric
 * variant ids while Offering.variantId is stored as a full Shopify GID. */
function variantSuffix(gid: string) {
  return gid.split("/").pop() ?? gid;
}

async function catalogForVariants(db: ReturnType<typeof getWorkspaceDatabase>, variantIds: string[]) {
  const offerings = await db.offering.findMany({
    where: { active: true },
    select: { id: true, title: true, durationMin: true, capacity: true, priceCents: true, variantId: true },
  });
  return variantIds.length
    ? offerings.filter((offering) => offering.variantId && variantIds.includes(variantSuffix(offering.variantId)))
    : offerings.filter((offering) => !offering.variantId);
}

export async function loader({ request, params }: LoaderFunctionArgs) {
  try {
    const { workspace, db } = await context(request);
    const url = new URL(request.url);

    if (params.endpoint === "catalog") {
      const variantIds = (url.searchParams.get("variantIds") ?? "").split(",").map((value) => value.trim()).filter(Boolean);
      const matching = await catalogForVariants(db, variantIds);
      return json({
        currency: workspace.currency,
        services: matching.map((offering) => ({
          id: offering.id, title: offering.title, durationMin: offering.durationMin,
          capacity: offering.capacity, priceCents: offering.priceCents, variantId: offering.variantId,
        })),
      });
    }

    if (params.endpoint !== "slots") return json({ error: "Not found." }, 404);
    const offeringId = z.string().min(1).max(100).parse(url.searchParams.get("offeringId"));
    const days = z.coerce.number().int().min(1).max(60).parse(url.searchParams.get("days") ?? 14);
    const offering = await db.offering.findFirst({ where: { id: offeringId }, select: { siteId: true, priceCents: true } });
    if (!offering) return json({ error: "Offering not found." }, 404);
    const now = DateTime.utc();
    const slots = await previewAvailability(db, offeringId, now, now.plus({ days }), now, workspace.timezone ?? "UTC");
    return json({
      timezone: workspace.timezone ?? "UTC", siteId: offering.siteId, priceCents: offering.priceCents,
      slots: slots.map((slot) => ({ startAt: slot.startAt.toISO(), endAt: slot.endAt.toISO(), professionalId: slot.professionalId ?? null, remaining: slot.remaining })),
    });
  } catch (error) { return failure(error); }
}

const holdRequestSchema = z.object({
  offeringId: z.string().min(1), professionalId: z.string().min(1), siteId: z.string().min(1),
  startAt: z.string().datetime(), endAt: z.string().datetime(), priceCents: z.coerce.number().int().min(0),
  idempotencyKey: z.string().min(1).max(200),
});

export async function action({ request, params }: ActionFunctionArgs) {
  try {
    const { workspace } = await context(request);
    if (params.endpoint !== "holds") return json({ error: "Not found." }, 404);
    const values = holdRequestSchema.parse(await request.json());

    const hold = await createHold(getRawClient(), workspace.id, {
      offeringId: values.offeringId, professionalId: values.professionalId, siteId: values.siteId,
      startAt: new Date(values.startAt), endAt: new Date(values.endAt),
      priceCents: values.priceCents, idempotencyKey: values.idempotencyKey,
    });

    return json({
      holdId: hold.id, expiresAt: hold.expiresAt,
      lineItemProperty: { name: HOLD_LINE_PROPERTY, value: hold.id },
    });
  } catch (error) { return failure(error); }
}
