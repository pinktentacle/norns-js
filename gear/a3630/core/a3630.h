// The Alesis 3630's compressor channel, from its service manual (V1.00e,
// 1997: the master schematic, the parts list and its 2002 BOM). The VCA, the
// op-amp stages, the coupling cap and the noise are dirty630's (Circuit.h,
// GPL-3.0); the control path is the schematic's:
//
//   input buffer U2 -> (sidechain insert J3) -> C11 22u, R8 10k -> 2252 U1:
//     a log-domain RMS detector, ~6 mV/dB, its timing on CAP: R10 1M to -15 V
//     (I_T ~ 15 uA) and S4: C43 22 uF (RMS) or C42 0.1 uF (PEAK).
//     tau = V_T C_T / I_T: 38 ms in RMS (~114 dB/s release), 0.17 ms in PEAK.
//   U2 (pins 5-7): -R16/R17 = -6.67 from the 2252's output, the THRESHOLD
//     pot's offset through R18 100k: -40 mV per dB over threshold.
//   D8 (1N4148) into node N, R120 1k (RATIO) to ground: HARD KNEE, a
//     diode's drop before compression starts, then the full slope (the
//     panel's threshold is taken at that onset). SOFT KNEE puts R83 1k across
//     D8 (the manual's 3.21): compression from ~11 dB under the threshold at
//     half the slope, steepening as D8 conducts: the ratio depends on level.
//     (The schematic's S5 drawing reads the other way round; only this one
//     gives a hard knee at the panel's ratio, and it is the text's.)
//   RATIO: R120's wiper and R213 470 -> U2 (pins 1-3), x3.2.
//   PEAK: ATTACK R19 470 + R121 1MA on C39 47 nF (tau 22 us .. 47 ms; the
//     panel's 0.1 .. 200 ms is ~4.3 tau), then an LM339 as a follower, which
//     only sinks (an open collector): the most reduction wins at once; RELEASE
//     R78 30k + R122 2MA discharge C40 0.47 uF toward no reduction (tau 14 ms
//     .. 0.97 s; the panel's 50 ms .. 3 s is ~3.1 tau).
//   RMS: S4's second pole takes U2's output past both networks.
//   A second sink-only follower (node A: C71 47 nF, pulled up through R76 +
//     R75 ~4.6k: 0.22 ms). R77 100k charges C37 0.22 uF (node D) toward it:
//     22 ms; a third LM339 (pins 10, 11, 13) sinks node D down to 0.68 of
//     node A (R76 / R75): 68 % of more reduction at once, the rest in 22 ms,
//     and less reduction always through the 22 ms. Node D through a follower
//     and R80 620 into the 2150's EC+ (R79 33 to ground, OUTPUT through
//     R81 3.3k): 1.05 dB at EC+ per dB of the ratio's full slope.
//   The gate: a comparator on the sidechain with ~1 dB hysteresis, D9/D10
//     into C45 0.1 uF (R93 4.7k up: 0.47 ms; R89 1M down: 100 ms), the RATE
//     circuit (Q1, C20 1 uF charged through R125 1MA + R87 30k).
//
// Panel values in: threshold dBu, ratio, attack and release as the panel
// marks them (s), output dB, peak/RMS, hard/soft, gate threshold dBu and
// rate (s), stereo link (the two CAP pins tied: the mean-squares averaged).
#pragma once

#include "Circuit.h"

#include <algorithm>
#include <cmath>

