#!/usr/bin/env node
// the list of the scripts made for norns-js, as the script store reads it.
//
//   node tools/build-own-scripts.mjs                 check the list, name what it holds
//   node tools/build-own-scripts.mjs --index <file>  write it, as index.json, to <file>
//
// tools/own-scripts.json is the list as it is kept; this turns it into
// `index.json`, which tools/publish-own-scripts.ps1 publishes in
// pinktentacle/norns-js-scripts and the page reads from there
// (src/community/own-scripts.ts). Each entry names the script's own
// repository (`repo`, else github.com/<author>/<name>) and its cover, a
// screenshot in that repository. No script file is copied anywhere: the
// store installs each one from its repository.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const GITHUB_REPO = /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/?$/;
const SAFE_PATH = /^[A-Za-z0-9_./-]+$/;

/**
 * `index.json` from the list as it is kept. Throws, naming the entry, on
 * anything the page would drop or could not install.
 */
export function ownIndex(list) {
  const author = typeof list?.author === "string" ? list.author.trim() : "";
  if (author === "") throw new Error("tools/own-scripts.json names no author");
  const scripts = Array.isArray(list.scripts) ? list.scripts : [];
  if (scripts.length === 0) throw new Error("tools/own-scripts.json names no script");
  const index = { what: "Written by tools/build-own-scripts.mjs; read by src/community/own-scripts.ts.", scripts: [] };
  const seen = new Set();
  for (const s of scripts) {
    const name = typeof s?.name === "string" ? s.name : "";
    if (!/^[a-z0-9_-]+$/i.test(name)) throw new Error(`a script with no usable name: ${JSON.stringify(s)}`);
    if (seen.has(name.toLowerCase())) throw new Error(`${name} is listed twice`);
    seen.add(name.toLowerCase());
    if (typeof s.description !== "string" || s.description.trim() === "") throw new Error(`${name} has no description`);
    if (s.tags !== undefined && !(Array.isArray(s.tags) && s.tags.every((t) => typeof t === "string"))) {
      throw new Error(`${name}: tags must be a list of words`);
    }
    const cover = typeof s.cover === "string" ? s.cover : "";
    if (cover === "" || !SAFE_PATH.test(cover) || cover.split("/").includes("..")) {
      throw new Error(`${name} has no cover the page would show (a screenshot path in its repository)`);
    }
    const repo = s.repo ?? `https://github.com/${author}/${name}`;
    if (!GITHUB_REPO.test(repo)) throw new Error(`${name}: ${repo} is not a GitHub repository`);
    index.scripts.push({ name, author, description: s.description, tags: s.tags, repo, cover });
  }
  return index;
}

/** The text of `index.json`, exactly as it is published. */
export function ownIndexText(list) {
  return `${JSON.stringify(ownIndex(list), null, 2)}\n`;
}

if (resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1] ?? "")) {
  const list = JSON.parse(readFileSync(join(ROOT, "tools", "own-scripts.json"), "utf8"));
  let text;
  try {
    text = ownIndexText(list);
  } catch (e) {
    console.error(`build-own-scripts: ${e.message}`);
    process.exit(1);
  }
  const at = process.argv.indexOf("--index");
  if (at !== -1) {
    const out = process.argv[at + 1];
    if (out === undefined || out.startsWith("--")) {
      console.error("build-own-scripts: --index needs a file to write");
      process.exit(1);
    }
    writeFileSync(out, text);
    console.log(`build-own-scripts: ${list.scripts.length} script(s) written to ${out}`);
  } else {
    for (const s of ownIndex(list).scripts) console.log(`${s.name.padEnd(12)} ${s.repo}`);
    console.log(`build-own-scripts: ${list.scripts.length} script(s), the list is well formed`);
  }
}
