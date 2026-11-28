import { z } from "zod";

export const directAppointmentInputSchema = z.object({
  offeringId: z.string().min(1),
  professionalId: z.string().min(1),
  siteId: z.string().min(1),
  startAt: z.date(),
  endAt: z.date(),
  quantity: z.coerce.number().int().min(1).default(1),
  customerEmail: z.string().trim().email(),
  customerName: z.string().trim().max(200).optional(),
  customerPhone: z.string().trim().max(50).optional(),
  notes: z.string().trim().max(2000).optional(),
}).refine((input) => input.endAt > input.startAt, "endAt must be after startAt");

export type DirectAppointmentInput = z.input<typeof directAppointmentInputSchema>;
