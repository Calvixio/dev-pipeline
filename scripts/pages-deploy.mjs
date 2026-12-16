// Guards around `wrangler pages deploy`, used by deploy-pages.yml.
//
//   check-project <name>
//       Before the deploy. Reads the Pages project from the Cloudflare API
//       (CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID) and fails unless it
//       exists, is a Direct Upload project, and has "main" as its production
//       branch. Cloudflare decides production or preview by comparing
//       --branch with that setting, so with "staging" there, a staging deploy
//       would replace the live site.
//
//   read-output <wrangler-output-file> <production|staging>
//       After the deploy. Prints url=, alias= and deployment_id= lines for
//       GITHUB_OUTPUT. Fails if Cloudflare recorded the other environment.

import { readFileSync } from "node:fs";

function fail(message) {
  console.error(`::error::${message}`);
  process.exit(1);
}

async function checkProject(name) {
  const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account } = process.env;
  if (!name || !token || !account) fail("check-project needs a project name, CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.");
  let res, body;
  try {
    res = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/pages/projects/${encodeURIComponent(name)}`,
      { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) },
    );
    body = await res.json();
  } catch (err) {
    fail(`Could not read the Pages project "${name}": ${err.message}`);
  }
  if (!res.ok || !body?.success || !body.result) {
    const errors = (body?.errors ?? []).map((e) => `${e.code} ${e.message}`).join("; ");
    fail(
      `Could not read the Pages project "${name}" (HTTP ${res.status}${errors ? `: ${errors}` : ""}). ` +
        "Check the project name, that it is in the account CLOUDFLARE_ACCOUNT_ID names, and that the token has Cloudflare Pages: Edit on it.",
    );
  }
  const { production_branch: branch, source } = body.result;
  if (source) {
    fail(`"${name}" is connected to a Git repository (${source.type ?? "unknown"}). This workflow deploys Direct Upload projects only.`);
  }
  if (branch !== "main") {
    fail(`"${name}" has production branch ${JSON.stringify(branch)}, not "main". Not deploying: staging and production could be swapped.`);
  }
  console.log(`"${name}": Direct Upload project, production branch main.`);
}

function readOutput(file, target) {
  const expected = { production: "production", staging: "preview" }[target];
  if (!file || !expected) fail("Usage: node pages-deploy.mjs read-output <wrangler-output-file> <production|staging>");
  // One JSON object per line.
  const entry = readFileSync(file, "utf8")
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .findLast((e) => e.type === "pages-deploy-detailed");
  if (!entry?.deployment_id || !entry.url) fail("wrangler finished but reported no deployment. Check the Pages project by hand.");
  if (entry.environment !== expected) {
    fail(`This ${target} deploy went to the Pages environment "${entry.environment}", not "${expected}" (${entry.url}). Check the live site now.`);
  }
  console.log(`url=${entry.url}`);
  console.log(`alias=${entry.alias ?? ""}`);
  console.log(`deployment_id=${entry.deployment_id}`);
}

const [command, ...args] = process.argv.slice(2);
if (command === "check-project") await checkProject(args[0]);
else if (command === "read-output") readOutput(args[0], args[1]);
else fail("Usage: node pages-deploy.mjs check-project <name> | read-output <file> <target>");
