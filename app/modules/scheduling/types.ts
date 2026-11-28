import type { DateTime } from "luxon";

export interface AvailableSlot {
  startAt: DateTime;
  endAt: DateTime;
  professionalId?: string;
  remaining: number;
}

export interface OfferingSpec {
  id?: string;
  slotIntervalMin?: number | null;
  durationMin: number;
  bufferBeforeMin: number;
  bufferAfterMin: number;
  capacity: number;
  minNoticeHours: number;
  maxAdvanceDays: number;
}

/** A recurring weekly opening window, in the window's own wall-clock timezone. */
export interface ScheduleRuleSpec {
  weekday: number; // Sunday = 0
  startTime: string; // "HH:mm"
  endTime: string; // "HH:mm"; may be <= startTime to mean "crosses midnight"
  timezone: string;
  professionalId?: string;
}

export interface TimeSpan {
  startAt: DateTime;
  endAt: DateTime;
  professionalId?: string;
}

export interface ExtraHoursSpec extends TimeSpan {
  timezone: string;
}

export interface OccupiedSpan extends TimeSpan {
  status: "PENDING" | "CONFIRMED";
  offeringId?: string;
  quantity?: number;
  holdExpiresAt?: DateTime;
  bufferBeforeMin?: number;
  bufferAfterMin?: number;
}

export interface ComputeAvailabilityInput {
  offering: OfferingSpec;
  /** Home timezone used only to interpret maxAdvanceDays as calendar days, not wall-clock hours. */
  timezone: string;
  rangeStart: DateTime;
  rangeEnd: DateTime;
  scheduleRules: ScheduleRuleSpec[];
  offeringRules?: ScheduleRuleSpec[];
  extraHours?: ExtraHoursSpec[];
  closures: TimeSpan[];
  occupied: OccupiedSpan[];
  now: DateTime;
  professionalIds?: string[];
  quantity?: number;
}
