// where a script in `code/` came from, and what it says about itself.
//
// A script installed from a catalogue is known by its catalogue entry. One
// installed from a URL — maiden's URL box, `;install`, a dependency — was
// only a folder: the store showed it with no picture, no words and no link,
// and the info sheet could not reach its repository. On a norns, `.git` in
// the folder answers "from where"; there is none here, and writing a fake
// one would break `git pull` on a norns the folder is copied to.
//
// SO EVERY INSTALL WRITES ONE LINE, in `~/dust/data/norns-js/origins.json`:
// the repository, the commit, the day, and the path of its picture, which is
// often in a folder the install does not fetch (`doc/`, `screenshots/`) and
// is shown from the repository instead.
//
// AND A FOLDER WITH NO LINE — installed before this, copied by hand, brought
// in with a dust import — says what it can itself: its README usually
// names its repository (`;install https://github.com/…` is how a README
// tells you to install it), its first paragraph is a description, and the
// comment at the top of its script is the one norns shows in SELECT.
//
// The rules for the picture and the words are the scan's own
// (tools/norns-repo.mjs): a script found on GitHub and the same script
// installed from its URL look the same.

import type { Vfs } from "../fs/vfs.js";
import { coverOf, headerWords, readmeImages, readmeWords, type RepoFile } from "../../tools/norns-repo.mjs";
import { coverUrl, type CatalogEntry } from "./catalog.js";
import { readmeName } from "./script-info.js";

export const DUST = "/home/we/dust";
const ORIGINS = "data/norns-js/origins.json";

export interface Origin {
  /** `https://github.com/<owner>/<repo>`. */
  readonly url: string;
  readonly commit?: string;
  /** The day it was installed. */
  readonly installed: string;
  /** Its picture's path in the repository, when it has one. */
  readonly cover?: string;
}

const originsPath = (dust: string): string => `${dust}/${ORIGINS}`;

function readAll(vfs: Vfs, dust: string): Record<string, Origin> {
  const text = vfs.readText(originsPath(dust));
  if (text === null) return {};
  try {
    const root = JSON.parse(text) as { scripts?: unknown };
    const scripts = root.scripts;
    if (scripts === null || typeof scripts !== "object" || Array.isArray(scripts)) return {};
    const out: Record<string, Origin> = {};
    for (const [name, v] of Object.entries(scripts as Record<string, unknown>)) {
      const o = (v ?? {}) as Record<string, unknown>;
      if (typeof o["url"] !== "string" || !/^https:\/\/github\.com\/[^/]+\/[^/]+$/.test(o["url"])) continue;
      out[name] = {
        url: o["url"],
        installed: typeof o["installed"] === "string" ? o["installed"] : "",
        ...(typeof o["commit"] === "string" ? { commit: o["commit"] } : {}),
        ...(typeof o["cover"] === "string" && o["cover"] !== "" ? { cover: o["cover"] } : {}),
      };
    }
    return out;
  } catch {
    return {};
  }
}

function writeAll(vfs: Vfs, dust: string, all: Record<string, Origin>): void {
  const sorted = Object.fromEntries(Object.entries(all).sort(([a], [b]) => a.localeCompare(b)));
  vfs.mkdir(`${dust}/data/norns-js`);
  vfs.write(
    originsPath(dust),
    `${JSON.stringify({ what: "where each script in code/ was installed from, written by norns-js", scripts: sorted }, null, 1)}\n`,
  );
}

/** Where `name` was installed from, or null. Case is ignored, as the store ignores it. */
export function originOf(vfs: Vfs, name: string, dust = DUST): Origin | null {
  const all = readAll(vfs, dust);
  const key = Object.keys(all).find((k) => k.toLowerCase() === name.toLowerCase());
  return key === undefined ? null : all[key]!;
}

export function recordOrigin(vfs: Vfs, name: string, origin: Origin, dust = DUST): void {
  const all = readAll(vfs, dust);
  for (const k of Object.keys(all)) if (k.toLowerCase() === name.toLowerCase()) delete all[k];
  all[name] = origin;
  writeAll(vfs, dust, all);
}

export function forgetOrigin(vfs: Vfs, name: string, dust = DUST): void {
  const all = readAll(vfs, dust);
  const keys = Object.keys(all).filter((k) => k.toLowerCase() === name.toLowerCase());
  if (keys.length === 0) return;
  for (const k of keys) delete all[k];
  writeAll(vfs, dust, all);
}

/**
 * The picture of a repository just installed, from its WHOLE listing — the
 * install leaves `doc/` behind, and that is where alambicco keeps its — and
 * the README it brought.
 */
export function installedCover(
  name: string,
  owner: string,
  repo: string,
  files: readonly RepoFile[],
  readme: string | null,
): string {
  return coverOf(name, files, readme === null ? [] : readmeImages(readme, owner, repo));
}

/**
 * The repository a README names for itself: a GitHub link whose repository
 * is called what the folder is called (`;install https://github.com/o/name`),
 * with or without "norns" around it.
 */
export function repoInReadme(readme: string, name: string): string | null {
  const want = name.toLowerCase();
  for (const m of readme.matchAll(/https?:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/g)) {
    const repo = m[2]!.replace(/\.git$/i, "");
    const bare = repo.toLowerCase().replace(/^norns[-_]|[-_]norns$/g, "");
    if (repo.toLowerCase() === want || bare === want) return `https://github.com/${m[1]}/${repo}`;
  }
  return null;
}

/** The script norns would load from a folder: `<name>.lua`, else the first at its root. */
function mainSource(vfs: Vfs, dir: string, name: string): string | null {
  const files = vfs.list(dir).filter((e) => !e.isDir && /\.lua$/i.test(e.name));
  const main = files.find((e) => e.name.toLowerCase() === `${name.toLowerCase()}.lua`) ?? files.sort((a, b) => a.name.localeCompare(b.name))[0];
  return main === undefined ? null : vfs.readText(`${dir}/${main.name}`);
}

/**
 * A folder in `code/` that no catalogue lists, as the store shows it: where
 * it came from, what it says it is, its picture. `catalogs` is ["local"].
 */
export function localDetails(vfs: Vfs, name: string, dust = DUST): CatalogEntry {
  const dir = `${dust}/code/${name}`;
  const origin = originOf(vfs, name, dust);
  const readmeFile = readmeName(vfs.list(dir).filter((e) => !e.isDir).map((e) => e.name));
  const readme = readmeFile === null ? null : vfs.readText(`${dir}/${readmeFile}`);
  const url = origin?.url ?? (readme === null ? null : repoInReadme(readme, name)) ?? "";
  const source = mainSource(vfs, dir, name);
  const description =
    (readme === null ? "" : readmeWords(readme)) || (source === null ? "" : headerWords(source, name)) || "in your code folder; not in a catalogue";
  const owner = /^https:\/\/github\.com\/([^/]+)\//.exec(url)?.[1] ?? "";
  const cover = origin?.cover === undefined || url === "" ? null : coverUrl(url, origin.cover);
  return {
    name,
    url,
    author: owner,
    description,
    tags: [],
    discussion: null,
    documentation: null,
    catalogs: ["local"],
    ...(cover === null ? {} : { cover }),
  };
}
