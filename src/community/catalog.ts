// the community script index, read live.
//
// norns.community is a catalogue of what people have written for norns. The
// site at norns.community is BUILT from a single file, and its build script
// says where that file lives:
//
//     curl https://raw.githubusercontent.com/monome/norns-community/main/community.json
//
// So that is what this reads. Not the rendered HTML — scraping a page is a
// promise to break every time someone touches a stylesheet, and the data
// behind it is right there: 354 entries, each with a name, a repository, an
// author, a line of description, links and tags.
//
// LIVE, AND NOT VENDORED. The file is fetched when the dialogue opens and
// never written into this repository. Two reasons, and the second is the
// one that matters: a copy goes stale the day it is made, and the catalogue
// is somebody else's work to maintain. We read it the way a browser reads
// it.
//
// IT IS FETCHABLE AT ALL, which was not obvious and was measured rather than
// assumed. The page is cross-origin isolated for SharedArrayBuffer, so every
// cross-origin read has to be a CORS response or it is refused before it
// starts. raw.githubusercontent sends CORS; GitHub's zip endpoints do not.
// See `install.ts` for what that cost.

export const CATALOG_URL =
  "https://raw.githubusercontent.com/monome/norns-community/main/community.json";

export interface CatalogEntry {
  readonly name: string;
  /** The repository, which is what `install.ts` needs. */
  readonly url: string;
  readonly author: string;
  readonly description: string;
  readonly tags: readonly string[];
  readonly discussion: string | null;
  readonly documentation: string | null;
  /** the store's picture, when the entry says where it is (our own scripts). */
  readonly cover?: string;
  /**
   * The catalogues that list it ("base", "community", "splines", "norns-js",
   * "github"), when it came out of `mergeCatalogs`; "local" for a folder in
   * `code/` that none of them lists. The first one is where its fields came from.
   */
  readonly catalogs?: readonly string[];
  /** Stars and dates, when the catalogue itself carries them (the GitHub list does). */
  readonly meta?: { readonly stars: number; readonly created: string; readonly pushed: string };
}

