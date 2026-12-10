// Types for `scan-github.mjs`, which stays JavaScript: it runs under plain
// node in a GitHub Action. `test/scan-github.test.ts` needs these to compile.

import type { Kind } from "./norns-repo.mjs";

export const QUERIES: readonly string[];
export const NOT_SCRIPTS: ReadonlySet<string>;

/** A repository as GitHub's search returns it, the fields read here. */
export interface SearchItem {
  full_name: string;
  name?: string;
  description?: string | null;
  topics?: string[];
  stargazers_count?: number;
  created_at?: string;
  pushed_at?: string;
  default_branch?: string;
  fork?: boolean;
  size?: number;
}

/** What reading a repository found, as `--checked` keeps it. */
export interface Found {
  pushed?: string;
  kind: Kind | null;
  folder?: string;
  codeTags?: string[];
  header?: string;
  readme?: string;
  discussion?: string;
  cover?: string;
  seen?: string;
  item?: SearchItem;
}

/** One entry of the catalogue, in maiden's format and the store's additions. */
export interface ScanEntry {
  project_name: string;
  project_url: string;
  author: string;
  description: string;
  tags: string[];
  stars: number;
  created: string;
  pushed: string;
  discussion_url?: string;
  cover?: string;
}

export function entryOf(item: SearchItem, found: Found): ScanEntry;
export function oncePerName(entries: readonly ScanEntry[]): ScanEntry[];
export function catalogText(entries: readonly ScanEntry[], date: string): string;

export function readRepo(
  item: SearchItem,
  gh: { api: (url: string) => Promise<unknown>; raw: (full: string, path: string) => Promise<string | null> },
): Promise<Found>;

export function scan(opts: {
  token?: string;
  maxMinutes?: number;
  previous?: Record<string, Found>;
  only?: string | null;
  log?: (line: string) => void;
  parallel?: number;
  now?: Date;
}): Promise<{ entries: ScanEntry[]; checked: Record<string, Found> }>;
