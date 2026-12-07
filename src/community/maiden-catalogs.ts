// the two files maiden leaves in the dust tree.
//
// `folio` browses the script library from the norns itself, and it reads
// that library off the disk rather than off the network:
//
//     scripts, script_names = load_catalogs({
//       paths.data..'catalogs/base.json',
//       paths.data..'catalogs/community.json',
//     })
//
// Neither file is folio's, and neither is norns'. MAIDEN writes them.
// maiden ships two descriptors, `sources/base.json` and
// `sources/community.json`, and each one is four lines naming a method and
// a url:
//
//     { "source": { "name": "community", "method": "download",
//                   "parameters": { "url": "https://raw.githubusercontent.com/
//                                          monome/norns-community/main/
//                                          community.json" } } }
//
// and `pkg/dust/layout.go` says where the download lands: `DataDir()` is
// `<dust>/data`, so the pair arrives as `~/dust/data/catalogs/<name>.json`.
// That is the whole of what "refresh the library in maiden" does to the
// disk, and it is the sentence folio prints when the files are not there.
//
// SO THIS IS NOT A BUG IN FOLIO AND NOT ONE TO PATCH IN ITS LUA. It is a
// file the platform provides and this build did not. The community panel
// already fetches the second of those two urls — it IS our catalogue — so
// the only thing missing was to leave the bytes where maiden leaves them,
// and to fetch the four-entry base catalogue beside them.
//
// VERBATIM, and that is the one decision here worth defending. What is
// written is the bytes that came back, not a re-serialisation of the shape
// `parseCatalog` keeps. folio reads `js['entries']` and then takes
// `project_name`, `project_url`, `author`, `description` and `tags` off
// each entry; a round trip through our own parser would drop every field
// this app has no use for, and the next script to read these files would
// find a catalogue quietly narrower than the one maiden writes. The file
// maiden leaves is the file it downloaded. So is this one.
//
// STILL NOT VENDORED. `catalog.ts` says why a copy of the catalogue is not
// in this repository — it goes stale the day it is made, and it is somebody
// else's work to maintain — and nothing here changes that. These are
// fetched when the panel opens, which is this build's "refresh the
// library", and written where a refresh writes them.

// AND A THIRD, splines.cc: a community-run catalogue, not monome's, that
// publishes the same format at `https://splines.cc/catalog.json` and asks
// to be added to maiden as an extra source. maiden would write it as
// `catalogs/splines.json`, so it is written there too; folio does not read
// it. It imports norns.community's list, follows repositories that moved,
// and adds mods, nb voices and scripts submitted to it alone. The panel and
// the store show the three as ONE list, each script once (`mergeCatalogs`).

import type { Vfs } from "../fs/vfs.js";
import { CATALOG_URL, mergeCatalogs, parseCatalog, type Catalog, type CatalogEntry } from "./catalog.js";

/** Where `pkg/dust/layout.go` puts them: `DataDir()` + `catalogs`. */
export const CATALOGS_DIR = "/home/we/dust/data/catalogs";

export const SPLINES_URL = "https://splines.cc/catalog.json";

export interface CatalogSource {
  /** The file's name on disk, and maiden's `catalog_name` for it. */
  readonly name: string;
  readonly url: string;
  /** What the list says it came from. */
  readonly label: string;
  /** Given up on after this long, for a site that is not GitHub. */
  readonly timeoutMs?: number;
}

/**
 * maiden's two `sources/*.json`, read out as the urls they name, and
 * splines.cc.
 *
 * `base` first because folio reads it first and gives up on the first file
 * it cannot open. It is four entries — crow-studies, firstlight, fledge,
 * softcut-studies — and 1.2 kB; `community` is 357 and about 90. This is
 * also the merge's order: a script both list keeps norns.community's name.
 */
export const CATALOG_SOURCES: readonly CatalogSource[] = [
  { name: "base", url: "https://raw.githubusercontent.com/monome/norns-community/main/base.json", label: "base" },
  { name: "community", url: CATALOG_URL, label: "norns.community" },
  { name: "splines", url: SPLINES_URL, label: "splines.cc", timeoutMs: 15000 },
];

/** The two that folio reads; the others are only ours to show. */
const FOLIO_READS = new Set(["base", "community"]);

interface Fetched {
  readonly source: CatalogSource;
  readonly text: string | null;
  readonly error: string;
}

const why = (e: unknown): string => (e instanceof Error ? e.message : String(e));

