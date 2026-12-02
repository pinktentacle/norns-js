# juno106

A Juno-60 / Juno-106 for SuperCollider. The engine is the
[Ultramaster KR-106](https://github.com/kayrockscreenprinting/ultramaster_kr106),
wrapped as one UGen, unchanged:

- ten voices, allocated the way the Juno-106's firmware does;
- the DCOs, the IR3109 ladder filter (oversampled, with OTA saturation);
- the envelopes of either model, the LFO with its delay, the arpeggiator,
  portamento;
- the HPF, and the BBD chorus, ngspice-verified by the KR-106 project;
- the 256 factory patches: 128 from the Juno-60's tape dump, 128 from the
  Juno-106's SysEx.

The KR-106 calibrates its curves from hardware measurements and firmware
analysis (its `docs/`).

**GPL-3.0** (`LICENSE`), as the engine is. The rest of sc-gear is MIT.

```supercollider
j = Juno106(s);                  // stereo, bus 0
j.preset("A11 Brass");           // Juno-106 bank (and Juno-106 model)
j.preset("A11 Strings 1", \j60); // Juno-60 bank (and Juno-60 model)
j.noteOn(60, 100); j.noteOff(60);
j.set(\vcfFreq, 0.4, \vcfRes, 0.6, \chorusII, 1);
j.free;
```

Or the UGen directly:

```supercollider
KR106.ar(params, keys)
```

- `params`: the 56 parameters, in the order of `Juno106.paramNames`.
- `keys`: 16 slots, each `[gate, note, velocity]`. A gate going up plays
  its note; going down releases it.

## Parameters

The KR-106 plugin's own, with the same ranges and meanings
(`Juno106.paramNames`, defaults in `Juno106.defaults`).

**Sliders, 0 to 1:**

- `vcfFreq`, `vcfRes`, `vcfEnv`, `vcfLfo`, `vcfKbd`
- `dcoLfo`, `dcoPwm`, `dcoSub`, `dcoNoise`
- `lfoRate`, `lfoDelay`
- `attack`, `decay`, `sustain`, `release`
- `vcaLevel`, `masterVol`
- `portaRate`, `arpRate`
- `benderDco`, `benderVcf`, `benderLfo`

**Switches:**

| Parameter | Values |
|---|---|
| `hpf` | 0 to 3 |
| `pulse`, `saw`, `subOsc` | 0 / 1 |
| `chorusOff`, `chorusI`, `chorusII` | 0 / 1 |
| `octave` | 0 to 2 (16', 8', 4') |
| `pwmMode` | 0 LFO, 1 manual, 2 envelope |
| `vcfEnvInvert` | 0 / 1 |
| `vcaMode` | 0 envelope, 1 gate |
| `lfoMode` | 0 auto, 1 manual |
| `adsrMode` | 0 Juno-60, 1 Juno-106: the model |
| `portaMode` | 0 mono, 1 poly I, 2 poly II |
| `hold`, `arpeggio`, `arpMode`, `arpRange`, `transpose` | |

`bender` and `tuning` run from −1 to 1. The settings are:

- `voices` (6, 8 or 10);
- `oversample` (1, 2 or 4, for the filter);
- `ignoreVelocity`, `monoRetrigger`;
- `oscMode` (0 wavetable, 1 PolyBLEP).

## Verified

`tools/page-juno.mjs` compares, in norns-js, the UGen in scsynth with the
same engine compiled for the page (`tools/render.cpp`, through the same
`plugin/kr106_host.h`).

- On a chord in the Juno-106 model and a resonant lead in the Juno-60 model,
  the two are identical to the sample (largest difference 0).
- One instance takes about 9 to 11 % of the audio thread in norns-js
  (Chrome, desktop; 13 % at peak) with six voices sounding, and 9 % idle:
  the chorus and the noise floor run all the time.

## Building

**Desktop SuperCollider or norns.** Build on the machine that will run it:

```
cmake -S juno106 -B juno106/build-native -DSC_PATH=<SuperCollider source> -DCMAKE_BUILD_TYPE=Release
cmake --build juno106/build-native --config Release
```

Then copy `KR106.scx` (macOS, Windows) or `KR106.so` (Linux, norns) and
`sc/*.sc` into the class library. Not built natively yet.

**norns-js.** Its scsynth is built with
`SC_GEAR_DIR=<this repository> bash tools/sclang/build.sh`, and its UGen
list with `SC_GEAR_DIR=<this repository> node tools/build-ugen-list.mjs --write`.
Without `SC_GEAR_DIR`, both build as before. The three `sc/*.sc` files go
in a script's `lib`.

**The reference renderer**, for node and the page: `bash tools/build-render.sh`
(norns-js's emscripten), then `node tools/render.mjs` and
`node tools/demo.mjs <KR106_Presets_JUCE.h>`, which writes `out/demo.wav`.

## What is not here

The KR-106 plugin's host side:

- MIDI learn, SysEx in and out, host tempo sync, the scope, the user
  preset files;
- the remapping of the VCF and HPF sliders when the model is switched by
  hand. A preset sets them itself.

Note timing is per control block (64 frames), as the plugin takes MIDI per
audio block.

The engine allocates its memory when the synth is created, which on a
desktop server may cost a block or two at that moment. It is quiet
afterwards.

## Sources

- `kr106/`: the KR-106's `Source/DSP`, commit `bc15caee5843`, unmodified
  (`kr106/SOURCE.md`).
- `plugin/kr106_host.h`: its `PluginProcessor.cpp`'s parameter dispatch,
  start sequence, master volume and fade-in.
- `sc/Juno106Presets.sc`: generated from its `Source/KR106_Presets_JUCE.h`.
  `Juno106.preset` converts the patches as the plugin does:
  - sliders over 127;
  - PWM over 105 on the Juno-106;
  - the Juno-106 DCO LFO taper.
