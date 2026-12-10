#!/usr/bin/env node
// norns scripts on GitHub that no catalogue lists, as a catalogue.
//
//   node scan-github.mjs --out github.json [--checked github-checked.json]
//                        [--max-minutes 50] [--only owner/repo]
//
// norns.community and splines.cc list the scripts somebody submitted. Many
// more are only on GitHub: found by a search for the topics people give a
// norns repository, and for "norns" in a repository's description — which
// is how a script with no topic at all (most of them) is found.
//
// A WORD IS NOT A SCRIPT. "norns" is also the Norse fates, and seamstress,
// iii and crow scripts are Lua too. So every repository found is READ: its
// main Lua file, and the files that one includes, must define `init` and
// call norns' own API — screen, params, softcut, an engine, the keys and
// encoders. A mod (`lib/mod.lua` hooking `mods`) and a library with norns
// calls in it are kept, and tagged so. Forks are left out (the search's
// default), and so is a repository that is norns itself.
//
// ONE SCRIPT ONCE. Two repositories with one name would install into one
// folder: the one with more stars is kept. The catalogues are not read here:
// the page merges this list AFTER them, by name and by repository, so a
// script a catalogue lists keeps the catalogue's name and words.
//
// WRITTEN IN MAIDEN'S FORMAT (`entries` of `project_name`, `project_url`,
// `author`, `description`, `tags`), with what the store also uses beside
// it: `cover` (a picture's path in the repository), `stars`, `created` and
// `pushed`. Run daily by a GitHub Action in pinktentacle/norns-js-scripts,
// which publishes the file the page reads (src/community/maiden-catalogs.ts).
//
// ONLY WHAT CHANGED IS READ AGAIN. `--checked` keeps, per repository, the
// last push it was read at and what was found; a repository not pushed to
// since is not read again. With GITHUB_TOKEN set the search allows 30
// requests a minute and listing a repository costs one request of the
// hour's allowance; without it, 10 and 60, and this simply takes longer.
// Told to wait longer than it may, it stops and writes what it has: a
// repository it did not reach keeps what was found for it last time.

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  coverOf,
  discussionIn,
  folderName,
  headerWords,
  includesOf,
  mainLua,
  readmeImages,
  readmeWords,
  tagsOf,
  verdict,
} from "./norns-repo.mjs";

export const QUERIES = [
  "topic:norns",
  "topic:monome-norns",
  "topic:norns-script",
  "topic:norns-scripts",
  "norns in:description",
];

/** Repositories that are norns, or about it, and not a script for it. */
export const NOT_SCRIPTS = new Set([
  "monome/norns",
  "monome/maiden",
  "monome/norns-community",
  "monome/dust",
  "monome/norns-image",
  "pinktentacle/norns-js",
  "pinktentacle/norns-js-scripts",
  "carlosedp/splines",
]);

// --- the catalogue --------------------------------------------------------

/** One entry of the catalogue, from a search result and what reading it found. */
export function entryOf(item, found) {
  const [owner, repo] = item.full_name.split("/");
  const out = {
    project_name: found.folder,
    project_url: `https://github.com/${owner}/${repo}`,
    author: owner,
    description: (item.description ?? "").trim() || found.header || found.readme || "",
    tags: [...new Set([...tagsOf(item.topics ?? [], "", found.kind), ...(found.codeTags ?? [])])].sort(),
    stars: item.stargazers_count ?? 0,
    created: (item.created_at ?? "").slice(0, 10),
    pushed: (item.pushed_at ?? "").slice(0, 10),
  };
  if (found.discussion) out.discussion_url = found.discussion;
  if (found.cover) out.cover = found.cover;
  return out;
}

/** Each name once: the one with more stars, then the older one. */
export function oncePerName(entries) {
  const best = new Map();
  for (const e of entries) {
    const k = e.project_name.toLowerCase();
    const had = best.get(k);
    if (had === undefined || e.stars > had.stars || (e.stars === had.stars && e.created < had.created)) best.set(k, e);
  }
  return [...best.values()].sort((a, b) => a.project_name.toLowerCase().localeCompare(b.project_name.toLowerCase()));
}

/** The text written: the same list on another day is the same file. */
export function catalogText(entries, date) {
  return `${JSON.stringify({ catalog_name: "github", date, entries }, null, 1)}\n`;
}

