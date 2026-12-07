# TB303

The Roland TB-303's voice as one SuperCollider UGen: its main board from
the CPU latch on, modelled part by part from the service notes:

- the pitch DAC and the slide;
- the expo VCO, its saw core and the Q8 square shaper;
- the four-capacitor transistor ladder, with the Q21 amp in its resonance
  loop;
- the MEG and VEG envelopes, the gate conditioning and the accent sweep;
- the BA662 VCA and the output stage.

The voice and its calibration are [Lemus](https://github.com/lemus-dev/lemus)'s
TB-303 (`machines/tb303/core`), in `lemus/` unmodified (commit in
`lemus/COMMIT`). Lemus fitted the parts the schematic leaves open to a real
unit, and checked each stage against ngspice.

There is no CPU and no sequencer: the inputs are the four lines the 303's
CPU drives (GATE, the pitch, ACCENT, SLIDE), as in Lemus's voice mode. So
no ROM is needed.

## Fidelity

These are Lemus's measurements (`docs/model.md` in Lemus), not redone here:
the reference recordings are not public.

The comparison set is Din Sync's 400 single notes from a real TB-303. Each
of CUT OFF, RESONANCE, ENV MOD, DECAY and ACCENT is swept with the other
knobs at five positions, in saw and square. Mean difference from the real
unit, saw / square:

| | LSD | brightness 0-0.1 s | brightness 0.6-1.2 s | resonant peak | level |
|---|---|---|---|---|---|
| The real unit against its own retakes | 2.5 / 2.2 dB | 41 / 60 c | 33 / 30 c | 95 / 43 c | 0.1 dB |
| This voice (the fitted unit) | 3.0 / 2.9 dB | 375 / 392 c | 184 / 174 c | 145 / 135 c | 0.8 dB |
| Roland's TB-303 software | 3.3 / 3.3 dB | 718 / 812 c | 374 / 326 c | 385 / 333 c | 1.8 / 1.6 dB |
| The service notes' parts | 4.6 / 4.7 dB | 495 / 508 c | 406 / 378 c | 619 / 513 c | 1.1 / 1.0 dB |

Note by note, this voice is closer to the real unit than Roland's software:
- on 63 % of the notes for the spectrum;
- on 88 % for the resonant peak.

Pitch is within ±7 cents over five octaves.

## Checked here

- **The UGen is the voice, to the bit.** `tools/page-check.mjs` plays a
  two-bar acid line (accents, slides, rests, 230,400 samples at 48 kHz)
  through `TB303.ar` in norns-js's scsynth. It compares that with the same
  voice built for node (`tools/render.mjs ref`, the same compiler and float
  flags). They are identical up to the last note's tail. There the UGen
  sleeps and gives zeros; the voice still gives 7e-12.
- **Cost.**
  - In WebAssembly under node, at 48 kHz (4× inside): 11.5 to 12.3 % of
    real time while it plays, the same at any knob setting.
  - In norns-js's audio worklet, the acid line looping takes scsynth to
    13 % (peak 14 %).
  - Left with the gate low, it sleeps: 0.35 % against 0.08 % without it.
    Awake and silent, it would cost 9.6 %.
- **Building it costs 68 ms.** That is mostly settling the circuit for
  0.6 s with the gate off, as Lemus does. Make one synth and play it; do not
  make one per note.

## Use

```
TB303.ar(gate, note, accented, slide, retrig,
	tuning, cutoff, resonance, envMod, decay, accent, volume, waveform,
	fullCutOff: 2300, unit: 1)
```

**The lines**
- **`gate`** is high (> 0) while a note sounds; a rising edge starts one.
- **`note`** is a MIDI note number; 36 is C2, 65.4 Hz.
- **`accented`** and **`slide`** are 0 or 1. `retrig` starts a new note
  while the gate stays high.
- The lines may be audio rate, and are then exact to the sample.
- **A step, as the 303 plays it:**
  - the gate is high for the first half of the step, then low;
  - if the step slides into the next, the gate stays high, and the next
    step comes with `slide` 1 and its own note; `slide` stays 1 to the end
    of that step.

**The knobs** are pot rotations, 0 to 1:
- tuning (±700 cents), cutoff, resonance, envMod, decay, accent, volume;
- waveform: 0 saw, 1 square.

**Read once**
- **`fullCutOff`** is how high CUT OFF reaches, in Hz. Units differ there:
  - 2300 is a typical unit, as Lemus ships it;
  - 1200 to 3000 covers the range of units;
  - 0 gives the measured unit's own pot, about 1350 Hz.
- **`unit`**: 0 gives the service notes' parts instead of the fitted unit.

**The output** is the OUTPUT jack, in volts / 2.72. Its peak is about 0.2 at
volume 0.7.

```
SynthDef(\acid, { |out, gate = 0, note = 36, accented = 0, slide = 0|
	var x = TB303.ar(gate, note, accented, slide,
		cutoff: 0.35, resonance: 0.85, envMod: 0.6, decay: 0.45, accent: 0.7);
	Out.ar(out, x ! 2);
}).add;
// a step: ~x.set(\gate, 1, \note, 36, \accented, 1, \slide, 0);
// half a step later: ~x.set(\gate, 0)
```

## Build

| Command | What it does |
|---|---|
| `bash tools/build-render.sh` | builds the voice for node |
| `node tools/render.mjs bench` | measures the cost |
| `node tools/render.mjs ref` | writes the page check's reference |

In norns-js, `SC_GEAR_DIR=<sc-gear>` builds the UGen into scsynth.

## Licence

AGPL-3.0 (`LICENSE`), as Lemus. The TB-303 is Roland's trademark; this is
not affiliated with Roland.
