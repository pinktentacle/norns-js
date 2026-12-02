// A3630: the Alesis 3630 compressor/limiter/gate as one SuperCollider UGen,
// stereo. The control path is the 3630 service manual's master schematic
// (core/a3630.h): the 2252 log-domain RMS detector on its timing caps (22 uF
// RMS, 0.1 uF PEAK), the threshold and the D8 / R83 knee, the ratio, the
// attack RC and the sink-only LM339 followers with the release RC, the gate;
// the VCA (2150), op-amp stages and coupling cap are dirty630's (GPL-3.0).
//
// Inputs (see ../sc/A3630.sc):
//   0, 1     in L, R
//   2, 3     key L, R (the sidechain insert, used when extSC is 1)
//   4        threshold, dBu (-40..+20)
//   5        ratio (1..; 1000 is inf:1)
//   6, 7     attack, release, seconds as the panel marks them (0.0001..0.2,
//            0.05..3; PEAK mode only, as on the unit)
//   8        output, dB
//   9, 10    peak (0/1: 0 is RMS), soft knee (0/1)
//   11, 12   gate threshold dBu (<= -70 off), gate rate seconds
//   13       extSC (0/1)
//   14       bypass (0/1)
//   15       calib: the dBu a full-scale (1.0) peak stands for at the input
//   16..19   thump, noise, mismatch (0..1), modded (0/1: the THAT 2180 swap)
//   20       link (0/1: STEREO, one control voltage for both)
// Outputs: L, R, and the gain reduction in dB (>= 0).
//
// Controls are read once a control block. GPL-3.0, as dirty630.

#include <SC_PlugIn.h>

#include <algorithm>
#include <new>

#include "a3630.h"

static InterfaceTable* ft;

namespace {

constexpr int kInputs = 21;

struct A3630 : public Unit {
  a3630::Compressor* comp;
  float last[kInputs];
};

void apply(A3630* unit, bool force)
{
  bool moved = force;
  for (int i = 4; i < kInputs; i++)
    if (force || IN0(i) != unit->last[i]) { unit->last[i] = IN0(i); moved = true; }
  if (!moved) return;
  const float* v = unit->last;
  a3630::Panel p;
  p.thresholdDbu = std::clamp(v[4], -40.f, 20.f);
  p.ratio = std::max(1.f, v[5]);
  p.attackSec = v[6];
  p.releaseSec = v[7];
  p.outputDb = v[8];
  p.peak = v[9] > 0.5f;
  p.soft = v[10] > 0.5f;
  p.gateDbu = v[11];
  p.gateRateSec = v[12];
  p.bypass = v[14] > 0.5f;
  a3630::Unit u;
  u.externalSidechain = v[13] > 0.5f;
  u.calibDbuAt0dBFS = v[15];
  u.thump = std::clamp(v[16], 0.f, 1.f);
  u.noise = std::clamp(v[17], 0.f, 1.f);
  u.mismatch = std::clamp(v[18], 0.f, 1.f);
  u.modded = v[19] > 0.5f;
  u.link = v[20] > 0.5f;
  unit->comp->setUnit(u);
  unit->comp->setPanel(p);
}

void A3630_next(A3630* unit, int inNumSamples)
{
  apply(unit, false);
  const float *inL = IN(0), *inR = IN(1), *kL = IN(2), *kR = IN(3);
  float *outL = OUT(0), *outR = OUT(1);
  float* gr = unit->mNumOutputs > 2 ? OUT(2) : nullptr;
  a3630::Compressor& c = *unit->comp;
  for (int i = 0; i < inNumSamples; i++) {
    double l = inL[i], r = inR[i];
    c.process(l, r, kL[i], kR[i]);
    outL[i] = static_cast<float>(l);
    outR[i] = static_cast<float>(r);
    if (gr) gr[i] = static_cast<float>(c.reductionDb());
  }
}

void A3630_Ctor(A3630* unit)
{
  unit->comp = nullptr;
  if (unit->mNumInputs < kInputs) {
    Print("A3630: expected %d inputs, got %d\n", kInputs, unit->mNumInputs);
    SETCALC(ft->fClearUnitOutputs);
    ClearUnitOutputs(unit, 1);
    return;
  }
  void* mem = RTAlloc(unit->mWorld, sizeof(a3630::Compressor));
  if (!mem) {
    Print("A3630: not enough real-time memory\n");
    SETCALC(ft->fClearUnitOutputs);
    ClearUnitOutputs(unit, 1);
    return;
  }
  unit->comp = new (mem) a3630::Compressor();
  unit->comp->prepare(SAMPLERATE);
  apply(unit, true);
  unit->comp->reset();
  SETCALC(A3630_next);
  ClearUnitOutputs(unit, 1);
}

void A3630_Dtor(A3630* unit)
{
  if (unit->comp) {
    unit->comp->~Compressor();
    RTFree(unit->mWorld, unit->comp);
  }
}

} // namespace

PluginLoad(A3630) {
  ft = inTable;
  DefineDtorUnit(A3630);
}