export interface Catalog {
  readonly name: string;
  readonly date: string | null;
  readonly entries: readonly CatalogEntry[];
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** A path inside a repository: no scheme, no `..`, nothing odd. */
const SAFE_PATH = /^[A-Za-z0-9_][A-Za-z0-9_ ./()+-]*$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A picture the entry names by its path in its own repository (the GitHub
 * list's `cover`), as an address the store can fetch: raw.githubusercontent,
 * which sends CORS. Null for anything that is not such a path.
 */
export function coverUrl(projectUrl: string, path: string): string | null {
  const m = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(projectUrl);
  if (m === null || !SAFE_PATH.test(path) || path.split("/").includes("..")) return null;
  const at = path.split("/").map(encodeURIComponent).join("/");
  return `https://raw.githubusercontent.com/${m[1]}/${m[2]}/HEAD/${at}`;
}

/**
 * The entry's page on norns.community.
 *
 * Not guessed. The site's build script (monome-community/norns-community,
 * `02-build.py`) derives both the output file and the permalink from the
 * project name through one function:
 *
 *     def sanitize(str):
 *         return re.sub('[^a-zA-Z0-9\-_]', '', str)
 *     self.permalink = '/' + self.sanitized_name + '/'
 *
 * which STRIPS rather than transforms: it does not lower-case, and it does
 * not turn a space into a dash — the space simply goes. The surprising cases
 * are the ones worth stating, and all three were fetched to confirm:
 *
 *     carter's delay  ->  /cartersdelay/     apostrophe and space removed
 *     nørgård         ->  /nrgrd/            non-ASCII letters removed
 *     xD1             ->  /xD1/              case kept
 *
 * A name that sanitizes to nothing would make a link to the site's root, so
 * that returns null and the row simply has no details link.
 */
export function communityUrl(projectName: string): string | null {
  const slug = projectName.replace(/[^a-zA-Z0-9\-_]/g, "");
  return slug === "" ? null : `https://norns.community/${slug}/`;
}

/**
 * Whether two links land on the same page, for hiding a duplicate.
 *
 * Ten of the catalogue's 354 entries give their documentation_url as their
 * own norns.community page — written without the trailing slash the site's
 * permalink has, which is why this is a comparison and not an equality.
 */
export function samePage(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  const norm = (u: string): string => u.replace(/\/+$/, "").toLowerCase();
  return norm(a) === norm(b);
}

/**
 * Read the catalogue's own shape, keeping only entries we could act on.
 *
 * Someone else's file, so every field is checked rather than assumed: an
 * entry with no repository is one the install button could not do anything
 * with, and showing it would be offering something that cannot happen.
 */
export function parseCatalog(value: unknown): Catalog {
  const root = (value ?? {}) as Record<string, unknown>;
  const raw = Array.isArray(root["entries"]) ? (root["entries"] as unknown[]) : [];
  const entries: CatalogEntry[] = [];
  for (const item of raw) {
    const e = (item ?? {}) as Record<string, unknown>;
    const name = str(e["project_name"]);
    const url = str(e["project_url"]);
    if (name === "" || url === "") continue;
    const cover = coverUrl(url, str(e["cover"]));
    const stars = e["stars"];
    const created = str(e["created"]);
    const pushed = str(e["pushed"]);
    const meta =
      typeof stars === "number" && Number.isFinite(stars) && DAY.test(created) && DAY.test(pushed)
        ? { stars, created, pushed }
        : null;
    entries.push({
      name,
      url,
      author: str(e["author"]),
      description: str(e["description"]),
      tags: Array.isArray(e["tags"]) ? (e["tags"] as unknown[]).map(str).filter(Boolean) : [],
      discussion: str(e["discussion_url"]) || null,
      documentation: str(e["documentation_url"]) || null,
      ...(cover === null ? {} : { cover }),
      ...(meta === null ? {} : { meta }),
    });
  }
  entries.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  return {
    name: str(root["catalog_name"]) || "norns.community",
    date: str(root["date"]) || null,
    entries,
  };
}

/**
 * The repository an entry points at, as one string to compare: `owner/repo`
 * in lower case for GitHub (GitHub's own names ignore case, and `.git` or a
 * trailing slash is the same repository), the whole url otherwise.
 */
export function repoKey(url: string): string {
  const m = url.match(/github\.com\/([^/]+)\/([^/#?]+)/i);
  if (m === null) return url.replace(/\/+$/, "").toLowerCase();
  return `${m[1]}/${m[2]!.replace(/\.git$/i, "")}`.toLowerCase();
}

/**
 * Several catalogues as one list, each script once.
 *
 * Two entries are the same script when they have the same name (case
 * ignored) or point at the same repository. Both are needed, and both were
 * measured on the real files (2026-12-07): splines.cc follows a repository
 * that moved, so 15 of its entries have norns.community's name and another
 * owner, and it renames 17 to the folder they install as, so those have
 * norns.community's repository and another name.
 *
 * THE FIRST CATALOGUE THAT LISTS A SCRIPT GIVES IT ITS NAME, link and words;
 * the later ones only add themselves to `catalogs`. The name is the folder
 * an install writes, so a script installed from one catalogue keeps being
 * recognised as installed whatever another one calls it. A later one fills
 * in only what the first had no answer for: a picture, stars and dates.
 *
 * A part whose entries already say which catalogues list them (a merge,
 * merged again) keeps what they say.
 */
export function mergeCatalogs(parts: ReadonlyArray<{ readonly name: string; readonly catalog: Catalog }>): Catalog {
  const out: Array<CatalogEntry & { catalogs: string[] }> = [];
  // `out[at]` is replaced, never mutated, when a later catalogue fills a gap:
  // the entries handed in are other people's objects.
  const byName = new Map<string, number>();
  const byRepo = new Map<string, number>();
  for (const { name, catalog } of parts) {
    for (const e of catalog.entries) {
      const n = e.name.toLowerCase();
      const r = repoKey(e.url);
      const at = byName.get(n) ?? byRepo.get(r);
      if (at !== undefined) {
        const kept = out[at]!;
        for (const c of e.catalogs ?? [name]) if (!kept.catalogs.includes(c)) kept.catalogs.push(c);
        if (kept.cover === undefined && e.cover !== undefined) out[at] = { ...kept, cover: e.cover };
        if (kept.meta === undefined && e.meta !== undefined) out[at] = { ...out[at]!, meta: e.meta };
        if (!byName.has(n)) byName.set(n, at);
        if (!byRepo.has(r)) byRepo.set(r, at);
        continue;
      }
      byName.set(n, out.length);
      byRepo.set(r, out.length);
      out.push({ ...e, catalogs: [...(e.catalogs ?? [name])] });
    }
  }
  out.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  const dates = parts.map((p) => p.catalog.date).filter((d): d is string => d !== null);
  return {
    name: parts.map((p) => p.catalog.name).join(" + "),
    date: dates.sort().at(-1) ?? null,
    entries: out,
  };
}

export async function fetchCatalog(url = CATALOG_URL): Promise<Catalog> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status} ${res.statusText}`);
  return parseCatalog(await res.json());
}

/** Entries matching a query over name, author, description and tags. */
export function search(entries: readonly CatalogEntry[], query: string): CatalogEntry[] {
  const q = query.trim().toLowerCase();
  if (q === "") return [...entries];
  // Every word has to appear somewhere, which is what makes "grid sequencer"
  // narrow rather than widen.
  const words = q.split(/\s+/);
  return entries.filter((e) => {
    const hay = `${e.name} ${e.author} ${e.description} ${e.tags.join(" ")}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** Every tag in the catalogue, commonest first. */
export function tagCounts(entries: readonly CatalogEntry[]): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const e of entries) for (const t of e.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
