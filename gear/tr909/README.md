# TR909

The Roland TR-909's voicing board as one SuperCollider UGen.

- **Analog voices**: each is its circuit, run sample by sample from a
  netlist transcribed part by part from the service notes.
- **Hi-hat, crash and ride**: their counters, sample ROMs and latches are
  their logic, their D/As, VCAs and filters netlists.

The circuits, their solver and the calibration are
[Lemus](https://github.com/lemus-dev/lemus)'s, in `lemus/` (commit in
`lemus/COMMIT`). The solver is the nodal DK method. Lemus fitted the parts to
AudioRealism's recordings of a late 909 and checked every netlist against
ngspice.

One change: `lemus/core/cymbals.cpp` times its clocks on one thread under
WebAssembly. An audio worklet has no threads.

No CPU, no sequencer. The UGen writes the accent DACs and trigger latches
as the firmware does. The accent codes are `table[(base + TA) / 2] / 2`
(Lemus's `docs/firmware.md`). The analog voices' table is known at the
points Lemus publishes and interpolated between them.

## Fidelity, measured here

`tools/compare-ar.mjs` renders every grid recording of AudioRealism's
"TR-909 Ultimate Sample Pack" (96 kHz, individual outs, part levels at 50 %)
through this build, from the voice's own jack, with the recording chain's
6.5 Hz high-pass. It measures each with the measures of
`../tools/drum-measures.mjs`, comparing shape, not level. The grid plays at
accent code 21. Medians:

| Voice | Files | -20 dB | -40 dB | Pitch (cents) | LSD (dB) | Lemus's LSD |
|---|---|---|---|---|---|---|
| BD | 125 | 0.00 | +0.02 | 0 | 4.18 | 4.2 |
| SD | 125 | +0.11 | -0.08 | +33 | 2.50 | 2.3-2.9 |
| LT | 121 | 0.00 | +0.02 | 0 | 2.89 | 2.9 |
| MT | 121 | +0.10 | 0.00 | -8 | 2.68 | 2.7 |
| HT | 121 | +0.28 | +0.04 | -12 | 3.11 | 3.1 |
| RS | 1 | -0.29 | +0.03 | +7 | 0.72 | 0.72 |
| HC | 1 | | | | 3.63 | 2.63 |

Decays are log2(model/real) in octaves. The snare's pitch here is its
strongest line; Lemus's +0.5 to +1.0 % is VCO-1's. The clap's bursts make
its -20 dB time ambiguous, and Lemus measures it otherwise.

## The sample ROMs

The hi-hat (HN61256P C43), crash (C42) and ride (C44) are Roland's sample
ROMs. None comes with this: without them those voices are silent. Load
each into a buffer of 32768 frames, a byte a frame (`TR909.loadRom`), and
pass the buffers.

## Use

```
TR909.ar(trig, bits, accents, totalAccent, velocity, ...knobs..., hhRom: b, crRom: b, rdRom: b, jacks: false)
```

- **`bits`**: the step's voices, `TR909.bits([\bd, \ch])`. Add
  `TR909.bit[\total]` for TOTAL ACCENT.
- **`accents`**: the voices accented on that step.
- **`velocity`**: 1..127 plays a MIDI note's code instead.
- **Knobs**: pot rotations 0..1.
- **Outputs**: L and R, or with `jacks: true` also the ten MULTI OUT
  jacks. Volts / 10.

## Cost

The full board is heavy. In WebAssembly under node at 48 kHz (2×
oversampled inside), one hit costs 7 to 26 % of real time while it rings.
The toms and the snare cost the most.

In norns-js's audio worklet, a busy analog pattern took scsynth to 165 %:
not real time there. Run at the host rate without oversampling
(`TR909_FACTOR=1`, a tool switch), it costs 25 to 40 % less. Its spectra
then move 0.1-0.6 dB.

## Build

As tr808: `bash tools/build-render.sh`, `node tools/render.mjs`,
`node tools/compare-ar.mjs <TR-909-96kHz-24bit folder> [--json OUT]`. In
norns-js, `SC_GEAR_DIR=<sc-gear>` builds it into scsynth.

## Licence

AGPL-3.0 (`LICENSE`), as Lemus. The TR-909 is Roland's trademark; this is
not affiliated with Roland.
