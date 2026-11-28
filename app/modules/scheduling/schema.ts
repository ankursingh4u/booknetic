import { IANAZone } from "luxon";
import { z } from "zod";

const timeOfDay = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm, 24-hour");
const timezone = z.string().refine((value) => IANAZone.isValidZone(value), "Invalid IANA timezone");

export const scheduleRuleInputSchema = z.object({
  professionalId: z.string().min(1).nullable(),
  offeringId: z.string().min(1).nullable().optional(),
  weekday: z.coerce.number().int().min(0).max(6),
  startTime: timeOfDay,
  endTime: timeOfDay,
  timezone,
}).refine((rule) => rule.startTime !== rule.endTime, "Start and end time must differ");

export type ScheduleRuleInput = z.infer<typeof scheduleRuleInputSchema>;
