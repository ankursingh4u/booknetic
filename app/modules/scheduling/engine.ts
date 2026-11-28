import { DateTime, IANAZone } from "luxon";
import type { AvailableSlot, ComputeAvailabilityInput, ScheduleRuleSpec } from "./types";

function minuteOfDay(value: string): number {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new Error("Invalid schedule time");
  const [hour, minute] = value.split(":").map(Number);
  return hour! * 60 + minute!;
}

const overlaps = (aStart: number, aEnd: number, bStart: number, bEnd: number) => aStart < bEnd && bStart < aEnd;

function validate(input: ComputeAvailabilityInput): void {
  const { offering: o, rangeStart, rangeEnd, now } = input;
  if (![rangeStart, rangeEnd, now].every((d) => d.isValid) || rangeEnd <= rangeStart || rangeEnd.diff(rangeStart, "days").days > 93) {
    throw new Error("Invalid or excessive date range");
  }
  if (!IANAZone.isValidZone(input.timezone)) throw new Error("Invalid timezone");
  if (![o.durationMin, o.capacity].every((n) => Number.isInteger(n) && n > 0) || o.durationMin > 1440 || o.capacity > 10000
    || ![o.bufferBeforeMin, o.bufferAfterMin, o.minNoticeHours, o.maxAdvanceDays].every((n) => Number.isFinite(n) && n >= 0)
    || o.bufferBeforeMin > 1440 || o.bufferAfterMin > 1440) {
    throw new Error("Invalid offering schedule");
  }
  if (o.slotIntervalMin != null && (!Number.isInteger(o.slotIntervalMin) || o.slotIntervalMin < 1 || o.slotIntervalMin > 1440)) {
    throw new Error("Invalid slot interval");
  }
  if (!Number.isInteger(input.quantity ?? 1) || (input.quantity ?? 1) < 1) throw new Error("Invalid party size");
  const ruleCount = input.scheduleRules.length + (input.offeringRules?.length ?? 0) + (input.extraHours?.length ?? 0);
  if (ruleCount > 1000) throw new Error("Too many schedule rules");
  for (const rule of [...input.scheduleRules, ...(input.offeringRules ?? [])]) {
    if (!Number.isInteger(rule.weekday) || rule.weekday < 0 || rule.weekday > 6
      || !IANAZone.isValidZone(rule.timezone) || minuteOfDay(rule.startTime) === minuteOfDay(rule.endTime)) {
      throw new Error("Invalid schedule rule");
    }
  }
  for (const extra of input.extraHours ?? []) {
    if (!extra.startAt.isValid || !extra.endAt.isValid || extra.endAt <= extra.startAt
      || extra.endAt.diff(extra.startAt, "hours").hours > 26 || !IANAZone.isValidZone(extra.timezone)) {
      throw new Error("Invalid extra opening hours");
    }
  }
  for (const span of [...input.closures, ...input.occupied]) {
    if (!span.startAt.isValid || !span.endAt.isValid || span.endAt <= span.startAt) throw new Error("Invalid occupied interval");
  }
}

/** Build a wall-clock DateTime from a calendar day + minute-of-day, without pre-resolving DST. */
function wallTime(day: DateTime, minute: number): DateTime {
  const date = day.plus({ days: Math.floor(minute / 1440) });
  const clock = ((minute % 1440) + 1440) % 1440;
  return DateTime.fromObject(
    { year: date.year, month: date.month, day: date.day, hour: Math.floor(clock / 60), minute: clock % 60 },
    { zone: day.zoneName! },
  );
}

interface OpeningWindow { day: DateTime; startMinute: number; endMinute: number; start: number; end: number }

function ruleWindows(rule: ScheduleRuleSpec, rangeStart: DateTime, rangeEnd: DateTime): OpeningWindow[] {
  const windows: OpeningWindow[] = [];
  let day = rangeStart.setZone(rule.timezone).startOf("day").minus({ days: 1 });
  const lastDay = rangeEnd.setZone(rule.timezone).startOf("day");
  const startMinute = minuteOfDay(rule.startTime);
  let endMinute = minuteOfDay(rule.endTime);
  if (endMinute < startMinute) endMinute += 1440; // crosses midnight
  for (; day <= lastDay; day = day.plus({ days: 1 })) {
    if (day.weekday % 7 !== rule.weekday) continue;
    const starts = wallTime(day, startMinute).getPossibleOffsets().map((d) => d.toMillis());
    const ends = wallTime(day, endMinute).getPossibleOffsets().map((d) => d.toMillis());
    windows.push({ day, startMinute, endMinute, start: Math.min(...starts), end: Math.max(...ends) });
  }
  return windows;
}

function mergeWindows(windows: { start: number; end: number }[]): { start: number; end: number }[] {
  const merged: { start: number; end: number }[] = [];
  for (const window of [...windows].sort((a, b) => a.start - b.start || a.end - b.end)) {
    const previous = merged.at(-1);
    if (previous && window.start <= previous.end) previous.end = Math.max(previous.end, window.end);
    else merged.push({ start: window.start, end: window.end });
  }
  return merged;
}

