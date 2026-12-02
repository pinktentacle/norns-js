// TR909R: the TR-909's analog voices rendered ahead. The full voicing board
// (Lemus's circuit solver, as TR909) runs in the background, a slice of it
// each control block, and renders each analog voice's hit, at the knobs as
// they are and at each accent code the steps can ask for, into memory; a
// step then plays those renders. A knob move renders its voice again; the
// last render plays until the new one is ready.
//
// For where the full board can't keep up in real time (a browser's audio
// worklet). What it gives up: a hit landing on its own voice's ring is the
// render cut by 2 ms and restarted, where the board would retrigger the
// ringing circuit; and voices are summed as rendered alone.
//
// Inputs (see ../sc/TR909R.sc): 0 trig, 1 bits (bd sd lt mt ht rs hc on bits
// 0-6; 2048 TOTAL ACCENT), 2 accents, 3 totalAccent (0..1), 4..30 the knobs
// as TR909's (the hats' and cymbals' are ignored), 31 unit, 32 render: host
// samples rendered a control block (64: as fast as real time).
// Outputs: L, R, and the number of renders not done yet.
//
// AGPL-3.0, like the solver and netlists it runs.

#include <SC_PlugIn.h>

#include <algorithm>
#include <array>
#include <cmath>
#include <vector>

#include "accent.h"
#include "voiceboard.h"

static InterfaceTable* ft;

