#!/usr/bin/env node
/**
 * Prune non-CL600 rows & storage objects from the Motiv Supabase project (`hmqfljclkrzlasdnudth`)
 * so the database + storage footprint drops well under Supabase's 1 GB free limit.
 *
 * Safe DRY RUN by default. Pass `--apply` to actually delete rows & storage objects.
 *
 * Usage:
 *   SUPABASE_URL="https://hmqfljclkrzlasdnudth.supabase.co" \
 *   SUPABASE_SERVICE_ROLE_KEY="..." \
 *   node scripts/prune-motiv-supabase.mjs           # dry run audit
 *
 *   SUPABASE_URL="https://hmqfljclkrzlasdnudth.supabase.co" \
 *   SUPABASE_SERVICE_ROLE_KEY="..." \
 *   node scripts/prune-motiv-supabase.mjs --apply   # execute deletions
 */

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "")
  .trim()
  .replace(/\/+$/, "");
const SERVICE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
const APPLY = process.argv.includes("--apply");

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error(
    "Missing SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY environment variables."
  );
  process.exit(1);
}

const HEADERS = {
  apikey: SERVICE_KEY,
  Authorization: `Bearer ${SERVICE_KEY}`,
  "Content-Type": "application/json",
};

function isCl600Key(str) {
  const s = String(str || "").toLowerCase();
  return /cl\s*600|c215|w215|m275/.test(s);
}

async function listLibraryKeys() {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/list_car_library_keys`, {
    method: "POST",
    headers: HEADERS,
    body: "{}",
  });
  if (!res.ok) {
    throw new Error(`list_car_library_keys failed (HTTP ${res.status}): ${await res.text()}`);
  }
  const rows = await res.json();
  return rows.map((r) => r.library_key).filter(Boolean);
}

async function countChunksForKey(key) {
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/car_library_chunks?select=id&library_key=eq.${encodeURIComponent(key)}`,
    {
      method: "HEAD",
      headers: { ...HEADERS, Prefer: "count=exact" },
    }
  );
  const range = res.headers.get("content-range") || "";
  const m = range.match(/\/(\d+)$/);
  return m ? Number.parseInt(m[1], 10) : null;
}

async function deleteLibraryKeyBatched(key) {
  let deleted = 0;
  for (;;) {
    const selRes = await fetch(
      `${SUPABASE_URL}/rest/v1/car_library_chunks?select=id&library_key=eq.${encodeURIComponent(key)}&limit=300`,
      { headers: HEADERS }
    );
    if (!selRes.ok) {
      throw new Error(`Select batch failed for "${key}": HTTP ${selRes.status}`);
    }
    const rows = await selRes.json();
    if (!Array.isArray(rows) || rows.length === 0) break;

    const ids = rows.map((r) => r.id).join(",");
    const delRes = await fetch(
      `${SUPABASE_URL}/rest/v1/car_library_chunks?id=in.(${ids})`,
      { method: "DELETE", headers: HEADERS }
    );
    if (!delRes.ok) {
      throw new Error(`Delete batch failed for "${key}": HTTP ${delRes.status} ${await delRes.text()}`);
    }
    deleted += rows.length;
    if (deleted % 1500 === 0 || rows.length < 300) {
      console.log(`  Deleted ${deleted} chunks for "${key}"...`);
    }
  }
  return deleted;
}

async function auditStorageBuckets() {
  const bucketsRes = await fetch(`${SUPABASE_URL}/storage/v1/bucket`, {
    headers: HEADERS,
  });
  if (!bucketsRes.ok) {
    console.warn(`Could not list storage buckets (HTTP ${bucketsRes.status})`);
    return;
  }
  const buckets = await bucketsRes.json();
  console.log(`\nStorage buckets found (${buckets.length}):`);
  for (const b of buckets) {
    console.log(`- Bucket: ${b.id}`);
    const listRes = await fetch(`${SUPABASE_URL}/storage/v1/object/list/${encodeURIComponent(b.id)}`, {
      method: "POST",
      headers: HEADERS,
      body: JSON.stringify({ prefix: "", limit: 200 }),
    });
    if (!listRes.ok) continue;
    const entries = await listRes.json();
    for (const ent of entries) {
      console.log(`    ${ent.name}${ent.metadata?.size ? ` (${Math.round(ent.metadata.size / 1024)} KB)` : ""}`);
    }
  }
}

async function main() {
  console.log(APPLY ? "=== APPLY MODE (WILL DELETE NON-CL600 CHUNKS) ===" : "=== DRY RUN AUDIT ===");
  const keys = await listLibraryKeys();
  console.log(`\nFound ${keys.length} library_key(s) in car_library_chunks:`);

  const keep = [];
  const prune = [];
  for (const k of keys) {
    const count = await countChunksForKey(k);
    const decision = isCl600Key(k) ? "KEEP" : "PRUNE";
    console.log(`  [${decision}] "${k}" (${count ?? "?"} chunks)`);
    if (decision === "KEEP") keep.push(k);
    else prune.push(k);
  }

  await auditStorageBuckets();

  if (prune.length === 0) {
    console.log("\nNothing to prune in car_library_chunks.");
    return;
  }

  if (!APPLY) {
    console.log(`\nDry run complete. Re-run with --apply to delete ${prune.length} non-CL600 library key(s).`);
    return;
  }

  let totalDeleted = 0;
  for (const k of prune) {
    console.log(`\nPruning "${k}"...`);
    totalDeleted += await deleteLibraryKeyBatched(k);
  }

  console.log(`\nDone! Deleted ${totalDeleted} non-CL600 chunks.`);
  console.log("IMPORTANT: Run the following SQL once in Supabase SQL Editor to reclaim disk space immediately:");
  console.log("  VACUUM FULL public.car_library_chunks;");
  console.log("  REINDEX TABLE public.car_library_chunks;");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
