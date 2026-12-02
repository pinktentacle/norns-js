# MT2

A SuperCollider model of the circuit of the MT-2, the high-gain Japanese
distortion pedal with the sweepable mid. Plain SuperCollider: a pseudo-UGen
class, nothing to compile.

```supercollider
MT2.ar(in, dist: 0.5, high: 0.5, low: 0.5, middle: 0.5, freq: 0.5, level: 0.5)
```

- `in`: the guitar, 1.0 = 1 volt at the pedal's input (a pickup gives about
  0.1 to 1 V peak).
- The knobs, 0 to 1 clockwise as on the pedal:
  - `dist` is the gain.
  - `high` and `low` cut or boost, flat at the centre.
  - `middle` cuts or boosts where `freq` puts it, about 240 Hz to 5 kHz.
  - `level` is the output volume.
- The output is in volts at the pedal's output.

Knobs may be numbers or control-rate signals.

`mt2.scd` plays a guitar through it. Install: copy `MT2.sc` into your
Extensions folder (or a norns script's `lib`) and recompile.

## What it models

Every stage comes from the circuit, with the component values of the
service schematic:

1. The input buffer.
2. The pre-distortion tone shaping: op-amp 3b with a transistor gyrator,
   about 36 dB of mid hump at 1 kHz.
3. The gain stage: op-amp 3a, gain 2 to 252 on a 250 kA pot.
4. The clipping diodes.
5. The post-distortion shaping: op-amp 4b with two gyrators, at 105 Hz and
   4.9 kHz.
6. The High and Low controls, as a bridge across op-amp 1a.
7. The sweepable Mid: a Wien network on a dual 50 kC pot.
8. The level.

The linear parts are solved exactly by modified nodal analysis
(`tools/circuit.mjs`). The gyrators' transistors are hybrid-pi followers
biased by their own resistors (β 300, the middle of the 2SC3378 GR grade).
That is what holds the 105 Hz post-stage peak to about 7 dB instead of the
14.6 Q its resistors suggest.

The stages with no knob were reduced to analog sections by
`tools/design.mjs`. The knob stages are closed forms that `MT2.sc` computes
at control rate (`tools/stages.mjs` is their twin). High/Low and Mid are
cubics over cubics, split at their real root.

Every section is made digital as a matched section (after M. Vicanek,
"Matched second order digital filters", 2016): exact poles, plus exact
zeros or a magnitude-matched numerator. The magnitudes are computed from
the roots, so single precision holds.

Three nonlinearities:

- **The op-amps clip at their rails**, ±3.2 V around the 4.5 V reference on
  9 V.
- **Op-amp 3b's clipping** uses first-order antiderivative antialiasing
  (ADAA) with a 5-tap correction of its droop. This clipping is frequent:
  50 mV at 1 kHz already reaches the rails.
- **Op-amp 3a's rails and the 1SS133 diodes form one curve.** It is solved
  exactly through the Wright omega function and stored as tables of the
  curve and its antiderivative. It runs four times oversampled
  (polyphase, Kaiser filters of 48 and 64 taps) with ADAA at the high rate.

## Measured

All measured at 48 kHz.

**The SynthDef in scsynth** (norns-js), against the same algorithm in
JavaScript (`tools/model.mjs`):

- Small-signal response, 10 knob settings × 15 frequencies: within
  0.011 dB.
- Driven hard, 24 cases: the harmonics are identical.
- `tools/compare-sc-linear.mjs` and `tools/compare-sc-nonlinear.mjs` make
  these comparisons.

**Against the circuit:**

- Small-signal response: within 0.7 dB up to 6.3 kHz and 1.2 dB up to
  15 kHz, 2 to 2.8 dB low at 18 kHz.
  - The highest losses come from the antialiasing filters and from matched
    biquads near Nyquist.
  - The Mid closed form leaves out three sub-hertz coupling capacitors. At
    full boost with Freq at its lowest, that moves the response below
    200 Hz by up to 1 dB (at 40 Hz).
- Driven hard, against the same circuit model run 16 times faster:
  - The odd harmonics are within 0.08 dB, except one weak case: 1.3 dB on a
    harmonic at −43 dB.
  - Aliasing stays at least 58 dB below the signal, worst at full gain on a
    3.5 kHz note.
  - The plain clippers at 48 kHz alias up to −17 dB.

**Cross-checks of the circuit itself:**

- Electric Druid's LTspice curves of the pre and post stages are matched to
  0.3 dB when run with the same transistor (LTspice's default NPN, β 100).
- MetalTone, the guitarix team's circuit model, run only as a measuring
  reference (GPL, not part of this repository): the EQ (High, Low, Middle,
  Freq) agrees within 0.2 dB.
  - In the distortion section MetalTone departs from the schematic: its
    minimum gain is about 8 dB higher than the ×2 the schematic gives, and
    its followers are ideal.
  - MetalTone ignores the op-amp clipping before the diodes.

**Cost:**

- The SynthDef has about 2,500 UGens (363 at audio rate) and weighs about
  115 KB.
- One instance takes about 3 % of the audio thread in norns-js (Chrome,
  desktop). Not yet measured on a norns.

## Not modelled

Op-amp slew rate and bandwidth, the bypass switching and the battery
sagging. A real unit also differs from this one by its parts' tolerances,
easily ±20 % on the electrolytics.

## Tools

Node 24, no dependencies.

| | |
|---|---|
| `tools/circuit.mjs` | the netlists, MNA |
| `tools/design.mjs` | the fixed stages; writes `sections.json` |
| `tools/gen-sc.mjs` | writes the fixed sections into `MT2.sc` |
| `tools/check-linear.mjs` | closed forms against the netlists |
| `tools/model.mjs` | the algorithm in JavaScript |
| `tools/measure.mjs` | aliasing and harmonics at 48 kHz against 16× |
| `tools/sclike.mjs` | the clipper in single precision, as `MT2.sc` builds it |
| `tools/ref.mjs`, `tools/compare-ref-linear.mjs` | the MetalTone cross-check (bring your own build, see `ref.mjs`) |
| `tools/page-harness.mjs` | renders `MT2.ar` in norns-js |

## Licence

MIT.
