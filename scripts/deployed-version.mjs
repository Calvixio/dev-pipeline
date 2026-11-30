// Reads the output of `wrangler deployments status --json` and says which
// Worker version is live. Used by deploy-cloudflare.yml to record the
// rollback target, read the newly deployed version, and verify a rollback.
//
// Usage:
//   node deployed-version.mjs <status.json>
//     Prints the version ID serving the largest share of traffic.
//     Exit 1 if the file has no versions.
//   node deployed-version.mjs <status.json> --expect <version-id>
//     Exit 0 only if <version-id> serves 100% of traffic. Otherwise
//     prints what is live to stderr and exits 1.
//
// Kept as one script so the "which version is live" rule is the same
// everywhere it is used: record, read, and verify.

import { readFileSync } from "node:fs";

function liveVersions(file) {
  const data = JSON.parse(readFileSync(file, "utf8"));
  const versions = Array.isArray(data?.versions) ? data.versions : [];
  return versions
    .filter((v) => typeof v?.version_id === "string" && v.version_id !== "")
    .map((v) => ({ id: v.version_id, percentage: Number(v.percentage) || 0 }))
    .sort((a, b) => b.percentage - a.percentage);
}

const [file, flag, expected] = process.argv.slice(2);
if (!file || (flag !== undefined && (flag !== "--expect" || !expected))) {
  console.error("usage: deployed-version.mjs <status.json> [--expect <version-id>]");
  process.exit(2);
}

let versions;
try {
  versions = liveVersions(file);
} catch (err) {
  console.error(`Could not read ${file}: ${err.message}`);
  process.exit(1);
}

if (flag === "--expect") {
  const top = versions[0];
  if (top && top.id === expected && top.percentage === 100) process.exit(0);
  const live = versions.map((v) => `${v.id} (${v.percentage}%)`).join(", ") || "nothing";
  console.error(`Expected ${expected} at 100%; live: ${live}`);
  process.exit(1);
}

if (versions.length === 0) {
  console.error(`No deployed version in ${file}`);
  process.exit(1);
}
process.stdout.write(versions[0].id);
