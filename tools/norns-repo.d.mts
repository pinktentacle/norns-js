// Types for `norns-repo.mjs`, which stays JavaScript: the scan runs it under
// plain node in a GitHub Action. The page and the tests need these to compile.

export interface RepoFile {
  path: string;
  size: number;
}

export type Kind = "script" | "mod" | "lib";

/** What a repository's Lua says it is; null kind when it is not norns. */
export function verdict(main: string | null, text: string): { kind: Kind | null; calls: number };

/** `norns-foo`, `foo-norns`, `norns_foo` → `foo`; else the name. */
export function bareName(repo: string): string;

/** The file norns would load; `others` when several are at the root and none is named for it. */
export function mainLua(repo: string, files: readonly RepoFile[]): { main: string | null; others: string[] };

/** The files a script's `include`s name, as paths in its repository. */
export function includesOf(source: string, folder: string, files: readonly RepoFile[]): string[];

/** The folder a script expects to be installed in. */
export function folderName(repo: string, main: string | null, source: string, files: readonly RepoFile[]): string;

/** The lines at the top of a script, title and manual dropped, as one line. */
export function headerWords(source: string, name: string): string;

/** The README's first paragraph of prose, as plain text. */
export function readmeWords(text: string): string;

/** The first lines thread a README links, or "". */
export function discussionIn(text: string): string;

/** README pictures that are files of this repository, as paths, in order. */
export function readmeImages(text: string, owner: string, repo: string): string[];

/** The picture for the store, as a path in the repository, or "". */
export function coverOf(name: string, files: readonly RepoFile[], readmePics: readonly string[]): string;

/** Topics in a catalogue's words, and what the code shows it plays with. */
export function tagsOf(topics: readonly string[], text: string, kind: Kind | null): string[];
