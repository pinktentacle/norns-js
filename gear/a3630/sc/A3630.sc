// A3630: the Alesis 3630 compressor/limiter/gate, stereo. The control path
// is the 3630 service manual's schematic (core/a3630.h); the VCA and op-amp
// stages dirty630's (GPL-3.0).
//
//   A3630.ar(in, sidechain: nil, threshold: 0, ratio: 4, attack: 0.01,
//       release: 0.3, output: 0, peak: 0, soft: 0, gateThreshold: -70,
//       gateRate: 0.1, bypass: 0, calib: 18, thump: 0.5, noise: 0.5,
//       mismatch: 0.5, modded: 0, link: 1)
//
// in          a stereo pair (a mono signal is doubled)
// sidechain   a stereo pair for the key insert (nil: the programme itself)
// threshold   dBu, -40..+20; calib is the dBu a full-scale peak stands for
// ratio       1..; 100 is inf:1 for practical purposes
// attack, release   seconds as the panel marks them (0.0001..0.2, 0.05..3):
//             PEAK mode's controls (RMS mode ignores them, as the unit)
// peak        0: RMS (program dependent), 1: PEAK
// soft        0: hard knee, 1: soft knee
// gateThreshold   dBu; -70 and below is off
// thump, noise, mismatch   the unit's faults, 0..1; modded 1: the 2180 swap
// link        1: STEREO (one control voltage, the detectors' caps tied)
// Outputs: [L, R, gain reduction in dB].

A3630 : MultiOutUGen {
	*ar { |in, sidechain = nil, threshold = 0, ratio = 4, attack = 0.01, release = 0.3,
		output = 0, peak = 0, soft = 0, gateThreshold = -70, gateRate = 0.1, bypass = 0,
		calib = 18, thump = 0.5, noise = 0.5, mismatch = 0.5, modded = 0, link = 1|
		var ins = in.asArray, sc;
		if(ins.size == 1) { ins = ins ++ ins };
		sc = sidechain.notNil.if({ sidechain.asArray }, { [0, 0] });
		if(sc.size == 1) { sc = sc ++ sc };
		^this.multiNew('audio', ins[0], ins[1], sc[0], sc[1], threshold, ratio, attack, release,
			output, peak, soft, gateThreshold, gateRate, sidechain.notNil.if(1, 0), bypass,
			calib, thump, noise, mismatch, modded, link)
	}

	init { |... theInputs|
		inputs = theInputs;
		^this.initOutputs(3, rate)
	}
}
