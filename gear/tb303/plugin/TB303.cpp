// TB303: the Roland TB-303's voice as one SuperCollider UGen. Its main board
// from the CPU latch on, modelled part by part from the service notes by
// Lemus (lemus/core, AGPL-3.0, fitted to a real unit): pitch DAC and slide,
// the VCO and its square shaper, the four-pole ladder VCF, the MEG and VEG,
// the accent sweep, the BA662 VCA and the output stage. No CPU and no
// sequencer: the inputs are the CPU's lines, as Lemus's voice mode drives
// them.
//
// Inputs (see ../sc/TB303.sc):
//   0  gate      GATE (> 0 high). A rising edge starts a note.
//   1  note      the pitch the DAC is set to, a MIDI note number (36 is C2,
//                the 303's lowest C)
//   2  accented  ACCENT (> 0 high), read with each change of the lines
//   3  slide     SLIDE (> 0 high): the pitch glides to a new note, GATE held
//   4  retrig    a rising edge starts a new note with GATE already high (two
//                notes touching, no slide); GATE rising does it by itself
//   5 .. 12      the knobs as pot rotations 0..1: tuning, cutoff, resonance,
//                envMod, decay, accent, volume; waveform (0 saw, 1 square)
//   13 fullCutOff  how high CUT OFF reaches, Hz (Lemus's FULL CUT OFF, VR3's
//                law; 2300 as Lemus ships it; 0 the measured unit's own law)
//   14 unit      1 Lemus's fitted unit, 0 the service notes' parts
// 13 and 14 are read once. The lines may be audio rate: they are then read
// at every sample. The knobs are read once a control block.
// Output: the OUTPUT jack, volts / 2.72.
//
// The voice runs at 4x the host rate inside (2, 4 or 8x, whichever reaches
// 176 kHz) and decimates. Built in the constructor: memory from the system
// and the circuit settled for 0.6 s with the gate off (tens of ms of work).
// It sleeps as Lemus's plugin does: gate low, output under -120 dB for
// 100 ms and the envelopes at rest; any change of the lines or knobs wakes it.
//
// AGPL-3.0, like the voice it runs.

#include <SC_PlugIn.h>

#include <algorithm>
#include <cmath>

#include "midi.h"
#include "voice.h"

static InterfaceTable* ft;

