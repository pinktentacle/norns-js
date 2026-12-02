# TR808

The Roland TR-808's voicing board as one SuperCollider UGen.

Each voice is its circuit, run sample by sample from a netlist transcribed
part by part from the service notes:
- the common trig and accent circuit;
- the noise generator and the six-oscillator metal source;
- the eleven voices and the mixer.

The circuits, their solver and the calibration are
[Lemus](https://github.com/lemus-dev/lemus)'s, unmodified, in `lemus/`
(commit in `lemus/COMMIT`). Its solver is the nodal DK method: modified
nodal analysis with trapezoidal capacitors and Newton on the transistors and
diodes. Lemus fitted the parts to Michael Fischer's recordings of a real
808 (serial 103852) and checked every netlist against ngspice.

No CPU, no sequencer: the UGen drives the voicing board's lines as Lemus's
voice mode does. A step pulse, with the instrument data held 1.2 ms.

## Fidelity, measured here

`tools/compare-fischer.mjs` renders every one of Fischer's 116 recordings
(every voice, each knob at 0, 2.5, 5, 7.5 and 10, LEVEL at max) through this
build, from the voice's own jack. It measures them with Lemus's measures
(`tools/compare/fischer.py`), comparing shape, not level. Medians per voice:
decay times and tail rate as log2(model/real) in octaves (0.1 = 7 %), pitch
in cents, log-spectral distance (LSD) in sixth-octave bands.

| Voice | Files | -20 dB | -40 dB | Pitch | LSD (dB) | Lemus's LSD |
|---|---|---|---|---|---|---|
| BD | 25 | +0.04 | +0.02 | -11 | 0.78 | 0.77 |
| SD | 25 | +0.10 | +0.02 | +10 | 1.53 | 1.52 |
| LT / LC | 5 / 5 | 0.00 / 0.00 | -0.13 / 0.00 | -7 / -3 | 2.81 / 0.69 | 2.99 / 0.69 |
| MT / MC | 5 / 5 | +0.12 / 0.00 | -0.04 / +0.02 | -8 / 0 | 2.67 / 0.49 | 3.01 / 0.49 |
| HT / HC | 5 / 5 | -0.10 / 0.00 | -0.09 / 0.00 | 0 / -3 | 3.29 / 0.53 | 3.06 / 0.53 |
| RS / CL | 1 / 1 | 0.00 / 0.00 | 0.00 / 0.00 | +13 / 0 | 1.88 / 0.86 | 1.87 / 1.57 |
| CP / MA | 1 / 1 | +0.12 / +0.49 | -0.60 / +0.42 | | 2.55 / 3.97 | 2.43 / 1.89 |
| CB | 1 | +0.26 | +0.16 | -4 | 2.62 | 2.53 |
| CY | 25 | -0.05 | -0.01 | | 1.52 | 1.57 |
| OH / CH | 5 / 1 | +0.03 / -0.07 | -0.09 / -0.08 | | 1.43 / 1.64 | 1.36 / 1.94 |

The last column is Lemus's own table (`docs/model.md`). The toms' and the
hats' noise is random, so their tails differ from run to run. The maracas
are one recording; they ring longer here than in Lemus's table, not yet
explained.

For scale, Lemus's comparison of Roland's own TR-808 software against the
same recordings gives these LSDs: BD 6.93, SD 5.32, CY 2.89.

## Use

```
TR808.ar(trig, bits, accent: 0.5, bdLevel: 0.8, bdTone: 0.5, bdDecay: 0.5, ..., jacks: false)
```

- **`trig`**: a rising edge fires a step; at audio rate, at its sample.
- **`bits`**: which voices that step plays, and its accent:
  `TR808.bits([\bd, \ch], true)`.
- **Knobs**: dial marks 0..1, the panel's 0..10 over 10, with the fitted
  unit's knob laws. The switches `lc`, `mc`, `hc`, `cl`, `ma` turn the
  toms into congas, the rim shot into claves, the clap into maracas.
- **`unit: 0`**: the service notes' nominal parts.
- **`jacks: true`**: twelve outputs, the master then the eleven MULTI OUT
  jacks.

Outputs are volts / 10.

**Cost.** A knob move rebuilds that voice's matrices, so automate gently.
The constructor builds the board: memory from the system and a few
milliseconds of work. In WebAssembly under node, one hit of a voice costs
5 to 21 % of real time while it rings, the cymbal the most. The board
sleeps when nothing rings.

In norns-js's audio worklet, a busy beat took scsynth to 38-53 % (kick,
snare, closed hat on every sixteenth, open hat and clap, 120 BPM), and
4 % at rest. It runs in real time there.

## Build

- **Reference renderer:** `bash tools/build-render.sh` builds it with
  norns-js's emscripten. Then run `node tools/render.mjs` and
  `node tools/compare-fischer.mjs <Fischer's TR808WAV folder>`.
- **UGen in norns-js:** `SC_GEAR_DIR=<sc-gear> bash tools/sclang/build.sh`,
  then the UGen list with `node tools/build-ugen-list.mjs --write`.
- **Netlists header:** `plugin/generated/tr808/netlists.h` comes from
  `lemus/core/netlists/*.cir` (`tools/gen-netlists.mjs`, run by
  `build-render.sh`).

## Licence

AGPL-3.0 (`LICENSE`), as Lemus. The TR-808 is Roland's trademark; this is
not affiliated with Roland.