namespace a3630 {

using namespace dirty630;

struct Panel {
  double thresholdDbu = 0.0;   // -40 .. +20
  double ratio = 4.0;          // 1 .. ; 1e3 is inf:1
  double attackSec = 0.010;    // 0.0001 .. 0.2 (PEAK)
  double releaseSec = 0.300;   // 0.05 .. 3 (PEAK)
  double outputDb = 0.0;       // -20 .. +20
  bool peak = false;           // PEAK (true) or RMS
  bool soft = false;           // SOFT KNEE
  double gateDbu = -90.0;      // gate threshold; <= -70 off
  double gateRateSec = 0.1;    // 0.02 .. 2
  bool bypass = false;
};

struct Unit {
  double calibDbuAt0dBFS = 18.0; // a full-scale peak at the input, in dBu
  double thump = 0.5, noise = 0.5, mismatch = 0.5;
  bool modded = false;
  bool link = true;               // STEREO: the CAP pins tied
  bool externalSidechain = false; // the key insert (J3)
};

// the parts
constexpr double kVt = 0.02585;           // thermal voltage at 27 C
constexpr double kIt = 15e-6;             // 2252 timing current: R10 1M from ~0 V to -15 V
constexpr double kCtRms = 22e-6, kCtPeak = 0.1e-6;
constexpr double kDetVPerDb = 0.006;      // the 2252's output
constexpr double kRect = 20e3 / 3e3;      // R16 / R17
constexpr double kDiodeIs = 2.52e-9, kDiodeN = 1.752; // 1N4148
constexpr double kRload = 1e3, kR83 = 1e3; // R120 (as a load), R83
constexpr double kDiodeDrop = 0.43;       // D8's drop at ~20 uA: the hard knee's onset on the panel's threshold (V at U2 pin 7)
constexpr double kTauD = 100e3 * 0.22e-6;  // R77, C37
constexpr double kJump = 3148.0 / 4648.0;   // node E: R75 (+ R215 || R214) over R76 + R75 (+ ...)
constexpr double kPullupTau = (1.5e3 + 3e3 + 148.0) * 47e-9; // C71 through R76 + R75
constexpr double kAttackTauPerSec = 1.0 / 4.3, kReleaseTauPerSec = 1.0 / 3.1;
constexpr double kGateHoldTau = 1e6 * 0.1e-6, kGateUpTau = 4.7e3 * 0.1e-6;
constexpr double kGateOpenTau = 270.0 * 1e-6, kGateDepthDb = 80.0;

/** node N for U2's output v7: D8 (anode N, cathode pin 7), R120 to ground, R83 across D8 at SOFT KNEE */
inline double nodeN(double v7, bool r83)
{
  // KCL at N: -vN / Rload = Id(vN - v7) + (r83 ? (vN - v7) / R83 : 0); solved by Newton (monotonic)
  double vN = std::min(0.0, v7 + 0.6);
  for (int it = 0; it < 30; it++) {
    const double vd = vN - v7, e = std::exp(std::min(40.0, vd / (kDiodeN * kVt)));
    const double f = vN / kRload + kDiodeIs * (e - 1.0) + (r83 ? vd / kR83 : 0.0);
    const double df = 1.0 / kRload + kDiodeIs * e / (kDiodeN * kVt) + (r83 ? 1.0 / kR83 : 0.0);
    const double step = f / df;
    vN -= step;
    if (std::abs(step) < 1e-9) break;
  }
  return vN;
}

class Channel {
public:
  void prepare(double fs)
  {
    sampleRate = fs;
    coupling.prepare(0.16, fs);
    outGain.prepare(0.010, fs);
    reset();
  }
  void reset()
  {
    ms = kDbuRef2 * 1e-9;
    attack = hold = node = nodeD = 0.0;
    gateHeld = 0.0; gateDb = 0.0; gateOpen = true;
    coupling.reset();
    outGain.snap();
    reduction = 0.0;
  }
  void setPanel(const Panel& p)
  {
    panel = p;
    const double ct = p.peak ? kCtPeak : kCtRms;
    msCoef = tcCoef(kVt * ct / kIt * tauSpread, sampleRate);
    attackCoef = tcCoef(std::clamp(p.attackSec, 0.0001, 0.2) * kAttackTauPerSec, sampleRate);
    releaseDecay = std::exp(-1.0 / (std::clamp(p.releaseSec, 0.05, 3.0) * kReleaseTauPerSec * sampleRate));
    pullupDecay = std::exp(-1.0 / (kPullupTau * sampleRate));
    dCoef = tcCoef(kTauD, sampleRate);
    gateHoldDecay = std::exp(-1.0 / (kGateHoldTau * sampleRate));
    gateUpCoef = tcCoef(kGateUpTau, sampleRate);
    gateRateCoef = tcCoef(std::clamp(p.gateRateSec, 0.02, 2.0) * 0.5, sampleRate);
    gateOpenCoef = tcCoef(kGateOpenTau, sampleRate);
    outGain.setTarget(dbToLin(p.outputDb));
  }

  /** the 2252: the mean-square of the key (volts), averaged; returns dBu */
  inline double detect(double meanSquare)
  {
    ms += (meanSquare - ms) * msCoef;
    return 10.0 * std::log10(std::max(ms, 1e-18) / kDbuRef2);
  }

  /** the control path for a detected level (dBu) and the key's instantaneous level; returns the gain, dB */
  inline double control(double levelDbu, double keyDbu)
  {
    // U2: -40 mV a dB over the threshold, the knee's diode drop set on the threshold
    const double v7 = -kRect * kDetVPerDb * (levelDbu - panel.thresholdDbu) - kDiodeDrop;
    const double vN = nodeN(v7, panel.soft); // R83 across D8 at SOFT KNEE
    // the reduction it asks for (dB), the RATIO's slope; below the threshold none (the followers only sink)
    const double slope = 1.0 - 1.0 / std::max(1.0, panel.ratio);
    const double target = std::max(0.0, -vN / (kRect * kDetVPerDb)) * slope;
    double c;
    if (panel.peak) {
      attack += (target - attack) * attackCoef;            // R121 / C39
      hold = std::max(attack, hold * releaseDecay);         // the sink-only follower, C40 back to nothing
      c = hold;
    } else {
      c = target;                                           // S4 past both networks
    }
    node = std::max(c, node * pullupDecay);                 // the second follower, C71 (node A)
    nodeD += (node - nodeD) * dCoef;                        // R77 into C37
    nodeD = std::max(nodeD, kJump * node);                  // the third LM339 sinks it to node E
    // the gate: a comparator with hysteresis on the key, held on C45, the RATE ramp
    if (panel.gateDbu > -70.0) {
      const bool above = keyDbu > panel.gateDbu - (gateOpen ? 1.0 : 0.0);
      gateHeld = above ? gateHeld + (1.0 - gateHeld) * gateUpCoef : gateHeld * gateHoldDecay;
      gateOpen = gateHeld > 0.5;
      gateDb += ((gateOpen ? 0.0 : kGateDepthDb) - gateDb) * (gateOpen ? gateOpenCoef : gateRateCoef);
    } else {
      gateDb += (0.0 - gateDb) * gateOpenCoef;
      gateOpen = true;
    }
    reduction = nodeD + gateDb;
    return -reduction;
  }

