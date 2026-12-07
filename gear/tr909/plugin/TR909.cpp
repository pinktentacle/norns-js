// TR909: the Roland TR-909's voicing board as one SuperCollider UGen. Every
// analog voice is its circuit, run sample by sample from a netlist
// transcribed from the service notes, by Lemus's circuit solver (lemus/core,
// AGPL-3.0, fitted to a real unit); the hi-hat's and cymbals' counters, ROMs
// and latches are their logic, their D/As, VCAs and filters netlists. No CPU
// and no sequencer: the UGen writes the accent DACs and trigger latches as
// the firmware does.
//
// Inputs (see ../sc/TR909.sc):
//   0        trig: a rising edge fires a step (audio rate: at its sample)
//   1        bits: the voices of that step, bd 1, sd 2, lt 4, mt 8, ht 16,
//            rs 32, hc 64, ch 128, cr 256, rd 512, oh 1024; 2048 the step's
//            TOTAL ACCENT
//   2        accents: the voices accented on that step (same bits; BD-HT and
//            CH have an accent, the others only TOTAL ACCENT)
//   3        totalAccent: the TOTAL ACCENT knob, 0..1 (32 positions)
//   4        velocity: 0 the sequencer's codes above; 1..127 a MIDI note's
//            (the firmware's tables, as MIDI IN plays them)
//   5 .. 31  the knobs, pot rotations 0..1: bd tune level attack decay, sd
//            tune level tone snappy, lt tune level decay, mt ..., ht ..., rs
//            level, hc level, hh level, ch decay, oh decay, crash level tune,
//            ride level tune, master volume
//   32       unit: 1 Lemus's fitted unit (AudioRealism's 909), 0 the service
//            notes' parts (read once)
//   33 .. 35 the sample ROMs' buffers (hi-hat C43, crash C42, ride C44):
//            32768 frames, a byte each (0..255); -1 for none, a silent voice
// Outputs: the master L and R, then (with 12 outputs) the ten MULTI OUT jacks
// bd sd lt mt ht rs hc hh cr rd; volts / 10.
//
// The accent DAC codes: code = table[(base + TA) / 2] / 2 (Lemus's
// docs/firmware.md). The hats' and cymbals' table is linear (byte = 2 index);
// the analog voices' (1F80) is an expanding curve known at the points Lemus
// publishes, linear between them here: exact at TA 0, 15, 31 and for the
// velocities it lists, close elsewhere.
//
// AGPL-3.0, like the solver and netlists it runs.

#include <SC_PlugIn.h>

#include <algorithm>
#include <cmath>
#include <cstring>
#include <new>

#include "accent.h"
#include "voiceboard.h"

static InterfaceTable* ft;

