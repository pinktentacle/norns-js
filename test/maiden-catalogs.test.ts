// the files maiden leaves in the dust tree, and the one list made of them.
//
// `folio` reads the script library off the disk, from
// `~/dust/data/catalogs/base.json` and `community.json`. Those are
// maiden's: `sources/base.json` and `sources/community.json` name the two
// urls, and `pkg/dust/layout.go` names the directory. Writing them is this
// build's half of "refresh the library in maiden", which is the sentence
// folio prints when they are not there. splines.cc is a third source, of
// the same format, that maiden would write beside them.

import { describe, expect, it } from "vitest";
import { mergeCatalogs, parseCatalog, repoKey } from "../src/community/catalog.js";
import {
  CATALOGS_DIR,
  CATALOG_SOURCES,
  catalogDates,
  fetchAndStoreCatalogs,
  keptCatalogs,
  mergeSummary,
} from "../src/community/maiden-catalogs.js";
import { OWN_TAG, withOwn } from "../src/community/own-scripts.js";
import type { CatalogEntry } from "../src/community/catalog.js";
import { Vfs } from "../src/fs/vfs.js";

const base = JSON.stringify({
  file_info: { version: 1, kind: "script_catalog" },
  catalog_name: "base",
  entries: [
    { project_name: "firstlight", project_url: "https://github.com/monome/firstlight", tags: ["study"] },
  ],
});

// Deliberately holds a field `parseCatalog` has no use for: what lands on
// disk must be the download, not our narrowed view of it.
const community = JSON.stringify({
  file_info: { version: 1, kind: "script_catalog" },
  catalog_name: "community",
  entries: [
    {
      project_name: "zed",
      project_url: "https://github.com/someone/zed",
      author: "someone",
      description: "a grid sequencer",
      tags: ["grid"],
      home_page: "https://example.invalid/zed",
    },
    { project_name: "carter's delay", project_url: "https://github.com/w/carters-delay-norns", author: "w" },
    { project_name: "bitters", project_url: "https://github.com/ryleelyman/bitters", author: "alanza" },
  ],
});

// The shapes measured on the real files: a repository that moved (same
// name, another owner), an entry renamed to its folder (same repository,
// another name, another case), and one only splines.cc has.
const splines = JSON.stringify({
  file_info: { version: 1, kind: "script_catalog" },
  catalog_name: "splines",
  date: "2026-12-07T05:29:59.701Z",
  entries: [
    { project_name: "bitters", project_url: "https://github.com/robbielyman/bitters", author: "alanza" },
    { project_name: "carter-s-delay", project_url: "https://github.com/W/Carters-Delay-Norns", author: "w" },
    {
      project_name: "nullcast",
      project_url: "https://github.com/vehka/nullcast",
      author: "vehka",
      documentation_url: "https://splines.cc/scripts/nullcast/",
    },
  ],
});

// The scan of GitHub, empty here: the tests below this are about the
// curated lists. `the scan of GitHub` has its own.
const noScan = JSON.stringify({ catalog_name: "github", date: "2026-12-08", entries: [] });

const urlOf = (name: string): string => CATALOG_SOURCES.find((s) => s.name === name)!.url;
const all = {
  [urlOf("base")]: base,
  [urlOf("community")]: community,
  [urlOf("splines")]: splines,
  [urlOf("github")]: noScan,
};

/** A `fetch` that answers from a table, and 404s for anything else. */
const fakeFetch = (bodies: Record<string, string | number>): typeof fetch =>
  ((input: RequestInfo | URL): Promise<Response> => {
    const url = String(input);
    const body = bodies[url];
    if (typeof body === "number") {
      return Promise.resolve(new Response("", { status: body, statusText: "Not Found" }));
    }
    if (body === undefined) return Promise.reject(new Error("unexpected url " + url));
    return Promise.resolve(new Response(body, { status: 200 }));
  }) as unknown as typeof fetch;

