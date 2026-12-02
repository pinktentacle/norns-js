// KR106: the Ultramaster KR-106 (a Juno-6 / Juno-60 / Juno-106 model) as
// one SuperCollider UGen. The whole synthesizer runs inside it as the plugin
// runs it: ten voices allocated the way the Juno-106's firmware does, the
// DCOs, the IR3109 filter, the envelopes, the LFO, the arpeggiator, the HPF
// and the BBD chorus. Stereo out.
//
// Inputs (see ../sc/KR106.sc):
//   0 .. 55    the plugin's 56 parameters, in its order (kr106_host.h)
//   56 ..      16 key slots of three inputs each: gate, MIDI note, velocity
//              (0..127). A gate going up plays its note; going down releases
//              it; a new note under a held gate is a release and a press.
// Inputs are read once per control block, as a plugin reads its MIDI and
// parameters once per audio block.
//
// GPL-3.0, like the engine.

#include <SC_PlugIn.h>

#include <cmath>
#include <new>

#include "kr106_host.h"

static InterfaceTable* ft;

namespace {

constexpr int kNumParams = kr106host::kNumParams;
constexpr int kSlots = 16;

struct KR106 : public Unit {
  kr106host::Host* host;
  float lastGate[kSlots];
  int slotNote[kSlots];
};

void KR106_next(KR106* unit, int inNumSamples)
{
  kr106host::Host* h = unit->host;
  for (int i = 0; i < kNumParams; i++) h->set(i, IN0(i));
  // releases first, so a slot handed straight to another key plays it
  for (int s = 0; s < kSlots; s++) {
    const int base = kNumParams + 3 * s;
    const float gate = IN0(base);
    const int note = static_cast<int>(std::lround(IN0(base + 1)));
    const bool was = unit->lastGate[s] > 0.f, is = gate > 0.f;
    if (was && (!is || note != unit->slotNote[s])) {
      h->noteOff(unit->slotNote[s]);
      if (!is) unit->slotNote[s] = -1;
    }
  }
  for (int s = 0; s < kSlots; s++) {
    const int base = kNumParams + 3 * s;
    const float gate = IN0(base);
    const int note = static_cast<int>(std::lround(IN0(base + 1)));
    const bool was = unit->lastGate[s] > 0.f, is = gate > 0.f;
    if (is && (!was || note != unit->slotNote[s])) {
      int vel = static_cast<int>(std::lround(IN0(base + 2)));
      vel = vel < 1 ? 1 : vel > 127 ? 127 : vel;
      h->noteOn(note, vel);
      unit->slotNote[s] = note;
    }
    unit->lastGate[s] = gate;
  }
  h->process(OUT(0), OUT(1), inNumSamples);
}

void KR106_Ctor(KR106* unit)
{
  unit->host = nullptr;
  if (unit->mNumInputs < kNumParams + 3 * kSlots) {
    Print("KR106: expected %d inputs, got %d\n", kNumParams + 3 * kSlots, unit->mNumInputs);
    SETCALC(ft->fClearUnitOutputs);
    ClearUnitOutputs(unit, 1);
    return;
  }
  void* mem = RTAlloc(unit->mWorld, sizeof(kr106host::Host));
  if (!mem) {
    Print("KR106: not enough real-time memory\n");
    SETCALC(ft->fClearUnitOutputs);
    ClearUnitOutputs(unit, 1);
    return;
  }
  unit->host = new (mem) kr106host::Host();
  float initial[kNumParams];
  for (int i = 0; i < kNumParams; i++) initial[i] = IN0(i);
  unit->host->prepare(SAMPLERATE, BUFLENGTH, initial);
  for (int s = 0; s < kSlots; s++) { unit->lastGate[s] = 0.f; unit->slotNote[s] = -1; }
  SETCALC(KR106_next);
  ClearUnitOutputs(unit, 1);
}

void KR106_Dtor(KR106* unit)
{
  if (unit->host) {
    unit->host->~Host();
    RTFree(unit->mWorld, unit->host);
  }
}

} // namespace

PluginLoad(KR106) {
  ft = inTable;
  DefineDtorUnit(KR106);
}
