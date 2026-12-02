# A3630

The Alesis 3630 compressor/limiter/gate as one SuperCollider UGen, stereo.

The control path follows the 3630 service manual (V1.00e, 1997: the master
schematic, the parts list and the 2002 BOM). The 2150 VCA, the op-amp
stages, the coupling cap and the noise floor are
[dirty630](https://github.com/minusro/dirty630)'s (`dirty630/`, commit in
`dirty630/COMMIT`, GPL-3.0). dirty630 was written without the schematic;
its detector, knee and timing are replaced here.

## The control path, from the schematic (`core/a3630.h`)

- **Detector.** A dbx 2252 log-domain RMS detector, about 6 mV per dB. Its
  timing is on the CAP pin: R10 1 MΩ to −15 V (I_T about 15 µA). The
  PEAK/RMS switch S4 chooses the cap: C43 22 µF in RMS (the schematic
  prints 0.22 µF; both BOMs say 22 µF electrolytic), C42 0.1 µF in PEAK.
  τ = V_T·C_T/I_T: 38 ms in RMS (release about 114 dB/s, the classic dbx
  figure), 0.17 ms in PEAK.
- **Threshold.** U2 gains the 2252's output by −R16/R17 = −6.67, offset by
  the THRESHOLD pot through R18 100 kΩ: −40 mV per dB over the threshold.
- **Knee.** D8 into R120 (1 kΩ): HARD KNEE, a diode's drop, then the full
  slope. SOFT KNEE adds R83 1 kΩ across D8: compression from about 11 dB
  under the threshold at half the slope, steeper as D8 conducts, so the
  ratio depends on the level.
- **Ratio.** R120's wiper and R213, then U2 ×3.2. At the full slope the
  loop gives 1.05 dB at the VCA's EC+ per dB over, so ∞:1 is reachable.
- **PEAK timing.**
  - Attack: R19 + R121 (1 MA) on C39 47 nF, τ 22 µs to 47 ms. The panel's
    0.1 to 200 ms is about 4.3 τ.
  - Then an LM339 as a follower. It only sinks (open collector), so more
    reduction wins at once.
  - Release: R78 + R122 (2 MA) discharge C40 0.47 µF toward no reduction,
    τ 14 ms to 0.97 s. The panel's 50 ms to 3 s is about 3.1 τ.
  - RMS mode takes U2's output past both networks, as on the unit, where
    ATTACK and RELEASE do nothing.
- **The 3630's own dual time constant.**
  - C37 (0.22 µF) is charged through R77 (100 kΩ) toward the second
    follower: 22 ms.
  - A third LM339 sinks it to 68 % (R76/R75) of the second follower's level
    at once.
  - So more reduction comes 68 % at once and the rest in 22 ms, and less
    reduction always goes through the 22 ms. C37 drives the VCA (R80
    620 Ω into EC+, R79 33 Ω to ground, OUTPUT through R81).
- **Gate.** A comparator on the sidechain with about 1 dB of hysteresis.
  The hold is on C45 (0.47 ms up, R89 1 MΩ: 100 ms down). The RATE ramp is
  C20 1 µF through R125 + R87.
- **Stereo.** The two 2252s' CAP pins are tied (T1): the mean-squares are
  averaged, and the master's control voltage drives both VCAs.

The service manual's text (3.21) says SOFT KNEE adds R83, while the
schematic's S5 drawing reads the other way round. This follows the text:
it is the reading that gives a hard knee at the panel's ratio.

## Measured on the model (`tools/test.mjs`)

These are checks of the model against the panel and the specs, not against a
real 3630. No recording of one has been found to compare with.

- **Static, 1 kHz, threshold 0 dBu.** The hard knee comes in at the
  threshold. At ∞:1 the slope is about 0.85 from 5 to 15 dB over: the
  diode's logarithm. The soft knee starts about 10 dB earlier.
- **PEAK, a 20 dB step at ∞:1.** About 17 dB of reduction. 90 % of it in
  26 ms at ATTACK 0.1 ms: 68 % at once, then the 22 ms. 136 ms at ATTACK
  200 ms. Release to 10 %: 74 ms at 50 ms, 248 ms at 300 ms, 2.25 s at 3 s.
- **RMS.** 90 % in about 75 ms, released in about 180 ms, program
  dependent.

## Use

```
A3630.ar(in, sidechain: nil, threshold: 0, ratio: 4, attack: 0.01, release: 0.3,
    output: 0, peak: 0, soft: 0, gateThreshold: -70, gateRate: 0.1, bypass: 0,
    calib: 18, thump: 0.5, noise: 0.5, mismatch: 0.5, modded: 0, link: 1)
```

- **Outputs:** `[L, R, gain reduction in dB]`.
- **Times:** `attack` and `release` are in seconds, as the panel marks them.
- **`calib`:** the dBu that a full-scale peak stands for.
- **The unit's faults:** `thump` (control feedthrough), `noise` and
  `mismatch` are dirty630's. `modded` is the THAT 2180 chip swap.

For node there is `tools/build-render.sh` (WebAssembly), `tools/render.mjs`
and `tools/test.mjs`. In norns-js, `SC_GEAR_DIR=<sc-gear>` builds it into
scsynth.

## Licence

GPL-3.0 (`LICENSE`), as dirty630. Alesis and 3630 are inMusic's trademarks;
this is not affiliated with them. The service manual is Alesis's and is not
included.
