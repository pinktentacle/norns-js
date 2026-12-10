// where a script in `code/` came from, and what a folder no list has says
// about itself.
//
// Reported on 2026-12-08: alambicco, installed by its URL, was in the
// library with no picture, no words and no link. Its README says how to
// install it (`;install https://github.com/…/alambicco`), its first
// paragraph says what it is, and its picture is `doc/alambicco.png` — in a
// folder the install leaves behind.

import { describe, expect, it } from "vitest";
import { installFromRepo } from "../src/community/install.js";
import { forgetOrigin, localDetails, originOf, recordOrigin, repoInReadme } from "../src/community/origins.js";
import { Vfs } from "../src/fs/vfs.js";
import { withLocals, browse, fromShownSource, onlyFromGithub, sourceCounts } from "../src/ui/scripts-model.js";
import type { CatalogEntry } from "../src/community/catalog.js";

const README = `# ALAMBICCO

An alchemical synth voice for **monome norns**, with an optional **grid**.

## Install

\`\`\`
;install https://github.com/unluogomoderatamentesicuro/alambicco
\`\`\`
`;

const LUA = "-- ALAMBICCO\n-- alchemical synth voice\n\nfunction init() end\n";

const enc = (t: string): Uint8Array => new TextEncoder().encode(t);

describe("an install remembers where it came from", () => {
  it("writes the repository, the commit's day and the picture the install did not fetch", async () => {
    const vfs = new Vfs();
    const listing = {
      files: [
        { name: "/alambicco.lua", size: LUA.length },
        { name: "/README.md", size: README.length },
        { name: "/doc/alambicco.png", size: 68453 },
        { name: "/doc/ALAMBICCO_manual.pdf", size: 55415 },
      ],
    };
    await installFromRepo(
      vfs,
      { owner: "unluogomoderatamentesicuro", repo: "alambicco" },
      {
        fetchJson: async () => listing,
        fetchBytes: async (url) => enc(url.endsWith("README.md") ? README : LUA),
      },
    );
    expect(vfs.read("/home/we/dust/code/alambicco/doc/alambicco.png")).toBeNull();
    const o = originOf(vfs, "alambicco")!;
    expect(o.url).toBe("https://github.com/unluogomoderatamentesicuro/alambicco");
    expect(o.cover).toBe("doc/alambicco.png");
    expect(o.installed).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const e = localDetails(vfs, "alambicco");
    expect(e.url).toBe("https://github.com/unluogomoderatamentesicuro/alambicco");
    expect(e.author).toBe("unluogomoderatamentesicuro");
    expect(e.description).toBe("An alchemical synth voice for monome norns, with an optional grid.");
    expect(e.cover).toBe("https://raw.githubusercontent.com/unluogomoderatamentesicuro/alambicco/HEAD/doc/alambicco.png");
    expect(e.catalogs).toEqual(["local"]);
  });

  it("is forgotten with the script, and case does not make two of it", () => {
    const vfs = new Vfs();
    recordOrigin(vfs, "Foo", { url: "https://github.com/o/foo", installed: "2026-12-08" });
    recordOrigin(vfs, "foo", { url: "https://github.com/o/foo", installed: "2026-12-09" });
    expect(originOf(vfs, "FOO")!.installed).toBe("2026-12-09");
    forgetOrigin(vfs, "foo");
    expect(originOf(vfs, "foo")).toBeNull();
  });

  it("ignores a file it cannot read, and a line that is not a GitHub repository", () => {
    const vfs = new Vfs();
    vfs.mkdir("/home/we/dust/data/norns-js");
    vfs.write("/home/we/dust/data/norns-js/origins.json", "not json");
    expect(originOf(vfs, "x")).toBeNull();
    vfs.write("/home/we/dust/data/norns-js/origins.json", JSON.stringify({ scripts: { x: { url: "javascript:alert(1)" } } }));
    expect(originOf(vfs, "x")).toBeNull();
  });
});

describe("a folder with no line says what it can", () => {
  const folder = (files: Record<string, string>): Vfs => {
    const vfs = new Vfs();
    for (const [p, t] of Object.entries(files)) {
      vfs.mkdir(`/home/we/dust/code/${p.split("/").slice(0, -1).join("/")}`);
      vfs.write(`/home/we/dust/code/${p}`, t);
    }
    return vfs;
  };

  it("finds its repository in its README", () => {
    const e = localDetails(folder({ "alambicco/alambicco.lua": LUA, "alambicco/README.md": README }), "alambicco");
    expect(e.url).toBe("https://github.com/unluogomoderatamentesicuro/alambicco");
    expect(e.description).toContain("alchemical synth voice");
    // the picture's path is only known from a listing: none here.
    expect(e.cover).toBeUndefined();
    expect(repoInReadme("see https://github.com/someone/norns-plonk.git", "plonk")).toBe("https://github.com/someone/norns-plonk");
    expect(repoInReadme("uses https://github.com/monome/norns", "plonk")).toBeNull();
  });

  it("says what its script's opening comment says, with no README", () => {
    const e = localDetails(folder({ "sketch/sketch.lua": "-- sketch\n-- a thing I am writing\n\nfunction init() end" }), "sketch");
    expect(e.url).toBe("");
    expect(e.description).toBe("a thing I am writing");
  });

  it("and says that it says nothing, with neither", () => {
    expect(localDetails(folder({ "bare/x.lua": "print(1)" }), "bare").description).toBe("in your code folder; not in a catalogue");
  });
});

describe("the sources a store shows", () => {
  const e = (name: string, catalogs: string[]): CatalogEntry => ({
    name,
    url: `https://github.com/o/${name}`,
    author: "o",
    description: "",
    tags: [],
    discussion: null,
    documentation: null,
    catalogs,
  });
  const list = [e("awake", ["community", "splines", "github"]), e("alambicco", ["github"]), e("poche", ["norns-js"])];

  it("hides what only a switched-off source lists", () => {
    const hidden = new Set(["github"]);
    expect(list.filter((x) => fromShownSource(x, hidden)).map((x) => x.name)).toEqual(["awake", "poche"]);
    const q = { text: "", tags: [], match: "all" as const, hidden };
    expect(browse(list, q, new Set()).map((x) => x.name)).toEqual(["awake", "poche"]);
    expect(browse(list, { ...q, hidden: new Set() }, new Set())).toHaveLength(3);
  });

  it("marks what only the scan of GitHub knows, and counts each source", () => {
    expect(list.filter(onlyFromGithub).map((x) => x.name)).toEqual(["alambicco"]);
    const all = withLocals(list, ["mine"], (n) => e(n, ["local"]));
    expect(Object.fromEntries(sourceCounts(all))).toEqual({ community: 1, splines: 1, github: 2, "norns-js": 1, local: 1 });
  });
});
