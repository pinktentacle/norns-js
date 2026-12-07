// Types for `build-own-scripts.mjs`, which is a tool and stays JavaScript:
// tools/publish-own-scripts.ps1 runs it under plain node, with no build step.
// `test/own-scripts.test.ts` needs these to compile.

export interface OwnIndex {
  what: string;
  scripts: Array<{
    name: string;
    author: string;
    description: string;
    tags?: string[];
    repo: string;
    cover: string;
  }>;
}

/** `index.json` from the list as it is kept; throws on an entry the page could not use. */
export function ownIndex(list: unknown): OwnIndex;

/** The text of `index.json`, exactly as it is published. */
export function ownIndexText(list: unknown): string;
