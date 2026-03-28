/**
 * Centralized, domain-agnostic fallback data for preview and mock inference.
 *
 * All placeholder values used in runtime code should come from this module
 * so they remain neutral, consistent, and easy to audit.
 */

/* ── Scalar constants ── */

export const FALLBACK_ID = "id-001";
export const FALLBACK_DATE = "2026-01-01";
export const FALLBACK_TIME = "09:00";
export const FALLBACK_LOCATION = "Location A";
export const FALLBACK_COMPANY_A = "Company A";
export const FALLBACK_COMPANY_B = "Company B";
export const FALLBACK_CONTACT = "Contact A";
export const FALLBACK_VEHICLE = "VEHICLE-001";
export const FALLBACK_NAME = "Item 1";
export const FALLBACK_ITEM_DESCRIPTION = "Line item";

/* ── Scalar-by-key helper ── */

const ID_DEFAULTS: Record<string, string> = {
  location: "loc-001",
  journey: "journey-001",
  transporter: "transporter-001",
};

export function fallbackIdForKey(key: string): string {
  const lower = key.toLowerCase();
  for (const [fragment, id] of Object.entries(ID_DEFAULTS)) {
    if (lower.includes(fragment)) return id;
  }
  return `${lower}-001`;
}

export function fallbackNameForKey(key: string): string {
  const lower = key.toLowerCase();
  if (lower.includes("location")) return FALLBACK_LOCATION;
  return FALLBACK_NAME;
}

/* ── Object template helpers ── */

export function makeGenericDateRange(): { start: Date; end: Date } {
  return {
    start: new Date("2026-01-01T00:00:00.000Z"),
    end: new Date("2026-01-07T00:00:00.000Z"),
  };
}

export function makeGenericFilters(): Record<string, unknown> {
  const range = makeGenericDateRange();
  return {
    locationId: "all-locations",
    locationName: "All Locations",
    transporterId: "all-transporters",
    transporterName: "All Transporters",
    entityType: "all",
    priority: [],
    dateRange: range,
  };
}

export function makeGenericDistributionRows(): Record<string, unknown>[] {
  return [
    { alert: "category_a", label: "Category A", count: 42 },
    { alert: "category_b", label: "Category B", count: 18 },
  ];
}

export function makeGenericJourneyItem(): Record<string, unknown>[] {
  return [
    {
      journeyId: "journey-001",
      vehicleNumber: FALLBACK_VEHICLE,
      alerts: ["category_a"],
      transporter: FALLBACK_COMPANY_A,
      delayMinutes: 180,
    },
  ];
}

export function makeGenericIndexedBreakdown(): Record<string, unknown> {
  return {
    transporter: [
      {
        key: "company-a",
        label: FALLBACK_COMPANY_A,
        counts: {
          category_a: 22,
          category_b: 12,
          category_c: 6,
          category_d: 3,
          category_e: 1,
        },
        total: 44,
      },
    ],
    route: [],
    branch: [],
    consignee: [],
  };
}

export function makeFallbackLineItem(index: number): Record<string, unknown> {
  return {
    id: `line-${index + 1}`,
    sku: null,
    description: FALLBACK_ITEM_DESCRIPTION,
    sentQty: 6,
    receivedQty: 6,
    damagedQty: 0,
    difference: 0,
    reconStatus: "pending",
    reviewAction: "none",
    note: null,
  };
}
