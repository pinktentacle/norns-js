// the scan of GitHub for norns scripts, and the rules it reads a repository by.
//
// A search for "norns" finds the Norse fates too, and seamstress, iii and
// crow scripts are Lua as well: what decides is the code. These are the
// cases measured on real repositories (2026-12-08): alambicco has no topic
// and is found by its description; wrms defines its calls in the files it
// includes; nest is a library; warmreload is a mod.

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  bareName,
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
} from "../tools/norns-repo.mjs";
import { entryOf, oncePerName, scan, type Found, type SearchItem } from "../tools/scan-github.mjs";

const files = (...paths: Array<string | [string, number]>) =>
  paths.map((p) => (typeof p === "string" ? { path: p, size: 1000 } : { path: p[0], size: p[1] }));

const SCRIPT = `-- ALAMBICCO
-- alchemical synth voice
-- monome norns (+ optional grid)
--
-- E1 E2 E3  page dials
-- K2 K3     change page

engine.name = "Alambicco"
local g = grid.connect()
function init()
  params:add_control("level", "level")
end
function redraw()
  screen.clear()
  screen.update()
end
`;

describe("what a repository's Lua says it is", () => {
  it("a script: init and norns' own calls", () => {
    expect(verdict("alambicco.lua", SCRIPT).kind).toBe("script");
  });

  it("not norns: a crow script, a seamstress script, nothing", () => {
    expect(verdict("x.lua", "function init()\n  output[1].action = lfo()\nend").kind).toBeNull();
    const seamstress = "function init()\n screen.color(255,0,0)\n params:add_number('x','x',0,1,0)\nend\nfunction redraw() screen.refresh() end";
    expect(verdict("x.lua", seamstress).kind).toBeNull();
    expect(verdict(null, SCRIPT).kind).toBeNull();
    expect(verdict("x.lua", "").kind).toBeNull();
  });

  it("a script written for both platforms is still a norns script", () => {
    const both = `${SCRIPT}\nif seamstress then screen.color(1,1,1) end\nlocal p = _path.data`;
    expect(verdict("x.lua", both).kind).toBe("script");
  });

  it("a mod, and a library", () => {
    expect(verdict("lib/mod.lua", "local mod = require 'core/mods'\nmod.hook.register('script_pre_init', 'x', f)").kind).toBe("mod");
    // nest: norns' calls, and an `init` that is a field, not the script's.
    const nest = "nest_.init = function(self) end\nfunction nest_:redraw() screen.update() end\nparams:add_option('x','x',{})";
    expect(verdict("norns.lua", nest).kind).toBe("lib");
  });
});

describe("which file, which folder", () => {
  it("finds the file norns would load", () => {
    expect(mainLua("alambicco", files("alambicco.lua", "lib/scales.lua", "README.md")).main).toBe("alambicco.lua");
    expect(mainLua("norns-plonk", files("plonk.lua", "other.lua")).main).toBe("plonk.lua");
    expect(mainLua("x", files("only.lua")).main).toBe("only.lua");
    expect(mainLua("nest", files("arc.lua", "grid.lua"))).toEqual({ main: null, others: ["arc.lua", "grid.lua"] });
    expect(mainLua("warmreload", files("lib/mod.lua", "README.md")).main).toBe("lib/mod.lua");
    expect(mainLua("x", files("README.md")).main).toBeNull();
    expect(bareName("foo-norns")).toBe("foo");
  });

  it("follows the includes, under either spelling", () => {
    const src = "include('lib/a')\ninclude(\"wrms/lib/b\")\ninclude('lib/gone')";
    expect(includesOf(src, "wrms", files("lib/a.lua", "lib/b.lua"))).toEqual(["lib/a.lua", "lib/b.lua"]);
  });

  it("names the folder the script expects to live in", () => {
    expect(folderName("norns-plonk", "plonk.lua", "", files("plonk.lua"))).toBe("plonk");
    expect(folderName("repo", "x.lua", "include('other/lib/u')", files("x.lua", "lib/u.lua"))).toBe("other");
    expect(folderName("alambicco", "alambicco.lua", SCRIPT, files("alambicco.lua"))).toBe("alambicco");
  });
});