describe("the catalogs maiden writes", () => {
  it("writes all three, where maiden writes them", async () => {
    const vfs = new Vfs();
    await fetchAndStoreCatalogs(vfs, { fetchImpl: fakeFetch(all) });
    expect(vfs.readText(`${CATALOGS_DIR}/base.json`)).toBe(base);
    expect(vfs.readText(`${CATALOGS_DIR}/community.json`)).toBe(community);
    expect(vfs.readText(`${CATALOGS_DIR}/splines.json`)).toBe(splines);
    expect(CATALOGS_DIR).toBe("/home/we/dust/data/catalogs");
    expect(urlOf("splines")).toBe("https://splines.cc/catalog.json");
  });

  it("writes the bytes that arrived, not a re-serialisation of our shape", async () => {
    const vfs = new Vfs();
    await fetchAndStoreCatalogs(vfs, { fetchImpl: fakeFetch(all) });
    // `parseCatalog` keeps seven fields and `home_page` is not one of them.
    // A script reading these files must still find it.
    const onDisk = vfs.readText(`${CATALOGS_DIR}/community.json`) ?? "";
    expect(onDisk).toContain("home_page");
    expect(JSON.parse(onDisk).entries[0].home_page).toBe("https://example.invalid/zed");
  });

  it("carries on without the base catalogue, and says so", async () => {
    const vfs = new Vfs();
    const lines: string[] = [];
    const cat = await fetchAndStoreCatalogs(vfs, {
      log: (l) => lines.push(l),
      fetchImpl: fakeFetch({ ...all, [urlOf("base")]: 404 }),
    });
    expect(cat.entries.map((e) => e.name)).toEqual(["bitters", "carter's delay", "nullcast", "zed"]);
    expect(vfs.readText(`${CATALOGS_DIR}/community.json`)).toBe(community);
    expect(vfs.readText(`${CATALOGS_DIR}/base.json`)).toBeNull();
    expect(lines.some((l) => l.includes("base.json did not arrive") && l.includes("folio reads it"))).toBe(true);
  });

  it("carries on without splines.cc, as before it was added", async () => {
    const vfs = new Vfs();
    const lines: string[] = [];
    const cat = await fetchAndStoreCatalogs(vfs, {
      log: (l) => lines.push(l),
      fetchImpl: fakeFetch({ ...all, [urlOf("splines")]: 503 }),
    });
    expect(cat.entries.map((e) => e.name)).toEqual(["bitters", "carter's delay", "firstlight", "zed"]);
    expect(vfs.readText(`${CATALOGS_DIR}/splines.json`)).toBeNull();
    const said = lines.find((l) => l.includes("splines.json did not arrive"));
    expect(said).toBeDefined();
    // folio does not read that one, so nothing says it does.
    expect(said).not.toContain("folio");
  });

  it("opens on splines.cc alone when norns.community does not answer", async () => {
    const vfs = new Vfs();
    const cat = await fetchAndStoreCatalogs(vfs, { fetchImpl: fakeFetch({ ...all, [urlOf("community")]: 500 }) });
    expect(cat.entries.map((e) => e.name)).toEqual(["bitters", "carter-s-delay", "firstlight", "nullcast"]);
    expect(vfs.readText(`${CATALOGS_DIR}/community.json`)).toBeNull();
  });

  it("raises when neither list of scripts arrives, as the panel always did", async () => {
    const vfs = new Vfs();
    await expect(
      fetchAndStoreCatalogs(vfs, {
        fetchImpl: fakeFetch({ ...all, [urlOf("community")]: 500, [urlOf("splines")]: 404 }),
      }),
    ).rejects.toThrow(/500/);
  });

  it("will not write a reply that is not a catalogue", async () => {
    // A captive portal or a proxy answers 200 with HTML. Writing that would
    // leave folio parsing a login page.
    const vfs = new Vfs();
    const lines: string[] = [];
    await expect(
      fetchAndStoreCatalogs(vfs, {
        log: (l) => lines.push(l),
        fetchImpl: fakeFetch({
          [urlOf("base")]: "<html>sign in</html>",
          [urlOf("community")]: "{}",
          [urlOf("splines")]: "<html>sign in</html>",
        }),
      }),
    ).rejects.toThrow();
    expect(vfs.readText(`${CATALOGS_DIR}/base.json`)).toBeNull();
    expect(vfs.readText(`${CATALOGS_DIR}/splines.json`)).toBeNull();
  });

  it("does not rewrite bytes that are already there", async () => {
    const vfs = new Vfs();
    const f = fakeFetch(all);
    await fetchAndStoreCatalogs(vfs, { fetchImpl: f });
    // Stamped back to an hour the clock cannot produce twice, so "it was
    // not written again" is a fact and not a same-millisecond coincidence.
    vfs.setMtime(`${CATALOGS_DIR}/community.json`, 1);
    vfs.setMtime(`${CATALOGS_DIR}/splines.json`, 1);
    const lines: string[] = [];
    await fetchAndStoreCatalogs(vfs, { fetchImpl: f, log: (l) => lines.push(l) });
    expect(lines).toEqual([]);
    expect(vfs.mtimeOf(`${CATALOGS_DIR}/community.json`)).toBe(1);
    expect(vfs.mtimeOf(`${CATALOGS_DIR}/splines.json`)).toBe(1);
  });
});