namespace {

using namespace tr909;

constexpr int kKnobs = 27, kHits = 11;
constexpr int kInKnobs = 5, kInUnit = kInKnobs + kKnobs, kInRoms = kInUnit + 1, kInputs = kInRoms + 3;

// the hits' order: bd sd lt mt ht rs hc ch cr rd oh (Lemus's tools/voicerun)
constexpr int kDac[kHits] = {1, 2, 3, 4, 5, 6, 6, 7, 8, 8, 7};
constexpr int kReg[kHits] = {9, 9, 9, 9, 9, 10, 10, 10, 10, 10, 10};
constexpr int kBit[kHits] = {1, 2, 3, 4, 5, 1, 6, 2, 4, 5, 2};
using namespace tr909accent;

struct TR909 : public Unit {
  VoiceBoard* board;
  Controls* ctl;
  float knobs[kKnobs];
  float lastTrig;
  int trigLeft;  // samples the triggers stay up
  int trigLen;   // 2 ms
  uint8_t up9, up10; // the trigger bits raised by the last step
  bool romsLoaded[3];
  uint8_t* roms;     // 3 x 32 KB
};

double* field(Controls& c, int i)
{
  double* d[kKnobs] = {&c.bdTune, &c.bdLevel, &c.bdAttack, &c.bdDecay, &c.sdTune, &c.sdLevel, &c.sdTone,
                       &c.sdSnappy, &c.ltTune, &c.ltLevel, &c.ltDecay, &c.mtTune, &c.mtLevel, &c.mtDecay,
                       &c.htTune, &c.htLevel, &c.htDecay, &c.rsLevel, &c.hcLevel, &c.hhLevel, &c.chDecay,
                       &c.ohDecay, &c.crLevel, &c.crTune, &c.rdLevel, &c.rdTune, &c.volume};
  return d[i];
}

bool readControls(TR909* unit, bool force)
{
  bool moved = force;
  for (int i = 0; i < kKnobs; i++) {
    const float v = std::clamp(IN0(kInKnobs + i), 0.f, 1.f);
    if (force || std::abs(v - unit->knobs[i]) > 1e-4f) {
      unit->knobs[i] = v;
      moved = true;
    }
  }
  if (moved)
    for (int i = 0; i < kKnobs; i++) *field(*unit->ctl, i) = unit->knobs[i];
  return moved;
}

// a ROM from its buffer, once it holds 32768 frames; true if any arrived
bool loadRoms(TR909* unit)
{
  bool any = false;
  for (int r = 0; r < 3; r++) {
    if (unit->romsLoaded[r]) continue;
    const float fbuf = IN0(kInRoms + r);
    if (fbuf < 0.f) continue;
    const uint32 bufnum = static_cast<uint32>(fbuf);
    World* world = unit->mWorld;
    if (bufnum >= world->mNumSndBufs) continue;
    const SndBuf* buf = world->mSndBufs + bufnum;
    if (!buf->data || buf->frames < 32768) continue;
    uint8_t* dst = unit->roms + r * 32768;
    for (int i = 0; i < 32768; i++)
      dst[i] = static_cast<uint8_t>(std::clamp(static_cast<int>(std::lround(buf->data[i * buf->channels])), 0, 255));
    unit->romsLoaded[r] = true;
    any = true;
  }
  return any;
}

void fire(TR909* unit, int bits, int accents, float totalAccent, float velocity)
{
  VoiceBoard* b = unit->board;
  const int ta = (bits & 2048) ? std::clamp(static_cast<int>(std::lround(totalAccent * 31)), 0, 31) : 0;
  const int vel = std::clamp(static_cast<int>(std::lround(velocity)), 0, 127);
  uint8_t r9 = b->latch(9), r10 = b->latch(10);
  // the DACs first, then the triggers together, as a step of the firmware
  for (int v = 0; v < kHits; v++) {
    if (!(bits & (1 << v))) continue;
    const int code = vel > 0 ? velocityCode(v, vel) : stepCode(v, (accents >> v) & 1, ta);
    b->write(kDac[v], static_cast<uint8_t>((code & 63) << 1));
    if (v == CH || v == OH) {
      // CLOSED/OPEN before the trigger, high for the closed hat
      r10 = static_cast<uint8_t>((r10 & ~0x08) | (v == OH ? 0 : 0x08));
      b->write(10, r10);
    }
    if (kReg[v] == 9) r9 = static_cast<uint8_t>(r9 | (1u << kBit[v]));
    else r10 = static_cast<uint8_t>(r10 | (1u << kBit[v]));
  }
  b->write(10, r10);
  b->write(9, r9);
  unit->up9 = r9 & 0x3e;
  unit->up10 = r10 & 0x76;
  unit->trigLeft = unit->trigLen;
}

void release(TR909* unit)
{
  VoiceBoard* b = unit->board;
  b->write(9, static_cast<uint8_t>(b->latch(9) & ~unit->up9));
  b->write(10, static_cast<uint8_t>(b->latch(10) & ~unit->up10));
  unit->up9 = unit->up10 = 0;
}

void TR909_next(TR909* unit, int inNumSamples)
{
  VoiceBoard* b = unit->board;
  if (loadRoms(unit)) {
    b->setSampleRoms({unit->romsLoaded[0] ? unit->roms : nullptr, unit->romsLoaded[1] ? unit->roms + 32768 : nullptr,
                      unit->romsLoaded[2] ? unit->roms + 65536 : nullptr});
    b->prepare(SAMPLERATE);
  }
  if (readControls(unit, false)) b->setControls(*unit->ctl);

  const bool audioTrig = INRATE(0) == calc_FullRate;
  const float* trig = IN(0);
  const int bits = std::clamp(static_cast<int>(std::lround(IN0(1))), 0, 0xfff);
  const int accents = std::clamp(static_cast<int>(std::lround(IN0(2))), 0, 0x7ff);
  const float totalAccent = std::clamp(IN0(3), 0.f, 1.f), velocity = IN0(4);
  float* jacks[kVoices];
  const bool withJacks = unit->mNumOutputs >= 2 + kVoices;

  int i = 0;
  while (i < inNumSamples) {
    const float t = audioTrig ? trig[i] : (i == 0 ? trig[0] : unit->lastTrig);
    if (t > 0.f && unit->lastTrig <= 0.f) {
      if (unit->trigLeft > 0) release(unit);
      fire(unit, bits, accents, totalAccent, velocity);
    }
    unit->lastTrig = t;
    int len = inNumSamples - i;
    if (unit->trigLeft > 0) len = std::min(len, unit->trigLeft);
    if (audioTrig)
      for (int k = i + 1; k < i + len; k++)
        if (trig[k] > 0.f && trig[k - 1] <= 0.f) { len = k - i; break; }
    // read before rendering: scsynth may give trig and an output the same wire
    if (audioTrig && len > 1) unit->lastTrig = trig[i + len - 1];
    if (withJacks)
      for (int v = 0; v < kVoices; v++) jacks[v] = OUT(2 + v) + i;
    b->render(OUT(0) + i, OUT(1) + i, len, withJacks ? jacks : nullptr);
    if (unit->trigLeft > 0) {
      unit->trigLeft -= std::min(len, unit->trigLeft);
      if (unit->trigLeft == 0) release(unit);
    }
    i += len;
  }
}

void TR909_Ctor(TR909* unit)
{
  unit->board = nullptr;
  unit->ctl = nullptr;
  unit->roms = nullptr;
  if (unit->mNumInputs < kInputs) {
    Print("TR909: expected %d inputs, got %d\n", kInputs, unit->mNumInputs);
    SETCALC(ft->fClearUnitOutputs);
    ClearUnitOutputs(unit, 1);
    return;
  }
  unit->ctl = new Controls();
  unit->roms = new uint8_t[3 * 32768];
  for (int r = 0; r < 3; r++) unit->romsLoaded[r] = false;
  readControls(unit, true);
  loadRoms(unit);
  unit->board = new VoiceBoard();
  unit->board->setSampleRoms({unit->romsLoaded[0] ? unit->roms : nullptr, unit->romsLoaded[1] ? unit->roms + 32768 : nullptr,
                              unit->romsLoaded[2] ? unit->roms + 65536 : nullptr});
  unit->board->setControls(*unit->ctl);
  unit->board->setCalibration(IN0(kInUnit) > 0.5f ? unitCalibration() : Calibration{});
  unit->board->prepare(SAMPLERATE);
  unit->lastTrig = 0.f;
  unit->trigLeft = 0;
  unit->trigLen = std::max(1, static_cast<int>(std::lround(0.002 * SAMPLERATE)));
  unit->up9 = unit->up10 = 0;
  SETCALC(TR909_next);
  ClearUnitOutputs(unit, 1);
}

void TR909_Dtor(TR909* unit)
{
  delete unit->board;
  delete unit->ctl;
  delete[] unit->roms;
}

} // namespace

PluginLoad(TR909) {
  ft = inTable;
  DefineDtorUnit(TR909);
}
