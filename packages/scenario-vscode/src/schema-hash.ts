import { createHash } from "node:crypto";
import type { PropSchema } from "scenario-core";

/**
 * Compute a deterministic hash of a PropSchema.
 * Used to detect when a sidecar's schema reference is stale
 * relative to the canonical registry-owned schema.
 */
export function computeSchemaHash(schema: PropSchema): string {
  // Sort keys for deterministic serialization
  const sorted = Object.keys(schema)
    .sort()
    .reduce<Record<string, unknown>>((acc, key) => {
      const field = schema[key];
      // Sort field properties too
      const sortedField: Record<string, unknown> = {};
      for (const fk of Object.keys(field).sort()) {
        sortedField[fk] = (field as unknown as Record<string, unknown>)[fk];
      }
      acc[key] = sortedField;
      return acc;
    }, {});

  return createHash("sha256")
    .update(JSON.stringify(sorted))
    .digest("hex")
    .slice(0, 16);
}

/**
 * Check if a PropSchema has drifted from its recorded hash.
 * Returns true if the schema is stale (hash mismatch or missing).
 */
export function isSchemaStale(
  currentSchema: PropSchema,
  recordedHash: string | undefined,
): boolean {
  if (!recordedHash) return true;
  return computeSchemaHash(currentSchema) !== recordedHash;
}