describe("one list, each script once", () => {
  it("merges by name and by repository, and keeps the first catalogue's entry", async () => {
    const cat = await fetchAndStoreCatalogs(new Vfs(), { fetchImpl: fakeFetch(all) });
    expect(cat.entries.map((e) => e.name)).toEqual(["bitters", "carter's delay", "firstlight", "nullcast", "zed"]);
    const by = (n: string) => cat.entries.find((e) => e.name === n)!;
    // moved: norns.community's name and its link, splines.cc noted.
    expect(by("bitters").url).toBe("https://github.com/ryleelyman/bitters");
    expect(by("bitters").catalogs).toEqual(["community", "splines"]);
    // renamed to its folder: one entry, norns.community's name.
    expect(by("carter's delay").catalogs).toEqual(["community", "splines"]);
    expect(by("firstlight").catalogs).toEqual(["base"]);
    expect(by("nullcast").catalogs).toEqual(["splines"]);
    expect(by("nullcast").documentation).toBe("https://splines.cc/scripts/nullcast/");
    expect(by("zed").catalogs).toEqual(["community"]);
    expect(cat.date).toBe("2026-12-07T05:29:59.701Z");
  });

  it("says what the list is made of, with our own scripts as a fourth", async () => {
    const cat = await fetchAndStoreCatalogs(new Vfs(), { fetchImpl: fakeFetch(all) });
    expect(mergeSummary(cat.entries)).toBe("norns.community 3 · splines.cc +1 · base +1");
    const own = withOwn(cat, [
      { name: "poche", url: "https://github.com/pinktentacle/poche", author: "", description: "", tags: ["norns-js"], discussion: null, documentation: null },
    ]);
    expect(mergeSummary(own.entries)).toBe("norns.community 3 · splines.cc +1 · base +1 · norns-js +1");
  });

  it("compares repositories the way GitHub does", () => {
    expect(repoKey("https://github.com/W/Carters-Delay-Norns")).toBe("w/carters-delay-norns");
    expect(repoKey("https://github.com/w/carters-delay-norns.git")).toBe("w/carters-delay-norns");
    expect(repoKey("https://github.com/w/carters-delay-norns/")).toBe("w/carters-delay-norns");
    expect(repoKey("https://gitlab.com/x/y/")).toBe("https://gitlab.com/x/y");
  });

  it("lists a script once even when one catalogue names it twice", () => {
    const twice = parseCatalog({
      entries: [
        { project_name: "a", project_url: "https://github.com/o/a" },
        { project_name: "A", project_url: "https://github.com/o/a" },
      ],
    });
    expect(mergeCatalogs([{ name: "community", catalog: twice }]).entries).toHaveLength(1);
  });

  it("reads what the last fetch left on disk, merged the same way", async () => {
    const vfs = new Vfs();
    expect(keptCatalogs(vfs)).toBeNull();
    await fetchAndStoreCatalogs(vfs, { fetchImpl: fakeFetch(all) });
    const kept = keptCatalogs(vfs)!;
    expect(kept.entries.map((e) => e.name)).toEqual(["bitters", "carter's delay", "firstlight", "nullcast", "zed"]);
    // a file that is not a catalogue is left out, not fatal.
    vfs.write(`${CATALOGS_DIR}/splines.json`, "<html>");
    expect(keptCatalogs(vfs)!.entries.map((e) => e.name)).toEqual(["bitters", "carter's delay", "firstlight", "zed"]);
    // the four studies alone are not a list of scripts.
    const onlyBase = new Vfs();
    onlyBase.mkdir(CATALOGS_DIR);
    onlyBase.write(`${CATALOGS_DIR}/base.json`, base);
    expect(keptCatalogs(onlyBase)).toBeNull();
  });
});

