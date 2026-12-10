// what a GitHub repository holding a norns script says about itself.
//
// Read by tools/scan-github.mjs, which decides from these which
// repositories are norns scripts and what the store shows for them, and by
// the page itself (src/community/origins.ts), which uses the same rules for
// a script installed from a URL: its picture, its description. No import:
// the scan runs under plain node in a GitHub Action, and the page bundles
// this file as it is.

const IMAGE = /\.(png|jpe?g|gif|webp)$/i;
const MAX_COVER = 1536 * 1024;

/** norns' own API: each one that appears counts once. */
const NORNS_CALLS = [
  /\bfunction\s+redraw\s*\(/,
  /\bfunction\s+key\s*\(/,
  /\bfunction\s+enc\s*\(/,
  /\bscreen\.(update|move|text|level|clear|rect|line|stroke|fill|font_size|font_face|circle|pixel|display_png)\b/,
  /\bparams:add/,
  /\bengine\.name\s*=/,
  /\bsoftcut\./,
  /\bgrid\.connect\b/,
  /\barc\.connect\b/,
  /\bmidi\.connect\b/,
  /\bclock\.(run|sync|sleep)\b/,
  /\bmetro\.init\b/,
  /\b_path\.(code|data|audio|dust)\b/,
  /\bnorns\.(state|script|enc|system)\b/,
];

/** Calls that only another platform has. */
const OTHER_PLATFORM = [/\bseamstress\b/, /\bscreen\.color\s*\(/, /\bscreen\.set_size\b/, /\bgrid_led\s*\(/, /\bevent\.grid\b/];

/** `function init(` or `init = function`, and not `nest_.init = function`. */
const HAS_INIT = /\bfunction\s+init\s*\(|(?<![.:\w])init\s*=\s*function\b/;
const MOD_HOOK = /\bmods?\.hook\b/;

/**
 * What a repository's Lua says it is.
 *
 * `script`: init, and at least two of norns' calls, in the main file and
 * the files it includes. `mod`: lib/mod.lua hooking the mod system. `lib`:
 * two calls and no init — a library scripts include (nest, lim). Null: not
 * a norns script.
 */
export function verdict(main, text) {
  if (main === null || text === "") return { kind: null, calls: 0 };
  const calls = NORNS_CALLS.filter((re) => re.test(text)).length;
  const other = OTHER_PLATFORM.some((re) => re.test(text));
  if (main === "lib/mod.lua" && MOD_HOOK.test(text)) return { kind: "mod", calls };
  // A script for both platforms has norns' paths or state in it.
  if (other && !/\b_path\.|\bnorns\.|\bsoftcut\.|\bengine\.name\b/.test(text)) return { kind: null, calls };
  const init = HAS_INIT.test(text);
  if (calls < 2) return { kind: null, calls };
  return { kind: init ? "script" : "lib", calls };
  return { kind: null, calls };
}

/** `norns-foo`, `foo-norns`, `norns_foo` → `foo`; else the name. */
export function bareName(repo) {
  const m = /^norns[-_](.+)$/i.exec(repo) ?? /^(.+?)[-_]norns$/i.exec(repo);
  return m === null ? repo : m[1];
}

/** The file norns would load: `<name>.lua`, then the only one, then a mod. */
export function mainLua(repo, files) {
  const root = files.filter((f) => !f.path.includes("/") && /\.lua$/i.test(f.path)).map((f) => f.path);
  for (const want of [repo, bareName(repo)]) {
    const hit = root.find((p) => p.toLowerCase() === `${want.toLowerCase()}.lua`);
    if (hit !== undefined) return { main: hit, others: [] };
  }
  if (root.length === 1) return { main: root[0], others: [] };
  if (root.length > 1) return { main: null, others: [...root].sort() };
  if (files.some((f) => f.path === "lib/mod.lua")) return { main: "lib/mod.lua", others: [] };
  return { main: null, others: [] };
}

/**
 * The files a script's `include`s name, as paths in its repository:
 * `include('lib/x')` and `include('<name>/lib/x')` are both `lib/x.lua`.
 */
export function includesOf(source, folder, files) {
  const have = new Set(files.map((f) => f.path));
  const out = [];
  for (const m of source.matchAll(/\binclude\s*\(?\s*["']([^"']+)["']/g)) {
    let p = m[1].replace(/^\.?\//, "");
    if (p.toLowerCase().startsWith(`${folder.toLowerCase()}/`)) p = p.slice(folder.length + 1);
    const file = p.endsWith(".lua") ? p : `${p}.lua`;
    if (have.has(file) && !out.includes(file)) out.push(file);
  }
  return out;
}

/**
 * The folder a script expects to be installed in: its includes say so
 * when they name it (`include('foo/lib/x')` in a repository called
 * `norns-foo`), else its main file's name when that is the repository's
 * name without "norns", else the repository's name.
 */
export function folderName(repo, main, source, files) {
  const have = new Set(files.map((f) => f.path));
  for (const m of source.matchAll(/\binclude\s*\(?\s*["']([A-Za-z0-9_.-]+)\/([^"']+)["']/g)) {
    const [, head, rest] = m;
    if (head.toLowerCase() === "lib" || head.toLowerCase() === repo.toLowerCase()) continue;
    const file = rest.endsWith(".lua") ? rest : `${rest}.lua`;
    if (have.has(file)) return head;
  }
  if (main !== null && !main.includes("/")) {
    const base = main.replace(/\.lua$/i, "");
    if (base.toLowerCase() === bareName(repo).toLowerCase()) return bareName(repo);
  }
  return repo;
}

/** The lines at the top of a script, without the dashes, title dropped. */
export function headerWords(source, name) {
  const lines = [];
  for (const raw of source.replace(/^﻿/, "").split(/\r?\n/)) {
    const line = raw.trim();
    if (lines.length === 0 && line === "") continue;
    const m = /^--(?!\[\[)\s?(.*)$/.exec(line);
    if (m === null) break;
    lines.push(m[1].trim());
  }
  const words = lines.filter((l) => l !== "" && !/^[-=_~*#]+$/.test(l));
  if (words.length > 0 && words[0].toLowerCase().replace(/[^a-z0-9]/g, "") === name.toLowerCase().replace(/[^a-z0-9]/g, "")) {
    words.shift();
  }
  // The keys and encoders are a manual, not a description.
  const until = words.findIndex((l) => /^(k|e)\d\b|^(enc|key)s?\b|^v?\d+\.\d+|^@|^by\b|^llllllll|^https?:/i.test(l));
  return (until === -1 ? words : words.slice(0, until)).slice(0, 3).join(" · ").slice(0, 280);
}

/** The README's first paragraph of prose, as plain text. */
export function readmeWords(text) {
  const blocks = text
    .replace(/\r\n/g, "\n")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/```[\s\S]*?```/g, "")
    .split(/\n\s*\n/);
  for (const b of blocks) {
    const t = b.trim();
    if (t === "" || /^(#|!\[|<img|<p|<div|\||>|[-*+] |\d+\. |\[!\[)/i.test(t)) continue;
    const plain = t
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/<[^>]+>/g, "")
      .replace(/[*_`]+/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (plain.length >= 12) return plain.length > 280 ? `${plain.slice(0, 277).replace(/\s+\S*$/, "")}…` : plain;
  }
  return "";
}

/** The first lines thread a README links. */
export function discussionIn(text) {
  const m = /https?:\/\/(?:l\.)?llllllll\.co\/t\/[^\s)"'<>\]]+/.exec(text);
  return m === null ? "" : m[0].replace(/[.,;:]+$/, "");
}

/** README pictures that are files of this repository, as paths, in order. */
export function readmeImages(text, owner, repo) {
  const out = [];
  const add = (raw) => {
    let u = raw.trim().replace(/^<|>$/g, "");
    const own = new RegExp(
      `^https?://(?:raw\\.githubusercontent\\.com/${owner}/${repo}/[^/]+/|github\\.com/${owner}/${repo}/(?:raw|blob)/[^/]+/)(.+)$`,
      "i",
    ).exec(u);
    if (own !== null) u = own[1];
    else if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(u)) return;
    u = u.split(/[?#]/)[0].replace(/^\.?\//, "");
    try {
      u = decodeURIComponent(u);
    } catch {
      return;
    }
    if (IMAGE.test(u) && !u.split("/").includes("..") && !out.includes(u)) out.push(u);
  };
  for (const m of text.matchAll(/!\[[^\]]*\]\(\s*([^)\s]+)/g)) add(m[1]);
  for (const m of text.matchAll(/<img\b[^>]*?\ssrc\s*=\s*["']([^"']+)["']/gi)) add(m[1]);
  return out;
}

/** The picture for the store: the README's first, else one named for the script. */
export function coverOf(name, files, readmePics) {
  const size = new Map(files.map((f) => [f.path, f.size]));
  const ok = (p) => size.has(p) && size.get(p) > 200 && size.get(p) <= MAX_COVER && IMAGE.test(p);
  const named = (p) => (p.split("/").pop() ?? "").replace(IMAGE, "").toLowerCase();
  const fromReadme = readmePics.filter(ok);
  const exact = files.map((f) => f.path).filter((p) => ok(p) && named(p) === name.toLowerCase());
  const shot = files
    .map((f) => f.path)
    .filter((p) => ok(p) && /screen|shot|cover|preview|norns/i.test(p))
    .sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b));
  return fromReadme[0] ?? exact[0] ?? shot[0] ?? "";
}

/** Topics a catalogue would use as tags, in the catalogue's words. */
const TOPIC_TAG = new Map([
  ["sequencer", "sequencer"], ["sequencers", "sequencer"], ["step-sequencer", "sequencer"],
  ["synth", "synth"], ["synthesizer", "synth"], ["synthesis", "synth"], ["polysynth", "synth"],
  ["looper", "looper"], ["looping", "looper"], ["sampler", "sampler"], ["sampling", "sampler"],
  ["granular", "granulator"], ["granulator", "granulator"], ["granular-synthesis", "granulator"],
  ["generative", "generative"], ["generative-music", "generative"], ["drum", "drum"], ["drums", "drum"],
  ["drum-machine", "drum"], ["effect", "audio_fx"], ["effects", "audio_fx"], ["audio-effects", "audio_fx"],
  ["fx", "audio_fx"], ["delay", "delay"], ["drone", "drone"], ["art", "art"], ["utility", "utility"],
  ["midi", "midi"], ["grid", "grid"], ["monome-grid", "grid"], ["arc", "arc"], ["monome-arc", "arc"],
  ["crow", "crow"], ["monome-crow", "crow"], ["keyboard", "keyboard"], ["tracker", "tracker"],
  ["mod", "mod"], ["norns-mod", "mod"], ["nb", "nb"], ["engine", "engine"], ["supercollider", "engine"],
]);

/** The tags: the topics a catalogue would use, and what the code shows it plays with. */
export function tagsOf(topics, text, kind) {
  const tags = new Set();
  for (const t of topics) {
    const tag = TOPIC_TAG.get(String(t).toLowerCase());
    if (tag !== undefined) tags.add(tag);
  }
  if (/\bgrid\.connect\b/.test(text)) tags.add("grid");
  if (/\barc\.connect\b/.test(text)) tags.add("arc");
  if (/\bmidi\.connect\b/.test(text)) tags.add("midi");
  if (/\bcrow\.(output|input|ii|send)\b/.test(text)) tags.add("crow");
  if (/\bnb\s*:\s*(init|add_param)|include\s*\(?\s*["'][^"']*\bnb\/lib\/nb/.test(text)) tags.add("nb");
  if (kind === "mod") tags.add("mod");
  if (kind === "lib") tags.add("lib");
  return [...tags].sort();
}
