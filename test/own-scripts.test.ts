// the scripts made for norns-js: a published list the store reads, each
// script installed from its own repository.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Catalog } from "../src/community/catalog.js";
import { createOwnScripts, OWN_LIST, OWN_TAG, ownPage, parseOwnList, withOwn } from "../src/community/own-scripts.js";
import { ownIndex, ownIndexText } from "../tools/build-own-scripts.mjs";

const LIST = "https://raw.githubusercontent.com/pinktentacle/norns-js-scripts/main/index.json";
const listed = (...names: string[]): unknown => ({
  scripts: names.map((name) => ({
    name,
    description: name,
    repo: `https://github.com/pinktentacle/${name}`,
    cover: "screenshots/playing.png",
  })),
});

describe("own scripts: the list", () => {
  it("is read from its own repository", () => {
    expect(OWN_LIST).toBe(LIST);
  });

  it("reads each script's repository and cover from the list, and checks what it names", () => {
    const got = parseOwnList({
      scripts: [
        { name: "poche", repo: "https://github.com/pinktentacle/poche", cover: "screenshots/playing.png", tags: ["drums"] },
        { name: "away", repo: "https://example.com/x/away" },
        { name: "bad cover", repo: "https://github.com/a/b", cover: "../../x.png" },
        { name: "nocover", repo: "https://github.com/a/nocover/", cover: "../x.png" },
      ],
    });
    expect(got.map((e) => e.name)).toEqual(["poche", "nocover"]);
    expect(got[0]!.url).toBe("https://github.com/pinktentacle/poche");
    expect(got[0]!.cover).toBe("https://raw.githubusercontent.com/pinktentacle/poche/HEAD/screenshots/playing.png");
    expect(got[0]!.tags).toEqual(["drums", OWN_TAG]);
    expect(got[1]!.url).toBe("https://github.com/a/nocover");
    expect(got[1]!.cover).toBeUndefined();
  });

  it("reads a broken list as empty", () => {
    expect(parseOwnList({ scripts: [{ name: "" }, { name: "../up", repo: "https://github.com/a/b" }, null] })).toEqual([]);
    expect(parseOwnList(null)).toEqual([]);
    expect(parseOwnList({ scripts: "no" })).toEqual([]);
  });

  it("joins the catalogue, sorted, and gives way to a catalogue entry of the same name", () => {
    const catalog: Catalog = {
      name: "community",
      date: null,
      entries: [
        { name: "awake", url: "https://github.com/tehn/awake", author: "tehn", description: "", tags: [], discussion: null, documentation: null },
        { name: "remous", url: "https://github.com/x/remous", author: "x", description: "", tags: [], discussion: null, documentation: null },
      ],
    };
    const own = parseOwnList(listed("poche", "Remous", "zz"));
    const merged = withOwn(catalog, own);
    expect(merged.entries.map((e) => e.name)).toEqual(["awake", "poche", "remous", "zz"]);
    expect(merged.entries.find((e) => e.name === "remous")!.author).toBe("x");
    // the other remous is somebody else's: no shelf, not ours.
    expect(merged.entries.find((e) => e.name === "remous")!.catalogs).toBeUndefined();
    expect(merged.entries.find((e) => e.name === "poche")!.catalogs).toEqual([OWN_TAG]);
    expect(withOwn(catalog, [])).toBe(catalog);
  });

  it("marks one a catalogue already lists, from the same repository, and does not add it twice", () => {
    const catalog: Catalog = {
      name: "community",
      date: null,
      entries: [
        { name: "poche", url: "https://github.com/PinkTentacle/poche.git", author: "pt", description: "d", tags: ["drums"], discussion: null, documentation: null, catalogs: ["community", "splines"] },
      ],
    };
    const merged = withOwn(catalog, parseOwnList(listed("poche", "zz")));
    expect(merged.entries.map((e) => e.name)).toEqual(["poche", "zz"]);
    const poche = merged.entries[0]!;
    expect(poche.author).toBe("pt");
    expect(poche.tags).toEqual(["drums", OWN_TAG]);
    expect(poche.catalogs).toEqual(["community", "splines", OWN_TAG]);
  });

  it("links a listed script to its repository", () => {
    expect(ownPage("https://github.com/pinktentacle/poche")).toBe("https://github.com/pinktentacle/poche");
    expect(ownPage("https://github.com/pinktentacle/poche/")).toBe("https://github.com/pinktentacle/poche");
  });
});