// --- the network ----------------------------------------------------------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function client({ token, deadline, log }) {
  const headers = { "User-Agent": "norns-js-scan", Accept: "application/vnd.github+json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const api = async (url) => {
    for (;;) {
      const res = await fetch(url, { headers });
      if (res.ok) return res.json();
      if (res.status === 404 || res.status === 409 || res.status === 451) return null;
      if (res.status === 403 || res.status === 429) {
        const reset = Number(res.headers.get("x-ratelimit-reset") ?? 0) * 1000;
        const after = Number(res.headers.get("retry-after") ?? 0) * 1000;
        const until = Math.max(Date.now() + after, reset) + 1000;
        if (until > deadline) throw new Error("out of time waiting for GitHub's allowance");
        log(`  waiting ${Math.ceil((until - Date.now()) / 1000)} s for GitHub's allowance`);
        await sleep(Math.max(1000, until - Date.now()));
        continue;
      }
      throw new Error(`${url}: ${res.status}`);
    }
  };
  const raw = async (full, path) => {
    const res = await fetch(`https://raw.githubusercontent.com/${full}/HEAD/${path.split("/").map(encodeURIComponent).join("/")}`, {
      headers: { "User-Agent": "norns-js-scan" },
    });
    return res.ok ? res.text() : null;
  };
  return { api, raw };
}

async function searchAll(api, q, log) {
  const items = [];
  const page = async (query, p) =>
    api(`https://api.github.com/search/repositories?per_page=100&page=${p}&q=${encodeURIComponent(query)}`);
  const first = await page(q, 1);
  const total = first?.total_count ?? 0;
  const run = async (query, head) => {
    const got = [...(head?.items ?? [])];
    const all = head?.total_count ?? 0;
    for (let p = 2; got.length < Math.min(all, 1000); p++) {
      const next = await page(query, p);
      if (!next?.items?.length) break;
      got.push(...next.items);
    }
    return got;
  };
  if (total <= 1000) {
    items.push(...(await run(q, first)));
  } else {
    // The search gives a thousand at most: a year at a time.
    for (let y = 2016; y <= new Date().getUTCFullYear(); y++) {
      const query = `${q} created:${y}-01-01..${y}-12-31`;
      items.push(...(await run(query, await page(query, 1))));
    }
  }
  log(`${q}: ${items.length} of ${total}`);
  return items;
}

/** Read one repository: what it is, and what the store would show. */
export async function readRepo(item, { api, raw }) {
  const full = item.full_name;
  const [, repo] = full.split("/");
  const tree = await api(`https://api.github.com/repos/${full}/git/trees/${encodeURIComponent(item.default_branch || "HEAD")}?recursive=1`);
  const files = (tree?.tree ?? []).filter((t) => t.type === "blob").map((t) => ({ path: t.path, size: t.size ?? 0 }));
  if (files.length === 0) return { kind: null };
  let { main, others } = mainLua(repo, files);
  let source = main === null ? "" : ((await raw(full, main)) ?? "");
  if (main === null && others.length > 0) {
    // Several at the root and none named for it: the one most like a script.
    let best = { calls: -1 };
    for (const p of others.slice(0, 4)) {
      const t = (await raw(full, p)) ?? "";
      const v = verdict(p, t);
      if (v.calls > best.calls) best = { calls: v.calls, p, t };
    }
    if (best.calls >= 0) [main, source] = [best.p, best.t];
  }
  if (main === null || source === "") return { kind: null };
  let text = source;
  for (const inc of includesOf(source, repo, files).slice(0, 6)) text += `\n${(await raw(full, inc)) ?? ""}`;
  const { kind } = verdict(main, text);
  if (kind === null) return { kind: null };
  const folder = folderName(repo, main, text, files);
  const readmePath = files.map((f) => f.path).find((p) => /^readme(\.(md|markdown|txt))?$/i.test(p)) ?? null;
  const readme = readmePath === null ? "" : ((await raw(full, readmePath)) ?? "");
  const [owner] = full.split("/");
  return {
    kind,
    folder,
    codeTags: tagsOf([], text, kind),
    header: headerWords(source, folder),
    readme: readmeWords(readme),
    discussion: discussionIn(readme),
    cover: coverOf(folder, files, readmeImages(readme, owner, repo)),
  };
}

/** What `--checked` keeps of a reading: everything but the source text. */
const keepOf = (pushed, found) =>
  found.kind === null
    ? { pushed, kind: null }
    : {
        pushed,
        kind: found.kind,
        folder: found.folder,
        codeTags: found.codeTags,
        header: found.header,
        readme: found.readme,
        discussion: found.discussion,
        cover: found.cover,
      };

/** What is kept of a search result, to show a repository a search missed today. */
const itemOf = (i) => ({
  full_name: i.full_name,
  description: i.description ?? "",
  topics: i.topics ?? [],
  stargazers_count: i.stargazers_count ?? 0,
  created_at: i.created_at ?? "",
  pushed_at: i.pushed_at ?? "",
});

