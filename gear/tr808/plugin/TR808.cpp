// TR808: the Roland TR-808's voicing board as one SuperCollider UGen. Every
// voice is its circuit, run sample by sample from a netlist transcribed from
// the service notes, by Lemus's circuit solver (lemus/core, AGPL-3.0, fitted
// to a real unit). No CPU and no sequencer: the trigger and the instrument
// data are the CPU's lines, as Lemus's voice mode drives them.
//
// Inputs (see ../sc/TR808.sc):
//   0        trig: a rising edge fires a step (audio rate: at its sample)
//   1        bits: the instrument data at that edge, a voice per bit
//            (bd 1, sd 2, lt 4, mt 8, ht 16, rs 32, cp 64, cb 128, cy 256,
//            oh 512, ch 1024) and ACCENT 2048
//   2 .. 24  the knobs as dial marks 0..1 (the panel's 0..10 / 10): accent,
//            bd level tone decay, sd level tone snappy, lt level tuning, mt
//            level tuning, ht level tuning, rs level, cp level, cb level, cy
//            level tone decay, oh level decay, ch level, master volume
//   25 .. 29 the switches lc mc hc cl ma (0/1): congas, claves, maracas
//   30       unit: 1 Lemus's fitted unit (Michael Fischer's 808), 0 the
//            service notes' parts (read once)
// Outputs: the master HI out, then (with 12 outputs) the eleven MULTI OUT
// jacks bd sd lt mt ht rs cp cb cy oh ch; volts / 10.
//
// Knobs are read once a control block; a move rebuilds the voice's circuit
// matrices (Lemus's setControls), so sweep them gently. The board is built
// in the constructor (memory from the system, a few ms of work).
//
// AGPL-3.0, like the solver and netlists it runs.

#include <SC_PlugIn.h>

#include <algorithm>
#include <cmath>
#include <new>

#include "voiceboard.h"

static InterfaceTable* ft;

namespace {

using namespace tr808;

constexpr int kKnobs = 23, kSwitches = 5, kInputs = 2 + kKnobs + kSwitches + 1;

struct TR808 : public Unit {
  VoiceBoard* board;
  Controls* ctl;
  float knobs[kKnobs + kSwitches];
  float lastTrig;
  int pulseLeft;          // samples the step pulse still stays up
  int holdLeft;           // samples the data still stays on the lines
  uint16_t data;
  int hold;               // 1.2 ms in samples
};

double* field(Controls& c, int i)
{
  double* d[kKnobs] = {&c.accent, &c.bdLevel, &c.bdTone, &c.bdDecay, &c.sdLevel, &c.sdTone, &c.sdSnappy,
                       &c.ltLevel, &c.ltTuning, &c.mtLevel, &c.mtTuning, &c.htLevel, &c.htTuning, &c.rsLevel,
                       &c.cpLevel, &c.cbLevel, &c.cyLevel, &c.cyTone, &c.cyDecay, &c.ohLevel, &c.ohDecay,
                       &c.chLevel, &c.volume};
  return d[i];
}

// the knob inputs into the Controls; true if any moved
bool readControls(TR808* unit, bool force)
{
  bool moved = force;
  for (int i = 0; i < kKnobs + kSwitches; i++) {
    const float v = std::clamp(IN0(2 + i), 0.f, 1.f);
    if (force || std::abs(v - unit->knobs[i]) > 1e-4f) {
      unit->knobs[i] = v;
      moved = true;
    }
  }
  if (!moved) return false;
  Controls& c = *unit->ctl;
  for (int i = 0; i < kKnobs; i++) *field(c, i) = unit->knobs[i];
  const float* s = unit->knobs + kKnobs;
  c.lc = s[0] > 0.5f; c.mc = s[1] > 0.5f; c.hc = s[2] > 0.5f; c.cl = s[3] > 0.5f; c.ma = s[4] > 0.5f;
  return true;
}

void TR808_next(TR808* unit, int inNumSamples)
{
  VoiceBoard* b = unit->board;
  if (readControls(unit, false)) b->setControls(*unit->ctl);

  const bool audioTrig = INRATE(0) == calc_FullRate;
  const float* trig = IN(0);
  const int bits = std::clamp(static_cast<int>(std::lround(IN0(1))), 0, 0xfff);
  float* jacks[kVoices];
  const bool withJacks = unit->mNumOutputs >= 1 + kVoices;

  int i = 0;
  while (i < inNumSamples) {
    // a rising edge at sample i starts a step: the pulse for 2 samples, the data for 1.2 ms
    const float t = audioTrig ? trig[i] : (i == 0 ? trig[0] : unit->lastTrig);
    if (t > 0.f && unit->lastTrig <= 0.f) {
      unit->pulseLeft = 2;
      unit->holdLeft = unit->hold;
      unit->data = static_cast<uint16_t>(unit->data | bits);
    }
    unit->lastTrig = t;
    // how long the lines stay as they are
    int len = inNumSamples - i;
    if (unit->pulseLeft > 0) len = std::min(len, unit->pulseLeft);
    else if (unit->holdLeft > 0) len = std::min(len, unit->holdLeft);
    if (audioTrig) {
      // up to the next rising edge
      for (int k = i + 1; k < i + len; k++)
        if (trig[k] > 0.f && trig[k - 1] <= 0.f) { len = k - i; break; }
    }
    // read before rendering: scsynth may give trig and an output the same wire
    if (audioTrig && len > 1) unit->lastTrig = trig[i + len - 1];
    b->setLines(unit->pulseLeft > 0, unit->holdLeft > 0 ? unit->data : uint16_t(0));
    if (withJacks)
      for (int v = 0; v < kVoices; v++) jacks[v] = OUT(1 + v) + i;
    b->render(OUT(0) + i, len, withJacks ? jacks : nullptr);
    if (unit->pulseLeft > 0) unit->pulseLeft -= std::min(len, unit->pulseLeft);
    if (unit->holdLeft > 0) {
      unit->holdLeft -= std::min(len, unit->holdLeft);
      if (unit->holdLeft == 0) unit->data = 0;
    }
    i += len;
  }
}

void TR808_Ctor(TR808* unit)
{
  unit->board = nullptr;
  unit->ctl = nullptr;
  if (unit->mNumInputs < kInputs) {
    Print("TR808: expected %d inputs, got %d\n", kInputs, unit->mNumInputs);
    SETCALC(ft->fClearUnitOutputs);
    ClearUnitOutputs(unit, 1);
    return;
  }
  unit->ctl = new Controls();
  readControls(unit, true);
  unit->board = new VoiceBoard();
  unit->board->setControls(*unit->ctl);
  unit->board->setCalibration(IN0(kInputs - 1) > 0.5f ? unitCalibration() : Calibration{});
  unit->board->prepare(SAMPLERATE);
  unit->lastTrig = 0.f;
  unit->pulseLeft = unit->holdLeft = 0;
  unit->data = 0;
  unit->hold = std::max(1, static_cast<int>(std::lround(0.0012 * SAMPLERATE)));
  SETCALC(TR808_next);
  ClearUnitOutputs(unit, 1);
}

void TR808_Dtor(TR808* unit)
{
  delete unit->board;
  delete unit->ctl;
}

} // namespace

PluginLoad(TR808) {
  ft = inTable;
  DefineDtorUnit(TR808);
}
