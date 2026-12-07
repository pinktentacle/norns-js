# Licences

What norns-js is under, what it carries from other projects and on what
terms, and what it does not carry. Every licence text, in full, is in
[`public/NOTICES.txt`](public/NOTICES.txt), which the running app serves at
`/NOTICES.txt`.

## norns-js

- **© 2026 pinktentacle.** The code is free software under the
  [GNU AGPL v3.0 or later](LICENSE). The AGPL rather than the GPL is not a
  matter of taste: SuperCollider's wasm binding, which this project ships, is
  itself AGPL "version 3 or later", so the combined work takes the strongest
  term in the stack.
- **§13, the web page.** Software interacted with over a network must offer
  its source to the people using it. The running app links its source in
  `SETTINGS > ABOUT`, and a production build is refused unless
  `VITE_SOURCE_URL` names the repository it came from.
- **§6, the Windows application.** It is no longer distributed ready-made,
  but anyone who builds it from this source and passes it on conveys a
  binary, which has to come with its source. So the application carries it
  inside and serves it at `/source/`:
  `tools/build-portable.mjs` puts `git archive HEAD` there, the same tree
  this repository publishes. The upstream trees are not copied in;
  [`PINS.md`](PINS.md) names each one at its commit, and `patches/` holds the
  changes made to them.
- **The norns-js name and these documents** are © 2026 pinktentacle, all
  rights reserved. The code is not: see the AGPL.
- norns-js is **not a monome product**. monome, norns, Mutable Instruments
  and all other product names are trademarks of their respective owners,
  named only to say what this is built on and what it works with. No
  affiliation with or endorsement by them is implied.

## What is compiled in, and how the licences combine

Everything in the WebAssembly modules (scsynth, sclang, crone, the screen,
Lua) is linked statically, which is the strictest case there is, so the terms are set out
rather than assumed. `NOTICES.txt` lists each component with its author,
version and licence; by family:

| licence | components | with AGPL-3.0 |
|---|---|---|
| AGPL-3.0 | SuperCollider's wasm binding, Lemus (the TR-808, TR-909 and TB-303 models) | the same licence |
| GPL-3.0 | norns, softcut-lib, mi-UGens, the KR-106 engine, dirty630 | GPL-3.0 §13 permits the combination |
| GPL-3.0-or-later, GPL-2.0-or-later | SuperCollider, PortedPlugins, sc-plugins-extra, sc3-plugins, nova-simd, FFTW, SoX, FreeType (FTL or GPL-2.0-or-later) | through "or later", as GPL-3.0 |
| LGPL-2.x | DaisySP-LGPL, libsndfile, libmpg123, LAME, cairo (LGPL-2.1 or MPL-1.1) | see below |
| MPL-2.0 | Eigen | MPL-2.0 permits it for GPL-family licences |
| MIT, BSD-3-Clause and alike | Lua, Mutable Instruments' eurorack code, DaisySP, STK, pixman, libogg, libvorbis, libFLAC, libopus, sc-gear's own code, Ace, marked, Electron | without argument |

**The LGPL needs the chain stated.** Its §3 lets a copy be taken under the
ordinary GPL, version 2 or any later version; GPL-3 is a later version, and
§13 of GPL-3 permits combining it with an AGPL work. The obligation the LGPL
puts on a *static* link, that a recipient can relink against a modified
library, is met by the offer this project already makes: the whole source,
the pinned commits in [`PINS.md`](PINS.md), and the build scripts that
produced the binaries.

**The Lua interpreter** is Lua 5.3.6, PUC-Rio's own, fetched from `lua.org`
by `tools/lua53/build.sh` against a sha256 and compiled to wasm unmodified.
`PINS.md` names the tarball and its hash.

### sc-gear's UGens

Six UGens built from [`gear/`](gear/README.md), kept in this repository so
that every build has them and the source of what is linked is published with
it:

| folder | licence | what |
|---|---|---|
| `gear/juno106` | GPL-3.0 | `KR106`: the Ultramaster KR-106's Juno-106 engine, unmodified |
| `gear/tr808`, `gear/tr909` | AGPL-3.0 | `TR808`, `TR909`, `TR909R`: Lemus's voicing-board solver and netlists |
| `gear/tb303` | AGPL-3.0 | `TB303`: Lemus's TB-303 voice, unmodified |
| `gear/a3630` | GPL-3.0 | `A3630`: after dirty630 |
| `gear` (root), `gear/mt2` | MIT | sc-gear's own wrappers, and the `MT2` class |

No Roland ROM is included: the TR-909's sample voices take ROM images at run
time and are silent without them.

## Sounds that ship

- **`~/dust/audio/common/808`**, which a norns has in its disk image and
  some scripts read by name, is filled with seventeen voices synthesised by
  `tools/kit-808.mjs` from oscillators, noise and envelopes. They carry the
  names scripts ask for, and a `README.txt` in the folder says they are not
  the TR-808 sample set.
- **`/stk-rawwaves`**: the 42 raw wave tables of STK, which its UGens load,
  under STK's licence.

## Scripts

**No community script is in this repository or in any build.** The script
store installs a script from its author's repository into the user's own
browser storage, with the author's licence file beside it: that copy is
between the user and the author. Many catalogue scripts carry no licence at
all, which means all rights reserved, and is one more reason none is
redistributed here.

The scripts made for norns-js are pinktentacle's, each in its own repository
with its own licence file, most of them MIT. The store installs each one
from there, as it installs a catalogue script; the build carries no copy.

## The notices

`public/NOTICES.txt` is generated by `npm run notices` from what the build
actually links, reading each licence text out of `third_party/` rather than
fetching or remembering it, so what ships is the text that was in the tree
the binaries were built from. `npm run notices:check` fails when it is
stale. Several of these licences require their notice to travel with every
copy, and a web build is where that is easiest to forget, because nothing is
"copied" the way a download is.

A Windows application built from this source (`npm run desktop:dist`; none
is provided) also carries Electron and the Chromium it is built on;
electron-builder puts Chromium's notices beside the executable, as
`LICENSES.chromium.html`.
