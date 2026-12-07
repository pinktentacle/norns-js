// a SynthDef too big for sclang's OSC buffer still leaves as one
// /d_recv.
//
//   node tools/sclang/big-def-test.mjs [<dir containing sclang.js>]
//
// Boots the real sclang (wasm, in Node) with norns-js's SynthDef override
// and reads the bytes it sends. Checks:
//
//   1  the limit: sclang's primitive sends a /d_recv of a 65484-byte def
//      and refuses one of 65485 ("buffer overflow")
//   2  `send` and `load`: defs of 65484, 65485 and about 115 KB each leave
//      as ONE /d_recv whose blob is the def file, byte for byte
//   3  a completion message on a big def is byte for byte what the
//      primitive writes for it on a small one: by name, by number, a bundle
//   4  inside `makeBundle` a big def goes out at once, not into the bundle
//
// Exit code 0 = all passed. The server is not needed: `send` warns that it
// is not running and sends anyway, which is all this reads.

import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import fs from "node:fs";

const distDir = process.argv[2]
  ? path.resolve(process.argv[2]) + path.sep
  : fileURLToPath(new URL("../../third_party/supercollider/build-wasm/wasm-dist/sclang/", import.meta.url));
const OVERRIDES = fileURLToPath(new URL("../../src/engine/sc-overrides/SystemOverwrites/", import.meta.url));

process.on("uncaughtException", (e) => {
  console.error(`\nFATAL: ${e.message}`);
  process.exit(4);
});

const log = [];
const sent = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sawLine = (s) => log.some((l) => l.includes(s));
async function until(pred, ms, what) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (pred()) return true;
    await sleep(50);
  }
  console.log(`    timeout after ${ms} ms waiting for ${what}`);
  return false;
}

let failures = 0;
function ok(name, pass, detail = "") {
  if (!pass) failures++;
  console.log(`  ${pass ? "PASS" : "FAIL"}  ${name}${detail ? "\n          " + detail : ""}`);
}

/** A /d_recv's blobs and ints, or null; `end` must be the packet's length. */
function parseRecv(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const str = (o) => {
    let e = o;
    while (e < b.length && b[e] !== 0) e++;
    return [String.fromCharCode(...b.subarray(o, e)), (e + 4) & ~3];
  };
  const [addr, o1] = str(0);
  if (addr !== "/d_recv") return null;
  let [tags, o] = str(o1);
  const args = [];
  for (const t of tags.slice(1)) {
    if (t === "b") {
      const n = v.getInt32(o);
      args.push({ at: o, bytes: b.subarray(o + 4, o + 4 + n) });
      o += 4 + ((n + 3) & ~3);
    } else if (t === "i") {
      args.push({ at: o, int: v.getInt32(o) });
      o += 4;
    } else return null;
  }
  return { tags, args, end: o, length: b.length };
}

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// ---------------------------------------------------------------- boot ----

if (!fs.existsSync(path.join(distDir, "sclang.js"))) {
  console.error(`sclang.js not found in:\n  ${distDir}\n\nBuild it first - see tools/sclang/build.sh`);
  process.exit(2);
}
const { default: ScLang } = await import(pathToFileURL(path.join(distDir, "sclang.js")).href);
const sclang = await ScLang({ locateFile: (p) => distDir + p });
sclang.printCallback = (t) => log.push(t);
sclang.printErrCallback = (t) => log.push(t);
sclang.onOsc = (bytes) => sent.push(new Uint8Array(bytes));

// The two overrides a def's bytes go through: the SynthDef's, and NetAddr's
// sendMsg (the page has both).
sclang.FS.mkdirTree("/sc/SCClassLibrary/norns/SystemOverwrites");
for (const f of ["NornsJsSynthDefOverride.sc", "NornsJsOscPortOverride.sc"]) {
  sclang.FS.writeFile(`/sc/SCClassLibrary/norns/SystemOverwrites/${f}`, fs.readFileSync(path.join(OVERRIDES, f)));
}
sclang.FS.mkdirTree("/tmp/bigdef");

sclang.bootInterpreter();
if (!(await until(() => sawLine("Welcome to SuperCollider") || sawLine("compile done"), 90_000, "the class library"))) {
  console.error(log.slice(-20).join("\n"));
  process.exit(3);
}
await sleep(500);

/** Run `code`, which ends by posting `mark`; answer the packets it sent. */
async function run(code, mark, ms = 120_000) {
  log.length = 0;
  sent.length = 0;
  sclang.runCode(`(\n${code.trim().replace(/;$/, "")};\n"${mark}".postln;\n)`);
  if (!(await until(() => sawLine(mark), ms, mark))) {
    console.error(log.slice(-20).join("\n"));
    return null;
  }
  await sleep(300); // onOsc is delivered on the main thread, after
  return sent.slice();
}

const errors = () => log.filter((l) => /ERROR|overflow|FAILURE|failed/i.test(l));
const file = (name) => sclang.FS.readFile(`/tmp/bigdef/${name}.scsyndef`);

// ---------------------------------------------------- the defs, sized ----

