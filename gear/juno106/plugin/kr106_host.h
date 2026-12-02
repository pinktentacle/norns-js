// The Ultramaster KR-106 engine, driven the way its plugin drives it.
//
// What Source/PluginProcessor.cpp does around KR106DSP, reduced to what a
// SuperCollider UGen needs: the parameter dispatch (parameterChanged), the
// start sequence (prepareToPlay), the per-block master volume, the 64-sample
// fade-in and the power switch. The JUCE side (presets, MIDI learn, SysEx,
// host sync, the scope) is left out. Shared by the UGen (KR106.cpp) and the
// offline renderer (../tools/render.cpp), so both run the same code.
//
// GPL-3.0, like the engine it drives.

#pragma once

#include <cmath>
#include <cstring>

#include "KR106_DSP.h"

namespace kr106host {

// The plugin's parameter indices (PluginProcessor.h, EParams).
enum Param {
  kBenderDco = 0, kBenderVcf, kArpRate, kLfoRate, kLfoDelay,
  kDcoLfo, kDcoPwm, kDcoSub, kDcoNoise, kHpfFreq,
  kVcfFreq, kVcfRes, kVcfEnv, kVcfLfo, kVcfKbd,
  kVcaLevel, kEnvA, kEnvD, kEnvS, kEnvR,
  kTranspose, kHold, kArpeggio, kDcoPulse, kDcoSaw, kDcoSubSw,
  kChorusOff, kChorusI, kChorusII,
  kOctTranspose, kArpMode, kArpRange, kLfoMode, kPwmMode,
  kVcfEnvInv, kVcaMode,
  kBender, kTuning, kPower,
  kPortaMode, kPortaRate,
  kTransposeOffset, kBenderLfo,
  kAdsrMode,
  kMasterVol,
  kSettingVoices, kSettingOversample, kSettingIgnoreVel,
  kSettingArpLimitKbd, kSettingArpSync, kSettingLfoSync,
  kSettingMonoRetrig, kSettingMidiSysEx,
  kArpQuantize, kLfoQuantize, kSettingOscMode,
  kNumParams
};

// The plugin's defaults (PluginProcessor.cpp, the addSlider / addSwitch /
// addBool calls).
static const float kDefaults[kNumParams] = {
  0.f, 0.f, 30.f / 128.f, 0.24f, 0.f,      // bender DCO, VCF; arp rate; LFO rate, delay
  0.f, 0.5f, 1.f, 0.f, 1.f,                // DCO LFO, PWM, sub, noise; HPF
  1.f, 0.f, 0.f, 0.f, 0.f,                 // VCF freq, res, env, LFO, kbd
  0.5f, 0.25f, 0.25f, 0.9f, 0.25f,         // VCA level; A D S R
  0.f, 0.f, 0.f, 1.f, 1.f, 1.f,            // transpose, hold, arpeggio; pulse, saw, sub switches
  0.f, 1.f, 0.f,                           // chorus off, I, II
  1.f, 0.f, 0.f, 0.f, 1.f,                 // octave, arp mode, arp range, LFO mode, PWM mode
  0.f, 1.f,                                // VCF env invert, VCA mode
  0.f, 0.f, 1.f,                           // bender, tuning, power
  1.f, 0.f,                                // porta mode, porta rate
  0.f, 0.f,                                // transpose offset, bender LFO
  1.f,                                     // ADSR mode (1 = Juno-106)
  0.5f,                                    // master volume
  6.f, 2.f, 1.f,                           // voices, VCF oversample, ignore velocity
  1.f, 0.f, 0.f,                           // arp limit kbd, arp sync, LFO sync
  1.f, 0.f,                                // mono retrigger, MIDI SysEx
  6.f, 5.f, 1.f                            // arp quantize (1/16), LFO quantize (1/4), PolyBLEP
};

struct Host {
  KR106DSP<float> dsp;
  float params[kNumParams];
  bool powerOn = true;
  static constexpr int kFadeInTotal = 64;
  int fadeInRemaining = 0;

