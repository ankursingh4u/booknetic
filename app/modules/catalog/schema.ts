import { z } from "zod";

export const offeringInputSchema = z.object({
  siteId: z.string().min(1),
  title: z.string().trim().min(1).max(140),
  slug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers, and hyphens only"),
  description: z.string().trim().max(2000).optional(),
  durationMin: z.coerce.number().int().min(1).max(1440),
  slotIntervalMin: z.coerce.number().int().min(1).max(1440).optional(),
  bufferBefore: z.coerce.number().int().min(0).max(1440).default(0),
  bufferAfter: z.coerce.number().int().min(0).max(1440).default(0),
  capacity: z.coerce.number().int().min(1).max(10000).default(1),
  priceCents: z.coerce.number().int().min(0).default(0),
  minNoticeHours: z.coerce.number().int().min(0).max(8760).default(1),
  maxAdvanceDays: z.coerce.number().int().min(1).max(365).default(60),
  professionalIds: z.array(z.string().min(1)).default([]),
  variantId: z.string().trim().min(1).max(200).nullable().default(null),
});

export type OfferingInput = z.input<typeof offeringInputSchema>;
