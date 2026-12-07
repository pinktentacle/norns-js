// sc-gear's UGens are built in by default, from gear/.
//
// The publishing machine has no sc-gear checkout: everything it builds comes
// from the tree it is given, so the sources travel in it and the build takes
// them when nothing says otherwise. What can go wrong silently is a build
// that skips them (a CMake target whose source is missing is one STATUS line)
// or a UGen list that disagrees with the server. The server itself is checked
// by release-kit/2-build.ps1, which has one; these check the two rules.
//
// And the zoom, whose rule lives in the stylesheet: the rail and
// what hangs off it are taken back out of the page's zoom.

import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(__dirname, "..");
const report = (env: Record<string, string>): string =>
  execFileSync(process.execPath, [path.join(ROOT, "tools", "build-ugen-list.mjs")], {
    cwd: ROOT,
    env: { ...process.env, ...env },
    encoding: "utf8",
  });

describe("sc-gear's UGens", () => {
  it("are in the tree, each with its licence", () => {
    for (const f of [
      "gear/LICENSE",
      "gear/juno106/LICENSE", "gear/juno106/plugin/KR106.cpp",
      "gear/tr808/LICENSE", "gear/tr808/plugin/TR808.cpp",
      "gear/tr909/LICENSE", "gear/tr909/plugin/TR909.cpp", "gear/tr909/plugin/TR909R.cpp",
      "gear/a3630/LICENSE", "gear/a3630/plugin/A3630.cpp",
      "gear/tb303/LICENSE", "gear/tb303/plugin/TB303.cpp", "gear/tb303/lemus/core/voice.cpp",
    ]) expect(fs.existsSync(path.join(ROOT, f)), f).toBe(true);
  });

  it("are what build.sh builds when SC_GEAR_DIR is unset", () => {
    const sh = fs.readFileSync(path.join(ROOT, "tools", "sclang", "build.sh"), "utf8");
    expect(sh).toMatch(/SC_GEAR_DIR="\$ROOT\/gear"/);
    expect(sh).toMatch(/SC_GEAR_DIR:-\}" = "none"/);
  });

  it("are listed by default, and not with SC_GEAR_DIR=none", () => {
    const dirs = ["juno106", "tr808", "tr909", "a3630", "tb303"];
    const on = report({ SC_GEAR_DIR: "" });
    for (const d of dirs) expect(on).toMatch(new RegExp(`gear[\\\\/]${d}[\\\\/]plugin`));
    const off = report({ SC_GEAR_DIR: "none" });
    for (const d of dirs) expect(off).not.toMatch(new RegExp(`gear[\\\\/]${d}[\\\\/]plugin`));
  });
});

describe("the zoom", () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const main = fs.readFileSync(path.join(ROOT, "src", "main.ts"), "utf8");

  it("leaves the rail and its panels at 100%", () => {
    expect(html).toMatch(/:is\(\.rail, \.dv, \.sp\) \{ zoom: var\(--unzoom, 1\); \}/);
    expect(main).toMatch(/setProperty\("--unzoom", String\(1 \/ z\)\)/);
  });

  it("keeps the rail's room the same on the screen", () => {
    expect(html).toMatch(/body \{ padding-right: calc\(46px \* var\(--unzoom, 1\)\); \}/);
  });
});
