import { describe, expect, it } from "vitest";
import { buildBookingsCsv } from "./export.server";

describe("buildBookingsCsv", () => {
  it("writes a header row followed by one row per appointment", () => {
    const csv = buildBookingsCsv([
      {
        id: "a1", status: "CONFIRMED", startAt: new Date("2027-01-01T09:00:00.000Z"), endAt: new Date("2027-01-01T09:30:00.000Z"),
        customerName: "Alex", customerEmail: "alex@example.com", priceCents: 1000, offeringTitle: "Haircut",
      },
    ], "UTC");

    const lines = csv.trim().split("\n");
    expect(lines[0]).toBe("id,status,start_at,end_at,customer_name,customer_email,price,offering");
    expect(lines[1]).toContain("a1");
    expect(lines[1]).toContain("alex@example.com");
    expect(lines[1]).toContain("10.00");
  });

  it("quotes and escapes fields containing commas or quotes", () => {
    const csv = buildBookingsCsv([
      {
        id: "a1", status: "CONFIRMED", startAt: new Date("2027-01-01T09:00:00.000Z"), endAt: new Date("2027-01-01T09:30:00.000Z"),
        customerName: 'Jo "JJ" Smith, Jr.', customerEmail: "jo@example.com", priceCents: 0, offeringTitle: "Consult",
      },
    ], "UTC");

    expect(csv).toContain('"Jo ""JJ"" Smith, Jr."');
  });

  it("produces just the header row for an empty list", () => {
    const csv = buildBookingsCsv([], "UTC");
    expect(csv.trim().split("\n")).toHaveLength(1);
  });
});
