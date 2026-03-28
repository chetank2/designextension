import { describe, it, expect } from "vitest";
import {
  FALLBACK_ID,
  FALLBACK_DATE,
  FALLBACK_TIME,
  FALLBACK_LOCATION,
  FALLBACK_COMPANY_A,
  FALLBACK_COMPANY_B,
  FALLBACK_CONTACT,
  FALLBACK_VEHICLE,
  FALLBACK_NAME,
  FALLBACK_ITEM_DESCRIPTION,
  fallbackIdForKey,
  fallbackNameForKey,
  makeGenericDateRange,
  makeGenericFilters,
  makeGenericDistributionRows,
  makeGenericJourneyItem,
  makeGenericIndexedBreakdown,
  makeFallbackLineItem,
} from "../fallback-data.js";

/* ── fallbackIdForKey ── */

describe("fallbackIdForKey", () => {
  it("returns loc-001 for location keys", () => {
    expect(fallbackIdForKey("locationId")).toBe("loc-001");
  });

  it("returns journey-001 for journey keys", () => {
    expect(fallbackIdForKey("journeyId")).toBe("journey-001");
  });

  it("returns transporter-001 for transporter keys", () => {
    expect(fallbackIdForKey("transporterId")).toBe("transporter-001");
  });

  it("returns a generic id for unknown keys", () => {
    expect(fallbackIdForKey("userId")).toBe("userid-001");
  });
});

/* ── fallbackNameForKey ── */

describe("fallbackNameForKey", () => {
  it("returns location fallback for location keys", () => {
    expect(fallbackNameForKey("locationName")).toBe(FALLBACK_LOCATION);
  });

  it("returns generic name for other keys", () => {
    expect(fallbackNameForKey("userName")).toBe(FALLBACK_NAME);
  });
});

/* ── makeGenericDateRange ── */

describe("makeGenericDateRange", () => {
  it("returns start and end as Date objects", () => {
    const range = makeGenericDateRange();
    expect(range.start).toBeInstanceOf(Date);
    expect(range.end).toBeInstanceOf(Date);
  });

  it("end is after start", () => {
    const range = makeGenericDateRange();
    expect(range.end.getTime()).toBeGreaterThan(range.start.getTime());
  });
});

/* ── makeGenericFilters ── */

describe("makeGenericFilters", () => {
  it("returns expected keys", () => {
    const filters = makeGenericFilters();
    expect(filters).toHaveProperty("locationId");
    expect(filters).toHaveProperty("transporterId");
    expect(filters).toHaveProperty("entityType");
    expect(filters).toHaveProperty("priority");
    expect(filters).toHaveProperty("dateRange");
  });
});

/* ── makeGenericDistributionRows ── */

describe("makeGenericDistributionRows", () => {
  it("returns a non-empty array", () => {
    const rows = makeGenericDistributionRows();
    expect(rows.length).toBeGreaterThan(0);
  });

  it("each row has alert, label, count", () => {
    for (const row of makeGenericDistributionRows()) {
      expect(row).toHaveProperty("alert");
      expect(row).toHaveProperty("label");
      expect(row).toHaveProperty("count");
    }
  });
});

/* ── makeGenericJourneyItem ── */

describe("makeGenericJourneyItem", () => {
  it("returns a non-empty array", () => {
    expect(makeGenericJourneyItem().length).toBeGreaterThan(0);
  });

  it("item has expected keys", () => {
    const item = makeGenericJourneyItem()[0];
    expect(item).toHaveProperty("journeyId");
    expect(item).toHaveProperty("vehicleNumber");
    expect(item).toHaveProperty("transporter");
  });
});

/* ── makeGenericIndexedBreakdown ── */

describe("makeGenericIndexedBreakdown", () => {
  it("returns an object with transporter array", () => {
    const breakdown = makeGenericIndexedBreakdown();
    expect(Array.isArray(breakdown.transporter)).toBe(true);
  });
});

/* ── makeFallbackLineItem ── */

describe("makeFallbackLineItem", () => {
  it("generates index-based id", () => {
    expect(makeFallbackLineItem(0).id).toBe("line-1");
    expect(makeFallbackLineItem(2).id).toBe("line-3");
  });

  it("has expected structure", () => {
    const item = makeFallbackLineItem(0);
    expect(item).toHaveProperty("description");
    expect(item).toHaveProperty("sentQty");
    expect(item).toHaveProperty("receivedQty");
  });
});

/* ── No domain-specific values ── */

const BANNED_STRINGS = [
  "Mumbai",
  "Acme",
  "Northwind",
  "Rex Sales",
  "Pune",
  "JRNY",
  "MH-12-AB",
  "Sample Name",
  "Sample item",
];

describe("no domain-specific values in any helper output", () => {
  const allOutputs = JSON.stringify([
    FALLBACK_ID,
    FALLBACK_DATE,
    FALLBACK_TIME,
    FALLBACK_LOCATION,
    FALLBACK_COMPANY_A,
    FALLBACK_COMPANY_B,
    FALLBACK_CONTACT,
    FALLBACK_VEHICLE,
    FALLBACK_NAME,
    FALLBACK_ITEM_DESCRIPTION,
    fallbackIdForKey("locationId"),
    fallbackIdForKey("journeyId"),
    fallbackIdForKey("transporterId"),
    fallbackNameForKey("locationName"),
    fallbackNameForKey("userName"),
    makeGenericDateRange(),
    makeGenericFilters(),
    makeGenericDistributionRows(),
    makeGenericJourneyItem(),
    makeGenericIndexedBreakdown(),
    makeFallbackLineItem(0),
  ]);

  for (const banned of BANNED_STRINGS) {
    it(`does not contain "${banned}"`, () => {
      expect(allOutputs).not.toContain(banned);
    });
  }
});