  /** the audio: the VCA at gainDb, the coupling cap, OUTPUT, the output buffer */
  inline double audio(double v, double gainDb, double noiseV)
  {
    if (panel.bypass) return v;
    double y = vca.process(v, gainDb) + noiseV;
    y = coupling.process(y);
    y *= outGain.next();
    return stage.process(y);
  }

  Panel panel;
  Vca vca;
  OpAmpStage stage;
  double reduction = 0.0;
  double tauSpread = 1.0; // the timing cap's tolerance (mismatch)

private:
  double sampleRate = 48000.0;
  double ms = 0.0, msCoef = 1.0;
  double attack = 0.0, hold = 0.0, node = 0.0, nodeD = 0.0, dCoef = 1.0;
  double attackCoef = 1.0, releaseDecay = 0.0, pullupDecay = 0.0;
  double gateHeld = 0.0, gateDb = 0.0, gateUpCoef = 1.0, gateHoldDecay = 0.0, gateRateCoef = 1.0, gateOpenCoef = 1.0;
  bool gateOpen = true;
  CouplingCap coupling;
  Smoothed outGain;
};

/** the stereo 3630: two channels, one panel (STEREO), the CAP pins tied when linked */
class Compressor {
public:
  void prepare(double fs)
  {
    sampleRate = fs;
    for (auto& c : ch) c.prepare(fs);
    inScale.prepare(0.010, fs);
    applyUnit();
    inScale.snap();
  }
  void reset() { for (auto& c : ch) c.reset(); }
  void setPanel(const Panel& p) { panel = p; for (auto& c : ch) c.setPanel(p); }
  void setUnit(const Unit& u) { unit = u; applyUnit(); for (auto& c : ch) c.setPanel(panel); }

  inline void process(double& left, double& right, double keyL = 0.0, double keyR = 0.0)
  {
    const double s = inScale.next();
    const double vL = ch[0].stage.process(left * s), vR = ch[1].stage.process(right * s);
    const double kL = unit.externalSidechain ? keyL * s : vL, kR = unit.externalSidechain ? keyR * s : vR;
    const double kL2 = kL * kL, kR2 = kR * kR;
    double lvL, lvR;
    if (unit.link) { const double m = 0.5 * (kL2 + kR2); lvL = ch[0].detect(m); lvR = ch[1].detect(m); }
    else { lvL = ch[0].detect(kL2); lvR = ch[1].detect(kR2); }
    const double keyDbL = 20.0 * std::log10(std::max(std::abs(kL), 1e-9) / (kDbuRef * std::sqrt(2.0)));
    const double keyDbR = 20.0 * std::log10(std::max(std::abs(kR), 1e-9) / (kDbuRef * std::sqrt(2.0)));
    double gL, gR;
    if (unit.link) gL = gR = ch[0].control(lvL, std::max(keyDbL, keyDbR)); // the master's control voltage drives both VCAs
    else { gL = ch[0].control(lvL, keyDbL); gR = ch[1].control(lvR, keyDbR); }
    left = ch[0].audio(vL, gL, noiseAmp * nL.next()) / s;
    right = ch[1].audio(vR, gR, noiseAmp * nR.next()) / s;
  }

  double reductionDb() const { return ch[0].reduction; }
  Channel ch[2];

private:
  void applyUnit()
  {
    const double vpeak = kDbuRef * std::sqrt(2.0) * dbToLin(unit.calibDbuAt0dBFS);
    inScale.setTarget(vpeak);
    const double clean = unit.modded ? 0.03 : 1.0, ft = 0.003 * unit.thump * clean, mm = unit.mismatch;
    ch[0].vca.feedthroughVPerDb = ft;
    ch[1].vca.feedthroughVPerDb = ft * (1.0 + 0.6 * mm);
    ch[0].vca.symmetryErr = 0.003 * clean;
    ch[1].vca.symmetryErr = 0.003 * clean * (1.0 + 0.8 * mm);
    ch[1].tauSpread = 1.0 + 0.1 * mm;
    for (auto& c : ch) {
      c.vca.oddBase = 0.010 * clean;
      c.vca.oddPerDb = 0.0045 * clean;
      c.stage.rail = unit.modded ? 14.5 : 13.5;
      c.stage.softStart = unit.modded ? 13.2 : 12.0;
    }
    noiseAmp = unit.noise * kDbuRef * dbToLin(-90.0) * std::sqrt(2.0) * clean;
  }

  double sampleRate = 48000.0;
  Smoothed inScale;
  Panel panel;
  Unit unit;
  double noiseAmp = 0.0;
  Noise nL, nR{0x1234ABCDu};
};

} // namespace a3630