async function one(source: CatalogSource, f: typeof fetch): Promise<Fetched> {
  try {
    const res = await (source.timeoutMs === undefined
      ? f(source.url)
      : f(source.url, { signal: AbortSignal.timeout(source.timeoutMs) }));
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    const text = await res.text();
    // Parsed and then THROWN AWAY: the check is that this is a catalogue
    // and not a proxy's login page, and what gets written is the text.
    const root = JSON.parse(text) as Record<string, unknown>;
    if (!Array.isArray(root["entries"])) throw new Error("no entries array");
    return { source, text, error: "" };
  } catch (e) {
    return { source, text: null, error: why(e) };
  }
}

/** The catalogues that arrived, merged in `CATALOG_SOURCES` order. */
function merged(parts: ReadonlyArray<readonly [CatalogSource, Catalog]>): Catalog {
  return mergeCatalogs(parts.map(([s, catalog]) => ({ name: s.name, catalog })));
}

/**
 * Fetch the three catalogues, write them where maiden writes them, and
 * return them merged for the panel and the store.
 *
 * ONE fetch of each, not two: the panel's catalogue and the file on disk
 * are the same download. Only a list of scripts is required — norns.community
 * or splines.cc, which carries nearly all of norns.community's too. The base
 * catalogue and the other list are NOT required: what arrived is still
 * written and still returned, and the log says what is missing. folio reads
 * base and community, so without one of them folio will still stop;
 * everything else carries on.
 */
export async function fetchAndStoreCatalogs(
  vfs: Vfs,
  opts: { log?: (line: string) => void; fetchImpl?: typeof fetch } = {},
): Promise<Catalog> {
  const f = opts.fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  const got = await Promise.all(CATALOG_SOURCES.map((s) => one(s, f)));

  const lists = got.filter((g) => g.source.name !== "base");
  if (lists.every((g) => g.text === null)) {
    // The panel cannot open without one, and said so before this existed.
    throw new Error(lists.map((g) => `${g.source.url}: ${g.error}`).join("; "));
  }

  vfs.mkdir(CATALOGS_DIR);
  for (const g of got) {
    const path = `${CATALOGS_DIR}/${g.source.name}.json`;
    if (g.text === null) {
      const folio = FOLIO_READS.has(g.source.name) ? " — folio reads it" : "";
      opts.log?.(`catalogs: ${g.source.name}.json did not arrive (${g.error})${folio}`);
      continue;
    }
    // Byte-identical is not a write. The panel opens many times in a
    // session and this is 90 kB through the OPFS mirror each time.
    if (vfs.readText(path) === g.text) continue;
    vfs.write(path, g.text);
    opts.log?.(`catalogs: wrote ${path}`);
  }

  return merged(got.flatMap((g) => (g.text === null ? [] : [[g.source, parseCatalog(JSON.parse(g.text))] as const])));
}

/**
 * What the last fetch left on disk, merged the same way, without asking
 * anybody: what the store opens on while the network is being asked. Null
 * when no list of scripts was ever written; a file that does not parse is
 * left out.
 */
export function keptCatalogs(vfs: Vfs): Catalog | null {
  const parts: Array<readonly [CatalogSource, Catalog]> = [];
  for (const s of CATALOG_SOURCES) {
    const text = vfs.readText(`${CATALOGS_DIR}/${s.name}.json`);
    if (text === null) continue;
    try {
      parts.push([s, parseCatalog(JSON.parse(text))]);
    } catch {
      // not a catalogue: as if it were not there.
    }
  }
  if (!parts.some(([s]) => s.name !== "base")) return null;
  return merged(parts);
}

/** "norns.community", "splines.cc", … for a name in `CatalogEntry.catalogs`. */
export function catalogLabel(name: string): string {
  return CATALOG_SOURCES.find((s) => s.name === name)?.label ?? name;
}

/**
 * What the merged list is made of, as one line: each catalogue with the
 * scripts it brought that the ones before it did not have —
 * "norns.community 357 · splines.cc +53 · base +4 · norns-js +14".
 */
export function mergeSummary(entries: readonly CatalogEntry[]): string {
  const by = new Map<string, number>();
  for (const e of entries) {
    const first = e.catalogs?.[0];
    if (first !== undefined) by.set(first, (by.get(first) ?? 0) + 1);
  }
  const order = ["community", "splines", "base", ...[...by.keys()].filter((k) => !["community", "splines", "base"].includes(k))];
  return order
    .filter((k) => by.has(k))
    .map((k, i) => `${catalogLabel(k)} ${i === 0 ? "" : "+"}${by.get(k)}`)
    .join(" · ");
}
