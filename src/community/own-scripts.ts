// SCRIPTS MADE FOR NORNS-JS, in the store before they are in the
// catalogue.
//
// LISTED, so that a new one needs no release. Each of them is its own
// public repository (pinktentacle/poche, …), and the list of them — an
// `index.json` naming each one's repository and cover — is published on its
// own in OWN_LIST_REPO by `tools/publish-own-scripts.ps1`, from
// `tools/own-scripts.json`. The page reads that list (raw.githubusercontent
// sends CORS, and the desktop shell's policy allows it) and installs a
// listed script from its repository, as it installs any catalogue script. A
// script added to the list is in every copy of the page — the site, the
// portable copy, the desktop app — the next time it starts, without a build.
//
// NO COPY IN THE BUILD. The page used to serve one beside itself, for when
// GitHub could not be reached; but then the catalogue cannot be reached
// either, since norns.community goes through GitHub too, and the copy cost
// 63 MB in every build and a commit here for every new script.
//
// Nothing here is written into `~/dust/data/catalogs`: those two files are
// maiden's, `folio` reads them, and on a norns they would not have these
// scripts in them either. The entries are added to what the STORE is shown,
// and nowhere else.

import { repoKey, type Catalog, type CatalogEntry } from "./catalog.js";

/** The public repository that holds only the list of them. */
export const OWN_LIST_REPO = "pinktentacle/norns-js-scripts";

/** The list, from its default branch. */
export const OWN_LIST = `https://raw.githubusercontent.com/${OWN_LIST_REPO}/main/index.json`;

/** `https://github.com/<owner>/<repo>` and nothing else: what a listed script must name. */
const GITHUB_REPO = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/?$/;

/** The tag every one of them carries, which is also the store's shelf. */
export const OWN_TAG = "norns-js";

/** Where a person reads about one of them: its repository. */
export function ownPage(url: string): string {
  return url.replace(/\/+$/, "");
}

/**
 * The published list, read for each script's repository and cover. An
 * entry without a GitHub repository, or with a cover path that leaves it,
 * is dropped: the list is fetched, and a page that installs from what a
 * fetched file names checks what it names.
 */
export function parseOwnList(value: unknown): CatalogEntry[] {
  const root = (value ?? {}) as Record<string, unknown>;
  const raw = Array.isArray(root["scripts"]) ? (root["scripts"] as unknown[]) : [];
  const out: CatalogEntry[] = [];
  for (const item of raw) {
    const e = (item ?? {}) as Record<string, unknown>;
    const name = str(e["name"]);
    const repo = GITHUB_REPO.exec(str(e["repo"]));
    if (name === "" || !/^[a-z0-9_-]+$/i.test(name) || repo === null) continue;
    const coverPath = str(e["cover"]);
    const okCover = coverPath !== "" && /^[A-Za-z0-9_./-]+$/.test(coverPath) && !coverPath.split("/").includes("..");
    const tags = Array.isArray(e["tags"]) ? (e["tags"] as unknown[]).map(str).filter(Boolean) : [];
    out.push({
      name,
      url: `https://github.com/${repo[1]}/${repo[2]}`,
      author: str(e["author"]),
      description: str(e["description"]),
      tags: tags.includes(OWN_TAG) ? tags : [...tags, OWN_TAG],
      discussion: null,
      documentation: null,
      ...(okCover ? { cover: `https://raw.githubusercontent.com/${repo[1]}/${repo[2]}/HEAD/${coverPath}` } : {}),
    });
  }
  return out;
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/**
 * The catalogue with them added, sorted the way `parseCatalog` sorts: the
 * fourth catalogue of the merge, named OWN_TAG in `catalogs`.
 *
 * One that a catalogue already lists (the same repository) is offered from
 * there, and showing both would be two buttons for one script: that entry
 * only gains our tag, so it is on the shelf, and our name in `catalogs`.
 * A catalogue entry of the same name and ANOTHER repository is another
 * script that would install into the same folder; it wins, and ours is
 * not shown.
 */
export function withOwn(catalog: Catalog, own: readonly CatalogEntry[]): Catalog {
  if (own.length === 0) return catalog;
  const ours = new Map(own.map((e) => [repoKey(e.url), e]));
  const names = new Set(catalog.entries.map((e) => e.name.toLowerCase()));
  const repos = new Set(catalog.entries.map((e) => repoKey(e.url)));
  const tagged = catalog.entries.map((e) =>
    ours.has(repoKey(e.url))
      ? {
          ...e,
          tags: e.tags.includes(OWN_TAG) ? e.tags : [...e.tags, OWN_TAG],
          catalogs: [...(e.catalogs ?? []), OWN_TAG],
        }
      : e,
  );
  const added = own
    .filter((e) => !names.has(e.name.toLowerCase()) && !repos.has(repoKey(e.url)))
    .map((e) => ({ ...e, catalogs: [OWN_TAG] }));
  const entries = [...tagged, ...added].sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  return { ...catalog, entries };
}

/**
 * Fetch the list once, and remember the answer.
 *
 * `kept` is what the store opens on before the network has answered, and
 * it is synchronous, so the last list is held here for it. A failure is the
 * last list (empty at first) and one line in the log, never an exception:
 * the store must open whether or not this part of the page arrived. It is
 * asked again next time. A list that does not answer in `timeoutMs` counts
 * as not answering.
 */
export function createOwnScripts(opts: {
  remote: string;
  fetchJson?: (url: string) => Promise<unknown>;
  log?: (line: string) => void;
  timeoutMs?: number;
}): { load(fresh?: boolean): Promise<CatalogEntry[]>; last(): CatalogEntry[] } {
  const fetchJson =
    opts.fetchJson ??
    (async (url: string): Promise<unknown> => {
      const res = await fetch(url, { cache: "no-cache" });
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    });
  const why = (e: unknown): string => String((e as Error)?.message ?? e);
  const timed = (p: Promise<unknown>): Promise<unknown> =>
    new Promise((ok, fail) => {
      const t = setTimeout(() => fail(new Error("no answer")), opts.timeoutMs ?? 8000);
      p.then(
        (v) => (clearTimeout(t), ok(v)),
        (e: unknown) => (clearTimeout(t), fail(e)),
      );
    });
  let last: CatalogEntry[] = [];
  let asked: Promise<CatalogEntry[]> | null = null;
  // Said once until the list arrives again, not at every opening of the store.
  let told = false;
  return {
    /** `fresh`: asked again even when the list has already arrived (the store's refresh). */
    load(fresh = false) {
      if (fresh) asked = null;
      asked ??= timed(fetchJson(opts.remote)).then(
        (v) => {
          told = false;
          return (last = parseOwnList(v));
        },
        (e: unknown) => {
          if (!told) {
            told = true;
            opts.log?.(`scripts: the list of scripts made for norns-js could not be read (${why(e)})`);
          }
          asked = null;
          return last;
        },
      );
      return asked;
    },
    last: () => last,
  };
}