/** Expand recurring and one-off wall-clock opening hours into UTC candidate slots, per professional. */
function expandCandidates(input: ComputeAvailabilityInput): AvailableSlot[] {
  const { offering: o } = input;
  const byProfessional = new Map<string | undefined, OpeningWindow[]>();
  const append = (professionalId: string | undefined, window: OpeningWindow) => {
    if (professionalId && input.professionalIds && !input.professionalIds.includes(professionalId)) return;
    const list = byProfessional.get(professionalId) ?? [];
    list.push(window);
    byProfessional.set(professionalId, list);
  };

  for (const rule of input.scheduleRules) {
    const targets = rule.professionalId ? [rule.professionalId] : input.professionalIds ?? [undefined];
    for (const professionalId of targets) {
      for (const window of ruleWindows(rule, input.rangeStart, input.rangeEnd)) append(professionalId, window);
    }
  }
  for (const extra of input.extraHours ?? []) {
    const start = extra.startAt.setZone(extra.timezone);
    const end = extra.endAt.setZone(extra.timezone);
    const day = start.startOf("day");
    const window: OpeningWindow = {
      day, startMinute: start.hour * 60 + start.minute,
      endMinute: end.startOf("day").diff(day, "days").days * 1440 + end.hour * 60 + end.minute,
      start: extra.startAt.toMillis(), end: extra.endAt.toMillis(),
    };
    const targets = extra.professionalId ? [extra.professionalId] : input.professionalIds ?? [undefined];
    for (const professionalId of targets) append(professionalId, window);
  }

  const slots = new Map<string, AvailableSlot>();
  for (const [professionalId, windows] of byProfessional) {
    const combined = mergeWindows(windows);
    for (const window of windows) {
      const interval = o.slotIntervalMin ?? o.durationMin;
      for (let minute = window.startMinute; minute < window.endMinute; minute += interval) {
        const wall = wallTime(window.day, minute);
        // A nonexistent wall-clock time (spring-forward gap) gets silently normalized forward by
        // DateTime.fromObject; comparing against the intended minute-of-day catches and drops it.
        if (wall.hour * 60 + wall.minute !== ((minute % 1440) + 1440) % 1440) continue;
        for (const localStart of wall.getPossibleOffsets()) {
          const startAt = localStart.toUTC();
          const endAt = startAt.plus({ minutes: o.durationMin });
          const occupiedStart = startAt.minus({ minutes: o.bufferBeforeMin }).toMillis();
          const occupiedEnd = endAt.plus({ minutes: o.bufferAfterMin }).toMillis();
          if (startAt < input.rangeStart || startAt >= input.rangeEnd
            || startAt.toMillis() < window.start || startAt.toMillis() >= window.end
            || !combined.some((opening) => occupiedStart >= opening.start && occupiedEnd <= opening.end)) continue;
          const key = (professionalId ?? "") + ":" + startAt.toMillis();
          slots.set(key, { startAt, endAt, professionalId, remaining: o.capacity });
        }
      }
    }
  }
  return [...slots.values()].sort((a, b) => a.startAt.toMillis() - b.startAt.toMillis() || (a.professionalId ?? "").localeCompare(b.professionalId ?? ""));
}

/** Pure availability computation: an injected clock, no persistence, no network calls. */
export function computeAvailability(input: ComputeAvailabilityInput): AvailableSlot[] {
  validate(input);
  const { offering: o } = input;
  const candidates = expandCandidates(input);
  const earliest = input.now.toUTC().plus({ hours: o.minNoticeHours });
  const latest = input.now.setZone(input.timezone).plus({ days: o.maxAdvanceDays }).endOf("day");
  const offeringWindows = input.offeringRules?.flatMap((rule) => ruleWindows(rule, input.rangeStart, input.rangeEnd));

  return candidates.filter((slot) => {
    if (slot.startAt < earliest || slot.startAt > latest) return false;

    const start = slot.startAt.minus({ minutes: o.bufferBeforeMin }).toMillis();
    const end = slot.endAt.plus({ minutes: o.bufferAfterMin }).toMillis();

    if (offeringWindows && input.offeringRules?.length) {
      if (offeringWindows.length === 0) return false;
      if (!offeringWindows.some((window) => start >= window.start && end <= window.end)) return false;
    }

    if (input.closures.some((closure) => (!closure.professionalId || closure.professionalId === slot.professionalId)
      && overlaps(start, end, closure.startAt.toMillis(), closure.endAt.toMillis()))) return false;

    let occupiedQuantity = 0;
    for (const span of input.occupied) {
      if (span.professionalId && span.professionalId !== slot.professionalId) continue;
      if (span.status === "PENDING" && span.holdExpiresAt && span.holdExpiresAt <= input.now) continue;
      const otherStart = span.startAt.minus({ minutes: span.bufferBeforeMin ?? o.bufferBeforeMin }).toMillis();
      const otherEnd = span.endAt.plus({ minutes: span.bufferAfterMin ?? o.bufferAfterMin }).toMillis();
      if (!overlaps(start, end, otherStart, otherEnd)) continue;

      const sameOffering = span.offeringId === o.id
        && span.startAt.toMillis() === slot.startAt.toMillis() && span.endAt.toMillis() === slot.endAt.toMillis();
      if (!sameOffering) return false;
      occupiedQuantity += span.quantity ?? 1;
    }

    slot.remaining = o.capacity - occupiedQuantity;
    return slot.remaining >= (input.quantity ?? 1);
  });
}