describe("the words and the picture", () => {
  it("the script's opening comment, without its title and its keys", () => {
    expect(headerWords(SCRIPT, "alambicco")).toBe("alchemical synth voice · monome norns (+ optional grid)");
  });

  it("the README's first paragraph of prose", () => {
    const readme = "# ALAMBICCO\n\n![shot](doc/a.png)\n\nAn alchemical synth voice for **monome norns**, with an\noptional [grid](https://monome.org).\n\n## Install\n";
    expect(readmeWords(readme)).toBe("An alchemical synth voice for monome norns, with an optional grid.");
    expect(readmeWords("# only a title\n")).toBe("");
  });

  it("the thread on lines", () => {
    expect(discussionIn("see https://llllllll.co/t/alambicco/12345.")).toBe("https://llllllll.co/t/alambicco/12345");
    expect(discussionIn("no thread")).toBe("");
  });

  it("the README's pictures that are the repository's own files", () => {
    const readme = [
      "![a](doc/a.png)",
      "![b](./img/b.gif?raw=true)",
      "![c](https://raw.githubusercontent.com/o/r/main/shots/c.png)",
      "![d](https://github.com/o/r/blob/main/d.jpg)",
      "![e](https://user-images.githubusercontent.com/1/e.png)",
      '<img src="f.webp" width="300">',
      "![g](../outside.png)",
    ].join("\n");
    expect(readmeImages(readme, "o", "r")).toEqual(["doc/a.png", "img/b.gif", "shots/c.png", "d.jpg", "f.webp"]);
  });

  it("chooses the README's first picture, then one named for it, then a screenshot", () => {
    const listing = files("doc/alambicco.png", "screens/main.png", "doc/pedal.jpg", ["big.png", 9_000_000]);
    expect(coverOf("alambicco", listing, ["doc/pedal.jpg"])).toBe("doc/pedal.jpg");
    expect(coverOf("alambicco", listing, [])).toBe("doc/alambicco.png");
    expect(coverOf("other", listing, [])).toBe("screens/main.png");
    expect(coverOf("other", files("logo.png"), [])).toBe("");
    // a picture the README names that is not in the repository, or too big,
    // is not one: the next rule answers.
    expect(coverOf("x", listing, ["missing.png", "big.png"])).toBe("screens/main.png");
  });

  it("tags in the catalogue's words, and from what the code plays with", () => {
    expect(tagsOf(["norns", "Sequencer", "granular-synthesis"], "", "script")).toEqual(["granulator", "sequencer"]);
    expect(tagsOf([], SCRIPT, "script")).toEqual(["grid"]);
    expect(tagsOf([], "midi.connect() crow.output[1].volts = 1", "mod")).toEqual(["crow", "midi", "mod"]);
  });
});

describe("the catalogue the scan writes", () => {
  const item: SearchItem = {
    full_name: "someone/alambicco",
    description: "",
    topics: ["synth"],
    stargazers_count: 3,
    created_at: "2026-07-29T12:25:23Z",
    pushed_at: "2026-07-29T12:29:09Z",
  };
  const found: Found = { kind: "script", folder: "alambicco", codeTags: ["grid"], header: "from the header", readme: "from the README", cover: "doc/alambicco.png", discussion: "" };

  it("is maiden's format, with the store's additions", () => {
    expect(entryOf(item, found)).toEqual({
      project_name: "alambicco",
      project_url: "https://github.com/someone/alambicco",
      author: "someone",
      description: "from the header",
      tags: ["grid", "synth"],
      stars: 3,
      created: "2026-07-29",
      pushed: "2026-07-29",
      cover: "doc/alambicco.png",
    });
    expect(entryOf({ ...item, description: "its own words" }, found).description).toBe("its own words");
  });

  it("names each script once: more stars, then older", () => {
    const a = entryOf({ ...item, full_name: "a/x", stargazers_count: 1 }, { ...found, folder: "x" });
    const b = entryOf({ ...item, full_name: "b/X", stargazers_count: 9 }, { ...found, folder: "X" });
    expect(oncePerName([a, b]).map((e) => e.author)).toEqual(["b"]);
  });
});