namespace {

using namespace tr909;
using namespace tr909accent;

constexpr int kKnobs = 27, kAnalog = 7, kCodes = 4;
constexpr int kInKnobs = 4, kInUnit = kInKnobs + kKnobs, kInRender = kInUnit + 1, kInputs = kInRender + 1;
constexpr int kDac[kAnalog] = {1, 2, 3, 4, 5, 6, 6};
constexpr int kReg[kAnalog] = {9, 9, 9, 9, 9, 10, 10};
constexpr int kBit[kAnalog] = {1, 2, 3, 4, 5, 1, 6};
// the knobs each voice's render depends on (Controls order), and the master volume
constexpr int kVoiceOf[kKnobs] = {BD, BD, BD, BD, SD, SD, SD, SD, LT, LT, LT, MT, MT, MT, HT, HT, HT, RS, HC,
                                  -1, -1, -1, -1, -1, -1, -1, -2};

struct Render {
  int code = -1;          // the accent code it was rendered at
  unsigned version = 0;   // the voice's knobs it was rendered with
  std::vector<float> l, r;
};

struct Slot {             // a voice at one of its codes: the render that plays, the one being made
  Render ready, next;
  bool wanted = false;
  bool nextDone = false;  // next is finished, waiting for ready to stop playing
};

struct Playing {
  const Render* render = nullptr;
  int pos = 0;
  const Render* fading = nullptr;
  int fadePos = 0, fadeLeft = 0;
};

struct TR909R : public Unit {
  VoiceBoard* board;
  Controls* ctl;
  float knobs[kKnobs];
  unsigned version[kAnalog];       // bumped when a voice's knobs move
  int quiet[kAnalog];              // blocks since its knobs last moved
  Slot (*slots)[kCodes];           // [kAnalog][kCodes]
  Playing play[kAnalog];
  // the render in progress
  int rv, rc;                      // voice, slot; rv < 0: none
  int rLen, rTrig, rSettle;
  float lastTrig;
  int ta;
  float* scratchL;
  float* scratchR;
};

double* field(Controls& c, int i)
{
  double* d[kKnobs] = {&c.bdTune, &c.bdLevel, &c.bdAttack, &c.bdDecay, &c.sdTune, &c.sdLevel, &c.sdTone,
                       &c.sdSnappy, &c.ltTune, &c.ltLevel, &c.ltDecay, &c.mtTune, &c.mtLevel, &c.mtDecay,
                       &c.htTune, &c.htLevel, &c.htDecay, &c.rsLevel, &c.hcLevel, &c.hhLevel, &c.chDecay,
                       &c.ohDecay, &c.crLevel, &c.crTune, &c.rdLevel, &c.rdTune, &c.volume};
  return d[i];
}

// the codes a voice's steps can ask for: plain and accented, without and with TOTAL ACCENT
int codeOf(int v, int slot, int ta)
{
  const bool accented = slot & 1, total = slot & 2;
  return stepCode(v, accented, total ? ta : 0);
}

void readKnobs(TR909R* unit, bool force)
{
  for (int i = 0; i < kKnobs; i++) {
    const float v = std::clamp(IN0(kInKnobs + i), 0.f, 1.f);
    if (!force && std::abs(v - unit->knobs[i]) <= 1e-4f) continue;
    unit->knobs[i] = v;
    const int owner = kVoiceOf[i];
    if (owner == -1) continue;
    for (int a = 0; a < kAnalog; a++)
      if (owner == -2 || owner == a) { unit->version[a]++; unit->quiet[a] = 0; }
  }
  for (int i = 0; i < kKnobs; i++) *field(*unit->ctl, i) = unit->knobs[i];
}

// the next render to make: a wanted slot whose ready render is missing or stale, its knobs at rest
bool pickRender(TR909R* unit)
{
  int best = -1, bestSlot = 0, bestScore = 1 << 30;
  for (int v = 0; v < kAnalog; v++) {
    if (unit->quiet[v] < 30) continue; // knobs still moving
    for (int s = 0; s < kCodes; s++) {
      const Slot& sl = unit->slots[v][s];
      if (!sl.wanted) continue;
      const int code = codeOf(v, s, unit->ta);
      if (sl.nextDone && sl.next.version == unit->version[v] && sl.next.code == code) continue;
      const bool missing = sl.ready.l.empty(), stale = sl.ready.version != unit->version[v] || sl.ready.code != code;
      if (!missing && !stale) continue;
      const int score = (missing ? 0 : 100) + s; // missing ones first, plain before accented
      if (score < bestScore) { bestScore = score; best = v; bestSlot = s; }
    }
  }
  if (best < 0) return false;
  unit->rv = best;
  unit->rc = bestSlot;
  unit->slots[best][bestSlot].nextDone = false;
  Render& n = unit->slots[best][bestSlot].next;
  n.code = codeOf(best, bestSlot, unit->ta);
  n.version = unit->version[best];
  n.l.clear();
  n.r.clear();
  unit->rLen = 0;
  unit->rTrig = -1;
  unit->rSettle = 0;
  unit->board->setControls(*unit->ctl);
  return true;
}

// a slice of rendering: n host samples of the board
void renderSlice(TR909R* unit, int n)
{
  VoiceBoard* b = unit->board;
  const int sr = static_cast<int>(SAMPLERATE);
  while (n > 0) {
    if (unit->rv < 0 && !pickRender(unit)) {
      // nothing to make: let the board settle while it still rings
      if (!b->asleep()) { const int k = std::min(n, 64); b->render(unit->scratchL, unit->scratchR, k); n -= k; continue; }
      return;
    }
    const int v = unit->rv;
    Render& nx = unit->slots[v][unit->rc].next;
    if (nx.version != unit->version[v]) { unit->rv = -1; continue; } // its knobs moved: start again later
    if (unit->rTrig < 0) {
      // the board must be at rest before the hit
      if (!b->asleep()) { const int k = std::min(n, 64); b->render(unit->scratchL, unit->scratchR, k); n -= k; continue; }
      b->write(kDac[v], static_cast<uint8_t>((nx.code & 63) << 1));
      b->write(kReg[v], static_cast<uint8_t>(b->latch(kReg[v]) | (1u << kBit[v])));
      unit->rTrig = std::max(1, sr / 500); // 2 ms
    }
    const int k = std::min({n, 64, unit->rTrig > 0 ? unit->rTrig : 64});
    b->render(unit->scratchL, unit->scratchR, k);
    nx.l.insert(nx.l.end(), unit->scratchL, unit->scratchL + k);
    nx.r.insert(nx.r.end(), unit->scratchR, unit->scratchR + k);
    unit->rLen += k;
    n -= k;
    if (unit->rTrig > 0) {
      unit->rTrig -= k;
      if (unit->rTrig == 0) {
        b->write(kReg[v], static_cast<uint8_t>(b->latch(kReg[v]) & ~(1u << kBit[v])));
        unit->rTrig = 0;
      }
    }
    // done when the voice sleeps (after 20 ms), or at 4 s
    const bool done = (unit->rLen > sr / 50 && !b->voiceAwake(Voice(v))) || unit->rLen >= 4 * sr;
    if (done) {
      // trim the silent end
      int end = static_cast<int>(nx.l.size());
      while (end > 0 && std::abs(nx.l[end - 1]) < 1e-6f && std::abs(nx.r[end - 1]) < 1e-6f) end--;
      nx.l.resize(end);
      nx.r.resize(end);
      // a playing render keeps its memory until it ends: the swap waits for it
      unit->slots[v][unit->rc].nextDone = true;
      unit->rv = -1;
    }
  }
}

int pending(TR909R* unit)
{
  int n = 0;
  for (int v = 0; v < kAnalog; v++)
    for (int s = 0; s < kCodes; s++) {
      const Slot& sl = unit->slots[v][s];
      const int code = codeOf(v, s, unit->ta);
      if (sl.nextDone && sl.next.version == unit->version[v] && sl.next.code == code) continue;
      if (sl.wanted && (sl.ready.l.empty() || sl.ready.version != unit->version[v] || sl.ready.code != code)) n++;
    }
  return n;
}

void TR909R_next(TR909R* unit, int inNumSamples)
{
  readKnobs(unit, false);
  for (int v = 0; v < kAnalog; v++) unit->quiet[v]++;
  const int ta = std::clamp(static_cast<int>(std::lround(IN0(3) * 31)), 0, 31);
  if (ta != unit->ta) { unit->ta = ta; for (int v = 0; v < kAnalog; v++) unit->quiet[v] = 0; }
  // finished renders take over from the ones they replace, once those stop playing
  for (int v = 0; v < kAnalog; v++)
    for (int s = 0; s < kCodes; s++) {
      Slot& sl = unit->slots[v][s];
      const Playing& p = unit->play[v];
      if (sl.nextDone && p.render != &sl.ready && p.fading != &sl.ready) { std::swap(sl.ready, sl.next); sl.nextDone = false; }
    }

  // a step: each voice in it starts its render at its code, the one before fading out
  const float trig = IN0(0);
  if (trig > 0.f && unit->lastTrig <= 0.f) {
    const int bits = std::clamp(static_cast<int>(std::lround(IN0(1))), 0, 0xfff);
    const int accents = std::clamp(static_cast<int>(std::lround(IN0(2))), 0, 0x7ff);
    const bool total = bits & 2048;
    for (int v = 0; v < kAnalog; v++) {
      if (!(bits & (1 << v))) continue;
      const int s = ((accents >> v) & 1) | (total ? 2 : 0);
      Slot& sl = unit->slots[v][s];
      sl.wanted = true;
      Playing& p = unit->play[v];
      if (p.render) { p.fading = p.render; p.fadePos = p.pos; p.fadeLeft = std::max(1, static_cast<int>(0.002 * SAMPLERATE)); }
      p.render = sl.ready.l.empty() ? nullptr : &sl.ready;
      p.pos = 0;
    }
  }
  unit->lastTrig = trig;

  // the background: a slice of the board
  renderSlice(unit, std::max(0, static_cast<int>(IN0(kInRender))));

  // playing
  float* L = OUT(0);
  float* R = OUT(1);
  std::fill(L, L + inNumSamples, 0.f);
  std::fill(R, R + inNumSamples, 0.f);
  for (int v = 0; v < kAnalog; v++) {
    Playing& p = unit->play[v];
    if (p.render) {
      const Render& r = *p.render;
      const int n = std::min(inNumSamples, static_cast<int>(r.l.size()) - p.pos);
      for (int i = 0; i < n; i++) { L[i] += r.l[p.pos + i]; R[i] += r.r[p.pos + i]; }
      p.pos += std::max(0, n);
      if (p.pos >= static_cast<int>(r.l.size())) p.render = nullptr;
    }
    if (p.fading) {
      const Render& r = *p.fading;
      const int total = std::max(1, static_cast<int>(0.002 * SAMPLERATE));
      for (int i = 0; i < inNumSamples && p.fadeLeft > 0 && p.fadePos < static_cast<int>(r.l.size()); i++) {
        const float g = static_cast<float>(p.fadeLeft) / total;
        L[i] += g * r.l[p.fadePos];
        R[i] += g * r.r[p.fadePos];
        p.fadePos++;
        p.fadeLeft--;
      }
      if (p.fadeLeft <= 0 || p.fadePos >= static_cast<int>(r.l.size())) p.fading = nullptr;
    }
  }
  if (unit->mNumOutputs > 2) {
    const float n = static_cast<float>(pending(unit));
    float* P = OUT(2);
    std::fill(P, P + inNumSamples, n);
  }
}

void TR909R_Ctor(TR909R* unit)
{
  unit->board = nullptr;
  unit->ctl = nullptr;
  unit->slots = nullptr;
  unit->scratchL = unit->scratchR = nullptr;
  if (unit->mNumInputs < kInputs) {
    Print("TR909R: expected %d inputs, got %d\n", kInputs, unit->mNumInputs);
    SETCALC(ft->fClearUnitOutputs);
    ClearUnitOutputs(unit, 1);
    return;
  }
  unit->ctl = new Controls();
  for (int v = 0; v < kAnalog; v++) { unit->version[v] = 1; unit->quiet[v] = 1000; unit->play[v] = Playing{}; }
  readKnobs(unit, true);
  for (int v = 0; v < kAnalog; v++) unit->version[v] = 1;
  unit->slots = new Slot[kAnalog][kCodes];
  // the plain hit of every voice, wanted from the start
  for (int v = 0; v < kAnalog; v++) unit->slots[v][0].wanted = true;
  unit->board = new VoiceBoard();
  unit->board->setSampleRoms({});
  unit->board->setControls(*unit->ctl);
  unit->board->setCalibration(IN0(kInUnit) > 0.5f ? unitCalibration() : Calibration{});
  unit->board->prepare(SAMPLERATE);
  unit->scratchL = new float[64];
  unit->scratchR = new float[64];
  unit->rv = -1;
  unit->lastTrig = 0.f;
  unit->ta = std::clamp(static_cast<int>(std::lround(IN0(3) * 31)), 0, 31);
  SETCALC(TR909R_next);
  ClearUnitOutputs(unit, 1);
}

void TR909R_Dtor(TR909R* unit)
{
  delete unit->board;
  delete unit->ctl;
  delete[] unit->slots;
  delete[] unit->scratchL;
  delete[] unit->scratchR;
}

} // namespace

PluginLoad(TR909R) {
  ft = inTable;
  DefineDtorUnit(TR909R);
}