/** A repository the search did not return today is kept this long: the search is not exhaustive. */
const KEEP_UNSEEN_DAYS = 14;

export async function scan({ token, maxMinutes = 50, previous = {}, only = null, log = console.log, parallel = 6, now = new Date() }) {
  const deadline = Date.now() + maxMinutes * 60_000;
  const today = now.toISOString().slice(0, 10);
  const weekAgo = new Date(now.getTime() - 7 * 86400_000).toISOString().slice(0, 10);
  const gh = client({ token, deadline, log });
  const found = new Map();
  if (only !== null) {
    const item = await gh.api(`https://api.github.com/repos/${only}`);
    if (item !== null) found.set(item.full_name.toLowerCase(), item);
  } else {
    for (const q of QUERIES) {
      for (const item of await searchAll(gh.api, q, log)) found.set(item.full_name.toLowerCase(), item);
    }
  }
  const checked = {};
  const entries = [];
  let read = 0;
  let kept = 0;
  let outOfTime = false;

  const todo = [...found].filter(([key, item]) => !(item.fork || NOT_SCRIPTS.has(key) || item.size === 0));
  const one = async ([key, item]) => {
    const pushed = item.pushed_at ?? "";
    let got = previous[key];
    if (got === undefined || got.pushed !== pushed) {
      if (outOfTime || Date.now() > deadline) {
        outOfTime = true;
        if (got === undefined) return;
        kept++;
      } else {
        try {
          got = keepOf(pushed, await readRepo(item, gh));
          read++;
        } catch (e) {
          if (/out of time/.test(String(e?.message))) outOfTime = true;
          else log(`  ${item.full_name}: ${e?.message ?? e}`);
          if (got === undefined) return;
          kept++;
        }
      }
    }
    // `seen` moves once a week, not daily: the file is committed when it
    // changes, and 1200 dates changing every day are 1200 lines of noise.
    const seen = got.seen !== undefined && got.seen >= weekAgo ? got.seen : today;
    checked[key] = { ...got, seen, item: itemOf(item) };
    if (got.kind !== null) entries.push(entryOf(item, got));
  };
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.max(1, parallel) }, async () => {
      while (next < todo.length) await one(todo[next++]);
    }),
  );

  // Seen lately and not returned today: kept as it was, for a while.
  if (only === null) {
    const cutoff = new Date(now.getTime() - KEEP_UNSEEN_DAYS * 86400_000).toISOString().slice(0, 10);
    for (const [key, got] of Object.entries(previous)) {
      if (found.has(key) || got.item === undefined || (got.seen ?? "") < cutoff) continue;
      checked[key] = got;
      if (got.kind !== null) entries.push(entryOf(got.item, got));
    }
  }
  log(
    `${found.size} repositories found, ${read} read now, ${kept} kept from last time` +
      `${outOfTime ? " (stopped: out of time)" : ""}; ${entries.length} norns scripts`,
  );
  return { entries: oncePerName(entries), checked };
}

// --- the command ----------------------------------------------------------

function arg(name, fallback = null) {
  const at = process.argv.indexOf(name);
  return at === -1 ? fallback : (process.argv[at + 1] ?? fallback);
}

if (resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1] ?? "")) {
  const out = arg("--out", "github.json");
  const checkedFile = arg("--checked", "github-checked.json");
  const previous = existsSync(checkedFile) ? JSON.parse(readFileSync(checkedFile, "utf8")).repos ?? {} : {};
  const { entries, checked } = await scan({
    token: process.env.GITHUB_TOKEN ?? "",
    maxMinutes: Number(arg("--max-minutes", "50")),
    previous,
    only: arg("--only"),
  });
  // The date moves only when the list does.
  let date = new Date().toISOString().slice(0, 10);
  if (existsSync(out)) {
    try {
      const was = JSON.parse(readFileSync(out, "utf8"));
      if (JSON.stringify(was.entries) === JSON.stringify(entries)) date = was.date;
    } catch {
      /* written new */
    }
  }
  writeFileSync(out, catalogText(entries, date));
  // One line a repository, in order: a day's change is a few lines of diff.
  const lines = Object.keys(checked)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${JSON.stringify(checked[k])}`);
  const what = JSON.stringify("scan-github.mjs: what each repository was found to be, at which push");
  writeFileSync(checkedFile, `{"what":${what},"repos":{\n${lines.join(",\n")}\n}}\n`);
  console.log(`wrote ${out} (${entries.length} entries) and ${checkedFile}`);
}