describe("the scan of GitHub", () => {
  const scan = JSON.stringify({
    catalog_name: "github",
    date: "2026-12-08",
    entries: [
      // a script norns.community lists: only its stars and its picture are new.
      {
        project_name: "zed",
        project_url: "https://github.com/someone/zed",
        author: "someone",
        description: "the scan's words",
        tags: ["grid"],
        stars: 5,
        created: "2020-01-01",
        pushed: "2026-01-01",
        cover: "doc/zed.png",
      },
      // one no catalogue lists.
      {
        project_name: "alambicco",
        project_url: "https://github.com/u/alambicco",
        author: "u",
        description: "an alchemical synth voice",
        tags: ["grid"],
        stars: 1,
        created: "2026-07-29",
        pushed: "2026-07-29",
        cover: "doc/alambicco.png",
      },
      // one of ours: our list's entry wins.
      { project_name: "poche", project_url: "https://github.com/pinktentacle/poche", author: "pinktentacle", description: "scanned", tags: [] },
      // a picture path that leaves the repository is not a picture.
      { project_name: "sly", project_url: "https://github.com/x/sly", author: "x", description: "", tags: [], cover: "../../etc/x.png" },
    ],
  });
  const own: CatalogEntry[] = [
    { name: "poche", url: "https://github.com/pinktentacle/poche", author: "pinktentacle", description: "ours", tags: [OWN_TAG], discussion: null, documentation: null, cover: "https://raw.githubusercontent.com/pinktentacle/poche/HEAD/screenshots/playing.png" },
  ];

  it("is merged last: the curated lists and ours keep their names and words", async () => {
    const vfs = new Vfs();
    const cat = await fetchAndStoreCatalogs(vfs, { fetchImpl: fakeFetch({ ...all, [urlOf("github")]: scan }), own });
    const by = (n: string) => cat.entries.find((e) => e.name === n)!;
    expect(by("zed").description).toBe("a grid sequencer");
    expect(by("zed").catalogs).toEqual(["community", "github"]);
    // what the curated list had no answer for, the scan fills in.
    expect(by("zed").meta).toEqual({ stars: 5, created: "2020-01-01", pushed: "2026-01-01" });
    expect(by("zed").cover).toBe("https://raw.githubusercontent.com/someone/zed/HEAD/doc/zed.png");
    expect(by("poche").description).toBe("ours");
    expect(by("poche").cover).toContain("screenshots/playing.png");
    expect(by("poche").catalogs).toEqual([OWN_TAG, "github"]);
    expect(by("alambicco").catalogs).toEqual(["github"]);
    expect(by("alambicco").cover).toBe("https://raw.githubusercontent.com/u/alambicco/HEAD/doc/alambicco.png");
    expect(by("sly").cover).toBeUndefined();
    expect(mergeSummary(cat.entries)).toBe("norns.community 3 · splines.cc +1 · base +1 · norns-js +1 · GitHub +2");
    // written where maiden would write a fourth source, and kept the same way.
    expect(vfs.readText(`${CATALOGS_DIR}/github.json`)).toBe(scan);
    expect(keptCatalogs(vfs, own)!.entries.map((e) => e.name)).toEqual(cat.entries.map((e) => e.name));
  });

  it("is not needed: without it the store is what it was", async () => {
    const lines: string[] = [];
    const cat = await fetchAndStoreCatalogs(new Vfs(), {
      fetchImpl: fakeFetch({ ...all, [urlOf("github")]: 404 }),
      log: (l) => lines.push(l),
    });
    expect(cat.entries.map((e) => e.name)).toEqual(["bitters", "carter's delay", "firstlight", "nullcast", "zed"]);
    expect(lines.some((l) => l.includes("github.json did not arrive"))).toBe(true);
  });

  it("is yesterday's copy when today's does not arrive", async () => {
    const vfs = new Vfs();
    await fetchAndStoreCatalogs(vfs, { fetchImpl: fakeFetch({ ...all, [urlOf("github")]: scan }) });
    const cat = await fetchAndStoreCatalogs(vfs, { fetchImpl: fakeFetch({ ...all, [urlOf("github")]: 404, [urlOf("splines")]: 404 }) });
    const names = cat.entries.map((e) => e.name);
    expect(names).toContain("alambicco");
    expect(names).toContain("nullcast");
    expect(vfs.readText(`${CATALOGS_DIR}/github.json`)).toBe(scan);
  });

  it("is read from the list's repository", () => {
    expect(urlOf("github")).toBe("https://raw.githubusercontent.com/pinktentacle/norns-js-scripts/main/github.json");
  });
});

describe("the dates the store shows", () => {
  it("are each list's own, and none for norns.community's zero date", () => {
    const vfs = new Vfs();
    vfs.write(`${CATALOGS_DIR}/community.json`, JSON.stringify({ date: "0001-01-01T00:00:00Z", entries: [] }));
    vfs.write(`${CATALOGS_DIR}/github.json`, JSON.stringify({ date: "2026-12-08", entries: [] }));
    vfs.write(`${CATALOGS_DIR}/splines.json`, "<html>");
    expect([...catalogDates(vfs)]).toEqual([["github", "2026-12-08"]]);
  });
});
