// The TR-909 firmware's accent DAC codes: code = table[(base + TA) / 2] / 2
// (Lemus's docs/firmware.md). Table 1FC0 (hats, cymbals) is linear; table
// 1F80 (BD-HT, RS, HC) is an expanding curve, known at the points Lemus
// publishes and linear between them here.
#pragma once

#include <algorithm>
#include <cmath>

namespace tr909accent {

enum { BD, SD, LT, MT, HT, RS, HC, CH, CR, RD, OH };

inline int analogCode(int index)
{
  static constexpr int known[][2] = {{0, 2}, {16, 6}, {25, 10}, {32, 14}, {40, 21}, {42, 24}, {43, 20},
                                     {44, 27}, {47, 33}, {50, 37}, {55, 47}, {63, 63}};
  index = std::clamp(index, 0, 63);
  const int n = sizeof known / sizeof known[0];
  for (int k = 0; k < n - 1; k++) {
    const int a = known[k][0], b = known[k + 1][0];
    if (index == a) return known[k][1];
    if (index > a && index < b) {
      const double ca = known[k][1], cb = known[k + 1][1];
      return static_cast<int>(std::lround(ca + (cb - ca) * (index - a) / double(b - a)));
    }
  }
  return 63;
}

inline int sampledCode(int index)
{
  index = std::clamp(index, 0, 63);
  return index == 0 ? 1 : index;
}

// a sequencer step's code for voice v: accented or not, TA the TOTAL ACCENT position (0..31) if the
// step carries it, else 0
inline int stepCode(int v, bool accented, int ta)
{
  int base = 0x32;
  if (v == RS || v == HC) base = 0x50;
  else if (v == OH || v == CR || v == RD) base = 0x40;
  else if (accented) base = 0x50;
  const bool sampled = v == CH || v == OH || v == CR || v == RD;
  return sampled ? sampledCode((base + ta) >> 1) : analogCode((base + ta) >> 1);
}

// a MIDI note's code (velocity 1..127)
inline int velocityCode(int v, int velocity)
{
  const bool sampled = v == CH || v == OH || v == CR || v == RD;
  return sampled ? sampledCode(velocity >> 1) : analogCode(velocity >> 1);
}

} // namespace tr909accent