  // prepareToPlay: reset, snap the volume smoothers, push every parameter.
  void prepare(double sampleRate, int blockSize, const float* initial)
  {
    for (int i = 0; i < kNumParams; i++) params[i] = initial ? initial[i] : kDefaults[i];
    dsp.Reset(sampleRate, blockSize);
    fadeInRemaining = kFadeInTotal;
    float vol = params[kMasterVol];
    dsp.mMasterVol = vol * vol;
    dsp.mMasterVolSmooth = dsp.mMasterVol;
    dsp.mVcaLevelSmooth = dsp.mVcaLevel;
    for (int i = 0; i < kNumParams; i++) apply(i, params[i]);
  }

  // A new value, applied only if it changed (the plugin's mLastParamValues).
  void set(int idx, float value)
  {
    if (idx < 0 || idx >= kNumParams || value == params[idx]) return;
    params[idx] = value;
    apply(idx, value);
  }

  // parameterChanged, without the UI side (logging, the J60/J106 slider
  // remapping, which a UGen's caller does by setting the sliders itself).
  void apply(int idx, float v)
  {
    switch (idx) {
      case kPower:
        powerOn = v > 0.5f;
        if (!powerOn) dsp.PowerOff();
        break;
      case kTransposeOffset: dsp.SetKeyTranspose(static_cast<int>(v)); break;
      case kMasterVol: break; // read every block, below
      case kSettingVoices: {
        int n = static_cast<int>(std::lround(v));
        n = n <= 7 ? 6 : n <= 9 ? 8 : 10;
        dsp.SetActiveVoices(n);
        break;
      }
      case kSettingOversample: {
        int n = static_cast<int>(std::lround(v));
        dsp.SetOversample(n <= 1 ? 1 : n <= 3 ? 2 : 4);
        break;
      }
      case kSettingIgnoreVel: dsp.mIgnoreVelocity = v > 0.5f; break;
      case kSettingArpLimitKbd: dsp.mArp.mLimitToKeyboard = v > 0.5f; break;
      case kSettingArpSync: case kSettingLfoSync: case kSettingMidiSysEx: break; // no host transport, no MIDI out
      case kSettingMonoRetrig: dsp.mMonoRetrigger = v > 0.5f; break;
      case kSettingOscMode: {
        int mode = static_cast<int>(std::lround(v));
        dsp.ForEachVoice([mode](kr106::Voice<float>& voice) { voice.mOscMode = mode; });
        break;
      }
      default: dsp.SetParam(idx, static_cast<double>(v)); break;
    }
  }

  // MIDI note on/off as the plugin takes them: with Transpose on, a key
  // sets the transpose offset instead of playing.
  void noteOn(int note, int velocity)
  {
    if (params[kTranspose] > 0.5f) { set(kTransposeOffset, static_cast<float>(note - 60)); return; }
    dsp.NoteOn(note, velocity);
  }
  void noteOff(int note) { dsp.NoteOff(note); }

  void process(float* left, float* right, int nFrames)
  {
    float* outs[2] = { left, right };
    float vol = params[kMasterVol];
    dsp.mMasterVol = vol * vol;
    dsp.ProcessBlock(nullptr, outs, 2, nFrames);
    if (fadeInRemaining > 0) {
      int n = fadeInRemaining < nFrames ? fadeInRemaining : nFrames;
      for (int c = 0; c < 2; c++)
        for (int i = 0; i < n; i++)
          outs[c][i] *= static_cast<float>(kFadeInTotal - fadeInRemaining + i) / kFadeInTotal;
      fadeInRemaining -= n;
    }
    if (!powerOn) { std::memset(left, 0, sizeof(float) * nFrames); std::memset(right, 0, sizeof(float) * nFrames); }
  }
};

} // namespace kr106host
