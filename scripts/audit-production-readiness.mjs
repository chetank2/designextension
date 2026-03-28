#!/usr/bin/env node

/**
 * Production-readiness audit script.
 *
 * Scans all .ts/.tsx files under packages/ (excluding test/example/dist dirs)
 * and flags domain-specific strings or hardcoded localhost defaults that should
 * have been replaced by centralized fallback-data or resolve-url helpers.
 *
 * Exit code 0 = clean, 1 = violations found.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/* ── Allowlisted paths (relative to repo root) ── */

const ALLOWED_PATHS = [
  // These modules intentionally define the canonical fallback values
  "packages/scenario-vscode/src/fallback-data.ts",
  "packages/scenario-vscode/src/preview/resolve-url.ts",
  // capture-bridge detects stub values by name — it must reference them
  "packages/scenario-vscode/src/capture-bridge.ts",
];

/* ── Excluded directory segments ── */

const EXCLUDED_DIRS = ["node_modules", "__tests__", "examples", "dist"];

/* ── Domain-specific string patterns ── */

const DOMAIN_STRINGS = [
  { pattern: /Mumbai/g, label: "Mumbai" },
  { pattern: /Acme/g, label: "Acme" },
  { pattern: /Northwind/g, label: "Northwind" },
  { pattern: /Rex Sales/g, label: "Rex Sales" },
  { pattern: /\bPune\b/g, label: "Pune" },
  { pattern: /JRNY-1024/g, label: "JRNY-1024" },
  { pattern: /MH-12-AB-1024/g, label: "MH-12-AB-1024" },
  { pattern: /\b4927574\b/g, label: "4927574" },
  { pattern: /Sample Name/g, label: "Sample Name" },
  { pattern: /Sample item/g, label: "Sample item" },
];

/**
 * Hardcoded localhost used as a runtime default (assignment or return).
 * We only flag lines that look like they silently fall back to localhost,
 * not comments, placeholder strings, or the centralised resolve-url module.
 */
const LOCALHOST_DEFAULT = /(?:=\s*["'`]|return\s+[`"']|\|\|\s*["'`])http:\/\/localhost/;

/* ── Helpers ── */

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

function isExcluded(filePath) {
  const rel = path.relative(repoRoot, filePath);
  const segments = rel.split(path.sep);
  return segments.some((s) => EXCLUDED_DIRS.includes(s));
}

function isAllowed(filePath) {
  const rel = path.relative(repoRoot, filePath).replaceAll(path.sep, "/");
  return ALLOWED_PATHS.some((a) => rel === a || rel.endsWith("/" + a));
}

function collectFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!EXCLUDED_DIRS.includes(entry.name)) {
        results.push(...collectFiles(full));
      }
    } else if (/\.tsx?$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

function isCommentLine(line) {
  const trimmed = line.trim();
  return trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*");
}

/* ── Main ── */

const packagesDir = path.join(repoRoot, "packages");

if (!fs.existsSync(packagesDir)) {
  console.error("Error: packages/ directory not found at", packagesDir);
  process.exit(2);
}

const files = collectFiles(packagesDir).filter(
  (f) => !isExcluded(f) && !isAllowed(f),
);

let violationCount = 0;

for (const filePath of files) {
  const content = fs.readFileSync(filePath, "utf-8");
  const lines = content.split("\n");

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNum = i + 1;

    // Domain-specific strings (flag everywhere, including comments — they
    // indicate leftover copy-paste even if commented out).
    for (const { pattern, label } of DOMAIN_STRINGS) {
      pattern.lastIndex = 0; // reset global regex
      if (pattern.test(line)) {
        violationCount++;
        const rel = path.relative(repoRoot, filePath);
        console.log(`[DOMAIN] ${rel}:${lineNum}  pattern="${label}"  →  ${line.trimStart()}`);
      }
    }

    // Hardcoded localhost defaults — skip comments
    if (!isCommentLine(line) && LOCALHOST_DEFAULT.test(line)) {
      violationCount++;
      const rel = path.relative(repoRoot, filePath);
      console.log(`[LOCALHOST] ${rel}:${lineNum}  →  ${line.trimStart()}`);
    }
  }
}

if (violationCount > 0) {
  console.log(`\n✗ ${violationCount} violation(s) found.`);
  process.exit(1);
} else {
  console.log("✓ No production-readiness violations found.");
  process.exit(0);
}
