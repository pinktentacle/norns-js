// The monitor starts off at every boot.
//
// A phone whistled from the boot on, with no script loaded and through every
// restart: norns starts the monitor at 0 dB (state.lua:16), the input sent
// straight to the output, and here the input is a microphone beside the
// speaker. The patch is on norns' own Lua (src/lua/patches.ts); this runs it.

import { describe, expect, it } from "vitest";
import { bootedHost } from "./support/script-harness.js";

describe("the monitor at boot", () => {
  it("is off after the state is read back, even where the state file says 0 dB", () => {
    const h = bootedHost();
    const before = h.host.output.length;
    const err = h.host.run(`
      local path = _path.data .. "system.state"
      local f = io.open(path, "w")
      f:write("norns.state.mix.monitor = 0\\n")
      f:write("norns.state.mix.output = -3\\n")
      f:close()
      norns.state.resume()
      print("MON " .. tostring(norns.state.mix.monitor) .. " OUT " .. tostring(norns.state.mix.output))
    `);
    expect(err, `resume failed: ${err}`).toBeFalsy();
    const said = h.host.output.slice(before).join("\n");
    // the monitor off; the rest of the mixer as saved.
    expect(said).toMatch(/MON -(inf|Infinity)/);
    expect(said).toContain("OUT -3");
  });

  it("can be raised for the session, and holds from one script to the next", () => {
    const h = bootedHost();
    const before = h.host.output.length;
    const err = h.host.run(`
      norns.state.resume()
      params:set("monitor_level", -6)
      norns.script.clear()
      print("MON " .. tostring(norns.state.mix.monitor) .. " PARAM " .. tostring(params:get("monitor_level")))
    `);
    expect(err, `failed: ${err}`).toBeFalsy();
    expect(h.host.output.slice(before).join("\n")).toMatch(/MON -6(\.0)? PARAM -6(\.0)?/);
  });
});