console.log("making the defs...");
await run(
  `
~mk = { |name, n| SynthDef(name, { Out.ar(0, Mix(Array.fill(n, { |i| SinOsc.ar(i + 100) })) * 0.001) }) };
// a def of exactly target bytes: the most SinOscs that fit, then the name
~sized = { |base, target|
	var a = ~mk.(base, 100).asBytes.size, b = ~mk.(base, 200).asBytes.size;
	var n = ((target - a) / ((b - a) / 100) + 100).floor.asInteger;
	while { ~mk.(base, n).asBytes.size > target } { n = n - 1 };
	while { ~mk.(base, n + 1).asBytes.size <= target } { n = n + 1 };
	~mk.(base ++ String.fill(target - ~mk.(base, n).asBytes.size, $y), n)
};
~fits = ~sized.("fits", 65484);
~over = ~sized.("over", 65485);
~huge = ~mk.("huge", 2600);
~small = ~mk.("small", 3);
[~fits, ~over, ~huge, ~small].do { |d| d.writeDefFile("/tmp/bigdef") };
("SIZES" + [~fits, ~over, ~huge, ~small].collect { |d| d.asBytes.size }).postln;
("NAMES" + [~fits, ~over, ~huge, ~small].collect { |d| d.name }.join(" ")).postln;
`,
  "DEFS-MADE",
  300_000,
);
const sizes = (log.find((l) => l.startsWith("SIZES")) ?? "").match(/\d+/g)?.map(Number) ?? [];
const names = (log.find((l) => l.startsWith("NAMES")) ?? "").split(" ").slice(1);
ok("defs of 65484 and 65485 bytes, and a big one", sizes[0] === 65484 && sizes[1] === 65485 && sizes[2] > 100_000,
  `sizes ${sizes.join(", ")}`);
const [FITS, OVER, HUGE, SMALL] = names;

// ------------------------------------------------------- 1 the limit ----

console.log("\n1  the primitive's limit");
for (const [d, want] of [["~fits", true], ["~over", false]]) {
  const out = await run(
    `try { Server.default.addr.nornsJsSendMsgDirect("/d_recv", ${d}.asBytes, nil); "PRIM-SENT".postln } { |e| "PRIM-REFUSED".postln }`,
    "LIMIT-DONE",
  );
  const sentIt = sawLine("PRIM-SENT") && out?.length === 1;
  ok(`the primitive ${want ? "sends" : "refuses"} a /d_recv of a ${d === "~fits" ? 65484 : 65485}-byte def`,
    sentIt === want, want ? `${out?.length} packet(s)` : log.filter((l) => /overflow|PRIM/.test(l)).join(" | "));
}

// -------------------------------------------------- 2 send and load ----

console.log("\n2  send and load");
for (const [d, name, how] of [
  ["~fits", FITS, "send"],
  ["~over", OVER, "send"],
  ["~huge", HUGE, "send"],
  ["~over", OVER, "load"],
  ["~huge", HUGE, "load"],
]) {
  const call = how === "send" ? `${d}.send(Server.default)` : `${d}.load(Server.default, nil, "/tmp/bigdef")`;
  const out = await run(call, "SEND-DONE");
  const p = out?.length === 1 ? parseRecv(out[0]) : null;
  const want = file(name);
  ok(`${how} ${d.slice(1)} (${want.length} B): one /d_recv, the def byte for byte`,
    p !== null && p.end === p.length && p.tags === ",bi" && same(p.args[0].bytes, want) && errors().length === 0,
    `${out?.length} packet(s)${p ? `, tags ${p.tags}, blob ${p.args[0]?.bytes?.length} B` : ""}; ${errors().join(" | ")}`);
}

// ------------------------------------------- 3 completion messages ----

console.log("\n3  completion messages");
for (const [label, c] of [
  ["by name", `["/s_new", "small", 1000, 0, 1, "freq", 220.5]`],
  ["by number", `[9, "small", 1001, 0, 1]`],
  ["a bundle", `[nil, ["/n_free", 1000], ["/n_free", 1001]]`],
]) {
  const ref = await run(`~small.send(Server.default, ${c})`, "REF-DONE");
  const r = ref?.length === 1 ? parseRecv(ref[0]) : null;
  for (const [d, name] of [["~fits", FITS], ["~huge", HUGE]]) {
    const out = await run(`${d}.send(Server.default, ${c})`, "COMP-DONE");
    const p = out?.length === 1 ? parseRecv(out[0]) : null;
    ok(`${d.slice(1)} with a completion message ${label}: as the primitive writes it`,
      r !== null && p !== null && p.end === p.length && p.tags === r.tags && same(p.args[0].bytes, file(name)) &&
        same(out[0].subarray(p.args[1].at), ref[0].subarray(r.args[1].at)) && errors().length === 0,
      `${out?.length} packet(s)${p ? `, tags ${p.tags} (small: ${r?.tags})` : ""}; ${errors().join(" | ")}`);
  }
}

// ------------------------------------------------------ 4 makeBundle ----

console.log("\n4  inside makeBundle");
{
  const out = await run(
    `~b = Server.default.makeBundle(false, { ~huge.send(Server.default); Server.default.sendMsg("/n_free", 1234) });
("BUNDLE" + ~b.size + ~b[0]).postln;`,
    "BUNDLE-DONE",
  );
  const p = out?.length === 1 ? parseRecv(out[0]) : null;
  ok("a big def goes out at once; the bundle keeps the rest",
    p !== null && same(p.args[0].bytes, file(HUGE)) && log.some((l) => /^BUNDLE 1 \[ ?\/n_free, 1234 ?\]/.test(l)),
    `${out?.length} packet(s); ${log.find((l) => l.startsWith("BUNDLE"))}`);
}

console.log(failures === 0 ? "\nall passed" : `\n${failures} failed`);
process.exit(failures === 0 ? 0 : 1);