namespace {

using namespace tb303;

enum { kGate, kNote, kAccented, kSlide, kRetrig, kKnob0, kWaveform = kKnob0 + 7, kTop, kUnit, kInputs };
constexpr int kKnobs = 8;  // seven pots and the waveform switch

struct TB303 : public Unit {
  Voice* voice;
  Controls ctl;
  float knobs[kKnobs];
  CpuLines lines;
  unsigned triggers;
  float lastRetrig;
  // sleep (Lemus's plugin, renderVoice)
  bool asleep;
  int quiet;
  double quietMeg, quietSweep, quietVeg;
};

// The knob inputs into the Controls; true if any moved.
bool readKnobs(TB303* unit, bool force)
{
  bool moved = force;
  for (int i = 0; i < kKnobs; i++) {
    const float v = std::clamp(IN0(kKnob0 + i), 0.f, 1.f);
    if (force || v != unit->knobs[i]) {
      unit->knobs[i] = v;
      moved = true;
    }
  }
  if (!moved) return false;
  Controls& c = unit->ctl;
  const float* k = unit->knobs;
  c.tuning = k[0];
  c.cutoff = k[1];
  c.resonance = k[2];
  c.envMod = k[3];
  c.decay = k[4];
  c.accent = k[5];
  c.volume = k[6];
  c.square = k[7] > 0.5f;
  return true;
}

inline float in(TB303* unit, int idx, int i)
{
  return INRATE(idx) == calc_FullRate ? IN(idx)[i] : IN0(idx);
}

void wake(TB303* unit)
{
  unit->asleep = false;
  unit->quiet = 0;
}

void renderVoice(TB303* unit, float* out, int n)
{
  if (n <= 0) return;
  if (unit->asleep) {
    std::fill(out, out + n, 0.f);
    return;
  }
  unit->voice->render(out, n);
}

// After a block: the plugin's sleep test.
void maybeSleep(TB303* unit, const float* out, int n, bool gateSeen)
{
  if (unit->asleep) return;
  float peak = 0.f;
  for (int i = 0; i < n; i++) peak = std::max(peak, std::abs(out[i]));
  if (gateSeen || peak > 1e-6f) {
    unit->quiet = 0;
    return;
  }
  const Voice::Probe p = unit->voice->probe();
  if (unit->quiet == 0) {
    unit->quietMeg = p.meg;
    unit->quietSweep = p.accentSweep;
    unit->quietVeg = p.veg;
  }
  unit->quiet += n;
  if (unit->quiet < static_cast<int>(0.1 * SAMPLERATE)) return;
  if (std::abs(p.meg - unit->quietMeg) > 1e-4 || std::abs(p.accentSweep - unit->quietSweep) > 1e-4 ||
      std::abs(p.veg - unit->quietVeg) > 1e-9) {
    // still settling: watch the next 100 ms
    unit->quietMeg = p.meg;
    unit->quietSweep = p.accentSweep;
    unit->quietVeg = p.veg;
    unit->quiet = n;
    return;
  }
  unit->asleep = true;
}

void TB303_next(TB303* unit, int inNumSamples)
{
  Voice* v = unit->voice;
  if (readKnobs(unit, false)) {
    v->setControls(unit->ctl);
    wake(unit);
  }
  float* out = OUT(0);
  const bool perSample = INRATE(kGate) == calc_FullRate || INRATE(kNote) == calc_FullRate ||
                         INRATE(kAccented) == calc_FullRate || INRATE(kSlide) == calc_FullRate ||
                         INRATE(kRetrig) == calc_FullRate;
  const int scan = perSample ? inNumSamples : 1;
  bool gateSeen = unit->lines.gate;
  int done = 0;
  for (int i = 0; i < scan; i++) {
    CpuLines l;
    l.gate = in(unit, kGate, i) > 0.f;
    l.note = std::clamp(static_cast<int>(std::lround(in(unit, kNote, i))), 0, 127);
    l.accent = in(unit, kAccented, i) > 0.f;
    l.slide = in(unit, kSlide, i) > 0.f;
    const float r = in(unit, kRetrig, i);
    const bool retrig = r > 0.f && unit->lastRetrig <= 0.f;
    unit->lastRetrig = r;
    const CpuLines& was = unit->lines;
    if (!retrig && l.gate == was.gate && l.note == was.note && l.accent == was.accent && l.slide == was.slide)
      continue;
    // the lines change at sample i: render up to it, then set them
    renderVoice(unit, out + done, i - done);
    done = i;
    if (l.gate && (!was.gate || retrig)) ++unit->triggers;
    unit->lines = l;
    v->setLines(l, unit->triggers);
    gateSeen = gateSeen || l.gate;
    wake(unit);
  }
  renderVoice(unit, out + done, inNumSamples - done);
  maybeSleep(unit, out, inNumSamples, gateSeen);
}

void TB303_Ctor(TB303* unit)
{
  unit->voice = nullptr;
  if (unit->mNumInputs < kInputs) {
    Print("TB303: expected %d inputs, got %d\n", kInputs, unit->mNumInputs);
    SETCALC(ft->fClearUnitOutputs);
    ClearUnitOutputs(unit, 1);
    return;
  }
  Calibration cal = IN0(kUnit) > 0.5f ? unitCalibration() : Calibration{};
  const double top = IN0(kTop);
  if (top > 0) {
    // CUT OFF's share of its track at mid rotation that puts full CUT OFF at top Hz (it falls
    // as the share rises), by bisection, as Lemus's tb303render --top.
    double lo = 0.003, hi = 0.6;
    for (int it = 0; it < 50; ++it) {
      cal.cutoffTaperMid = std::sqrt(lo * hi);
      (fullCutOffHz(cal) > top ? lo : hi) = cal.cutoffTaperMid;
    }
  }
  unit->ctl = Controls();
  readKnobs(unit, true);
  unit->voice = new Voice();
  unit->voice->setCalibration(cal);
  unit->voice->setControls(unit->ctl);
  unit->voice->prepare(SAMPLERATE);
  unit->lines = CpuLines();
  unit->triggers = 0;
  unit->lastRetrig = 0.f;
  unit->asleep = false;
  unit->quiet = 0;
  unit->quietMeg = unit->quietSweep = unit->quietVeg = 0;
  SETCALC(TB303_next);
  ClearUnitOutputs(unit, 1);
}

void TB303_Dtor(TB303* unit)
{
  delete unit->voice;
}

} // namespace

PluginLoad(TB303) {
  ft = inTable;
  DefineDtorUnit(TB303);
}
