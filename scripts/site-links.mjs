// Offline internal link check for a static Cloudflare Pages site, used by
// site-check.yml.
//
// For every .html file in the output directory, each internal href, src,
// srcset, poster, form action and object data must point at something Pages
// would serve:
//   - a file, or a page by its clean URL (/about -> about.html or
//     about/index.html)
//   - a Pages Function route (functions/api/contact.js -> /api/contact)
//   - a source path in _redirects
// and a #fragment must match an id (or <a name>) on the target page.
//
// Never makes a request. Links with a scheme or host (https:, mailto:,
// //cdn...) are skipped, the site's own absolute URLs included. Links in CSS
// and links built by JavaScript are not checked.
//
// Usage: node site-links.mjs <output-dir> [functions-dir]
// Needs parse5. Exit code 1 if a link is broken or there are no pages.

import { parse } from "parse5";
import { appendFileSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";

const [outDir, functionsDir] = process.argv.slice(2);
if (!outDir) {
  console.error("Usage: node site-links.mjs <output-dir> [functions-dir]");
  process.exit(1);
}

const ORIGIN = "http://site.invalid";
const URL_ATTRS = new Set(["href", "src", "poster", "action"]);

function walk(dir, skip = () => false) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (skip(e.name)) return [];
    return e.isDirectory() ? walk(path, skip) : [path];
  });
}
const toPosix = (p) => p.split(sep).join("/");
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const files = new Set(
  walk(outDir, (name) => name === "node_modules" || name === ".git").map((f) => toPosix(relative(outDir, f))),
);

// functions/api/[id].js -> /api/<segment>, functions/x/[[path]].js -> /x/<anything>
function functionRoutes() {
  if (!functionsDir || !existsSync(functionsDir)) return [];
  return walk(functionsDir, (name) => name === "node_modules")
    .map((f) => toPosix(relative(functionsDir, f)))
    .filter((f) => /\.(js|mjs|jsx|ts|mts|tsx)$/.test(f) && !/\.d\.m?ts$/.test(f) && !/(^|\/)_middleware\./.test(f))
    .map((f) => {
      const segments = f.replace(/\.[^./]+$/, "").split("/");
      if (segments.at(-1) === "index") segments.pop();
      const pattern = segments
        .map((s) => (/^\[\[.+\]\]$/.test(s) ? "(/.*)?" : /^\[.+\]$/.test(s) ? "/[^/]+" : `/${escapeRegex(s)}`))
        .join("");
      return new RegExp(`^${pattern}/?$`);
    });
}

// _redirects: "<from> <to> [status]", with * and :placeholder in <from>.
function redirectRoutes() {
  if (!files.has("_redirects")) return [];
  return readFileSync(join(outDir, "_redirects"), "utf8")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith("/"))
    .map((l) => {
      const from = l.split(/\s+/)[0];
      const pattern = from
        .split("/")
        .map((s) => (s.startsWith(":") ? "[^/]+" : s.split("*").map(escapeRegex).join(".*")))
        .join("/");
      return new RegExp(`^${pattern}$`);
    });
}
const routes = [...functionRoutes(), ...redirectRoutes()];

// The file Pages would serve for a path, or null.
function resolveFile(pathname) {
  const p = pathname.replace(/^\/+/, "");
  const bare = p.replace(/\/+$/, "");
  const candidates =
    bare === "" ? ["index.html"] : p.endsWith("/") ? [`${bare}/index.html`, `${bare}.html`] : [bare, `${bare}.html`, `${bare}/index.html`];
  return candidates.find((c) => files.has(c)) ?? null;
}

function srcsetUrls(value) {
  // "a.png 1x, b.png 2x". A comma inside a URL is not followed by a space.
  return value
    .split(/,\s+/)
    .map((c) => c.trim().split(/\s+/)[0])
    .filter(Boolean);
}

function readPage(file) {
  const page = { links: [], ids: new Set(), base: null };
  const visit = (node) => {
    for (const { name, value } of node.attrs ?? []) {
      if (name === "id" || (name === "name" && node.tagName === "a")) page.ids.add(value);
      if (node.tagName === "base") {
        if (name === "href") page.base ??= value;
      } else if (name === "srcset") {
        page.links.push(...srcsetUrls(value));
      } else if (URL_ATTRS.has(name) || (name === "data" && node.tagName === "object")) {
        page.links.push(value.trim());
      }
    }
    for (const child of node.childNodes ?? []) visit(child);
    if (node.content) visit(node.content); // <template>
  };
  visit(parse(readFileSync(join(outDir, file), "utf8")));
  return page;
}

const pages = new Map([...files].filter((f) => f.endsWith(".html")).map((f) => [f, readPage(f)]));
if (pages.size === 0) {
  console.error(`::error::No .html files in "${outDir}". Is the output directory right, and did the build run?`);
  process.exit(1);
}

function problemWith(link, file, page) {
  if (link === "" || link === "#") return null;
  let url;
  try {
    url = new URL(link, new URL(page.base ?? "", `${ORIGIN}/${file}`));
  } catch {
    return "not a valid URL";
  }
  if (url.origin !== ORIGIN) return null;
  let pathname, fragment;
  try {
    pathname = decodeURIComponent(url.pathname);
    fragment = decodeURIComponent(url.hash.slice(1));
  } catch {
    return "bad percent-encoding";
  }
  const target = resolveFile(pathname);
  if (!target) return routes.some((r) => r.test(pathname)) ? null : "nothing is served at this path";
  // "#top" always works; "#/..." and "#!..." are client-side routes and
  // "#:~:text=" is a browser text fragment.
  const ids = pages.get(target)?.ids;
  if (!ids || !fragment || fragment === "top" || /^(\/|!|:~:)/.test(fragment)) return null;
  return ids.has(fragment) ? null : `no element with id "${fragment}" in ${target}`;
}

let checked = 0;
const broken = [];
for (const [file, page] of pages) {
  for (const link of new Set(page.links)) {
    checked++;
    const problem = problemWith(link, file, page);
    if (problem) broken.push({ file, link, problem });
  }
}

for (const b of broken) console.log(`FAIL ${b.file}: ${JSON.stringify(b.link)}: ${b.problem}`);
if (process.env.GITHUB_STEP_SUMMARY) {
  const esc = (s) => String(s).replace(/[|`]/g, "\\$&").replace(/\r?\n/g, " ").slice(0, 300);
  const rows = broken.map((b) => `| ${esc(b.file)} | ${esc(b.link)} | ${esc(b.problem)} |`);
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    [
      "### Internal links",
      "",
      `${pages.size} page(s), ${checked} link(s), ${broken.length} broken.`,
      "",
      ...(rows.length ? ["| Page | Link | Problem |", "| --- | --- | --- |", ...rows, ""] : []),
    ].join("\n"),
  );
}
if (broken.length) {
  console.error(`::error::${broken.length} broken internal link(s) in ${pages.size} page(s).`);
  process.exit(1);
}
console.log(`${checked} link(s) in ${pages.size} page(s): no broken internal links.`);