describe("a scan", () => {
  afterEach(() => vi.unstubAllGlobals());

  const repos: Record<string, { item: SearchItem; tree: string[]; raw: Record<string, string> }> = {
    "u/alambicco": {
      item: { full_name: "u/alambicco", description: "an alchemical synth voice for monome norns", topics: [], stargazers_count: 1, created_at: "2026-07-29T00:00:00Z", pushed_at: "2026-07-29T00:00:00Z", default_branch: "main", size: 10 },
      tree: ["alambicco.lua", "lib/scales.lua", "README.md", "doc/alambicco.png"],
      raw: { "alambicco.lua": SCRIPT, "README.md": "# A\n\nAn alchemical synth voice.\n" },
    },
    "v/norns-fates": {
      item: { full_name: "v/norns-fates", description: "the three norns of Norse myth", stargazers_count: 4, created_at: "2020-01-01T00:00:00Z", pushed_at: "2020-01-01T00:00:00Z", default_branch: "main", size: 10 },
      tree: ["index.js", "README.md"],
      raw: {},
    },
    "w/forked": {
      item: { full_name: "w/forked", description: "norns", fork: true, size: 10 },
      tree: [],
      raw: {},
    },
    "monome/norns": {
      item: { full_name: "monome/norns", description: "norns", size: 10 },
      tree: [],
      raw: {},
    },
  };

  const asked: string[] = [];
  const fake = (onlyFor?: string[]) =>
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      asked.push(url);
      const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200 });
      if (url.startsWith("https://api.github.com/search/repositories")) {
        const items = Object.values(repos)
          .map((r) => r.item)
          .filter((i) => onlyFor === undefined || onlyFor.includes(i.full_name));
        return json({ total_count: items.length, items: url.includes("topic%3Anorns&") || url.includes("in%3Adescription") ? items : [] });
      }
      const tree = /api\.github\.com\/repos\/([^/]+\/[^/]+)\/git\/trees/.exec(url);
      if (tree !== null) return json({ tree: repos[tree[1]!]!.tree.map((p) => ({ path: p, type: "blob", size: 2000 })) });
      const raw = /raw\.githubusercontent\.com\/([^/]+\/[^/]+)\/HEAD\/(.+)$/.exec(url);
      if (raw !== null) {
        const body = repos[raw[1]!]?.raw[decodeURIComponent(raw[2]!)];
        return body === undefined ? new Response("", { status: 404 }) : new Response(body, { status: 200 });
      }
      return new Response("", { status: 404 });
    });

  it("keeps the norns scripts, and leaves out the fates, the forks and norns itself", async () => {
    asked.length = 0;
    vi.stubGlobal("fetch", fake());
    const { entries, checked } = await scan({ log: () => {}, now: new Date("2026-12-08T00:00:00Z") });
    expect(entries.map((e) => e.project_name)).toEqual(["alambicco"]);
    expect(entries[0]!.cover).toBe("doc/alambicco.png");
    expect(checked["v/norns-fates"]!.kind).toBeNull();
    expect(checked["w/forked"]).toBeUndefined();
    expect(checked["monome/norns"]).toBeUndefined();
    expect(asked.some((u) => u.includes("monome/norns/git/trees"))).toBe(false);
  });

  it("does not read again what was not pushed to since", async () => {
    vi.stubGlobal("fetch", fake());
    const first = await scan({ log: () => {}, now: new Date("2026-12-08T00:00:00Z") });
    asked.length = 0;
    const second = await scan({ log: () => {}, previous: first.checked, now: new Date("2026-12-09T00:00:00Z") });
    expect(asked.some((u) => u.includes("/git/trees/"))).toBe(false);
    expect(second.entries).toEqual(first.entries);
  });

  it("keeps a script the search missed today, for a while", async () => {
    vi.stubGlobal("fetch", fake());
    const first = await scan({ log: () => {}, now: new Date("2026-12-08T00:00:00Z") });
    vi.stubGlobal("fetch", fake(["v/norns-fates"]));
    const soon = await scan({ log: () => {}, previous: first.checked, now: new Date("2026-12-10T00:00:00Z") });
    expect(soon.entries.map((e) => e.project_name)).toEqual(["alambicco"]);
    const late = await scan({ log: () => {}, previous: first.checked, now: new Date("2027-01-10T00:00:00Z") });
    expect(late.entries).toEqual([]);
  });
});