describe("own scripts: fetched once, kept, asked again after a failure", () => {
  it("is asked for once and kept for the store's first draw", async () => {
    let calls = 0;
    const own = createOwnScripts({
      remote: LIST,
      fetchJson: async (url) => {
        calls++;
        expect(url).toBe(LIST);
        return listed("poche", "nouveau");
      },
    });
    expect(own.last()).toEqual([]);
    expect((await own.load()).map((e) => e.name)).toEqual(["poche", "nouveau"]);
    expect(own.last().map((e) => e.name)).toEqual(["poche", "nouveau"]);
    await own.load();
    expect(calls).toBe(1);
  });

  it("is empty when the list does not arrive, says so once, and asks again next time", async () => {
    const logs: string[] = [];
    let up = false;
    let calls = 0;
    const own = createOwnScripts({
      remote: LIST,
      log: (l) => logs.push(l),
      timeoutMs: 20,
      fetchJson: async () => {
        calls++;
        if (!up) return new Promise(() => {}); // never answers
        return listed("poche");
      },
    });
    expect(await own.load()).toEqual([]);
    expect(await own.load()).toEqual([]);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatch(/could not be read \(no answer\)/);
    up = true;
    expect((await own.load()).map((e) => e.name)).toEqual(["poche"]);
    expect(calls).toBe(3);
    expect(logs).toHaveLength(1);
  });

  it("says why when the list is refused", async () => {
    const logs: string[] = [];
    const own = createOwnScripts({ remote: LIST, log: (l) => logs.push(l), fetchJson: async () => Promise.reject(new Error("404")) });
    expect(await own.load()).toEqual([]);
    expect(logs).toEqual(["scripts: the list of scripts made for norns-js could not be read (404)"]);
  });
});

describe("own scripts: the list this repository publishes", () => {
  const kept = JSON.parse(readFileSync(join(__dirname, "..", "tools", "own-scripts.json"), "utf8")) as unknown;

  it("names every script's repository and a cover the page shows", () => {
    const index = ownIndex(kept);
    const list = parseOwnList(JSON.parse(ownIndexText(kept)));
    expect(list.map((e) => e.name)).toEqual(index.scripts.map((s) => s.name));
    for (const e of list) {
      expect(e.url).toBe(`https://github.com/pinktentacle/${e.name}`);
      expect(e.cover).toMatch(/^https:\/\/raw\.githubusercontent\.com\/pinktentacle\/[a-z0-9_-]+\/HEAD\/screenshots\/[\w.-]+\.png$/);
    }
  });

  it("refuses an entry the page would drop", () => {
    const base = { author: "pinktentacle", scripts: [{ name: "poche", description: "d", cover: "screenshots/a.png" }] };
    expect(ownIndex(base).scripts[0]!.repo).toBe("https://github.com/pinktentacle/poche");
    expect(() => ownIndex({ ...base, scripts: [{ name: "poche", description: "d" }] })).toThrow(/no cover/);
    expect(() => ownIndex({ ...base, scripts: [{ name: "poche", description: "d", cover: "../a.png" }] })).toThrow(/no cover/);
    expect(() => ownIndex({ ...base, scripts: [{ name: "po che", description: "d", cover: "a.png" }] })).toThrow(/no usable name/);
    expect(() => ownIndex({ ...base, scripts: [{ name: "poche", description: "d", cover: "a.png", repo: "https://example.com/a/b" }] })).toThrow(/not a GitHub/);
    expect(() => ownIndex({ ...base, scripts: [...base.scripts, ...base.scripts] })).toThrow(/twice/);
    expect(() => ownIndex({ scripts: base.scripts })).toThrow(/no author/);
  });
});
