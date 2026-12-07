# gear

Circuit models of music gear, as SuperCollider UGens, compiled into
norns-js's scsynth. They come from sc-gear, keeping only what the build and a
script need:

| folder | what | UGens | licence |
|---|---|---|---|
| `juno106` | a Juno-106: the Ultramaster KR-106 engine (`kr106/`, its `Source/DSP` at `bc15caee5843`, unmodified) | `KR106` | GPL-3.0 |
| `tr808` | the TR-808's voicing board: Lemus's circuit solver and netlists (`lemus/`, commit in `lemus/COMMIT`) | `TR808` | AGPL-3.0 |
| `tr909` | the TR-909's voicing board, likewise: `TR909` runs it in real time, `TR909R` renders each hit ahead and plays the render | `TR909`, `TR909R` | AGPL-3.0 |
| `tb303` | the TB-303's voice: Lemus's model of its main board from the CPU latch on (`lemus/`, commit in `lemus/COMMIT`, unmodified); no sequencer, its inputs are the lines the 303's CPU drives | `TB303` | AGPL-3.0 |
| `a3630` | the Alesis 3630 compressor: its control path from the service manual's schematic, the VCA after dirty630 (`dirty630/`, commit in `dirty630/COMMIT`) | `A3630` | GPL-3.0 |
| `mt2` | the Boss MT-2 pedal, as a pseudo-UGen class (no plugin) | — | MIT |

The root `LICENSE` (MIT) is for sc-gear's own code; each folder carries the
licence of what it wraps, and norns-js is AGPL-3.0.

Each folder's README is sc-gear's own and says how the model was made and
measured. The `tools/` it names (renderers, comparisons, measurements) belong
to sc-gear and are not part of this copy.

## Building

`tools/sclang/build.sh` builds these in by default. `SC_GEAR_DIR=<path>`
builds from another copy of sc-gear instead; `SC_GEAR_DIR=none` builds
without them. `tools/build-ugen-list.mjs` follows the same rule, so
`ugens.json` lists exactly what the server has.

## Using them in a script

The server has the UGens; the classes are NOT in norns-js's class library.
A script brings the ones it uses in its own `lib/` (copy them from the `sc/`
folders here, and `mt2/MT2.sc`), as it would on a norns with the plugins
installed: two copies of a class are a compile error.

The TR-909's hi-hats, crash and ride need Roland's ROM images, loaded into
buffers at run time (`TR909.loadRom`); none comes with this, and without
them those voices are silent. The full `TR909` is heavy: a busy pattern
does not run in real time in a browser, which is what `TR909R` is for.
