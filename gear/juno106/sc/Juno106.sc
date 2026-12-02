// Juno106 - a Juno-60 / Juno-106 to play from SuperCollider, on the
// Ultramaster KR-106 engine (the KR106 UGen).
//
//   j = Juno106(s);                  // stereo out on bus 0
//   j.preset("A11 Brass");           // the Juno-106 factory bank
//   j.preset("A11 Strings 1", \j60); // the Juno-60 factory bank
//   j.noteOn(60, 100); j.noteOff(60);
//   j.set(\vcfFreq, 0.4, \vcfRes, 0.6);
//   j.free;
//
// Parameters keep the KR-106 plugin's names, ranges and meanings: sliders
// 0..1, switches as integers (see paramNames and the README). \adsrMode
// chooses the model: 1 = Juno-106, 0 = Juno-60.
//
// GPL-3.0 (the engine is Ultramaster KR-106's).

Juno106 {
	classvar <paramNames, <defaults, <live, <unitSliders, <slots = 16;
	var <server, <synth, <values, slotNote, next = 0;

	*initClass {
		paramNames = #[
			\benderDco, \benderVcf, \arpRate, \lfoRate, \lfoDelay,
			\dcoLfo, \dcoPwm, \dcoSub, \dcoNoise, \hpf,
			\vcfFreq, \vcfRes, \vcfEnv, \vcfLfo, \vcfKbd,
			\vcaLevel, \attack, \decay, \sustain, \release,
			\transpose, \hold, \arpeggio, \pulse, \saw, \subOsc,
			\chorusOff, \chorusI, \chorusII,
			\octave, \arpMode, \arpRange, \lfoMode, \pwmMode,
			\vcfEnvInvert, \vcaMode,
			\bender, \tuning, \power,
			\portaMode, \portaRate,
			\transposeOffset, \benderLfo,
			\adsrMode,
			\masterVol,
			\voices, \oversample, \ignoreVelocity,
			\arpLimitKbd, \arpSync, \lfoSync,
			\monoRetrigger, \midiSysEx,
			\arpQuantize, \lfoQuantize, \oscMode
		];
		// the plugin's defaults
		defaults = #[
			0, 0, 0.234375, 0.24, 0,
			0, 0.5, 1, 0, 1,
			1, 0, 0, 0, 0,
			0.5, 0.25, 0.25, 0.9, 0.25,
			0, 0, 0, 1, 1, 1,
			0, 1, 0,
			1, 0, 0, 0, 1,
			0, 1,
			0, 0, 1,
			1, 0,
			0, 0,
			1,
			0.5,
			6, 2, 1,
			1, 0, 0,
			1, 0,
			6, 5, 1
		];
		// what a preset leaves alone (the plugin's isLivePerformanceParam)
		live = #[
			\tuning, \transpose, \hold, \arpeggio, \arpRate, \arpMode, \arpRange,
			\portaMode, \portaRate, \transposeOffset, \masterVol, \bender, \benderDco,
			\benderVcf, \benderLfo, \power, \adsrMode, \arpQuantize, \lfoQuantize,
			\voices, \oversample, \ignoreVelocity, \arpLimitKbd, \arpSync, \lfoSync,
			\monoRetrigger, \midiSysEx, \oscMode
		];
		// the 0..1 sliders, which a preset stores as 0..127
		unitSliders = #[0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 40, 42, 44];
	}

	*def { |name = \juno106|
		^SynthDef(name, { |out = 0|
			var params = paramNames.collect { |n, i| NamedControl.kr(n, defaults[i]) };
			var keys = slots.collect { |i|
				[NamedControl.kr(("g" ++ i).asSymbol, 0), NamedControl.kr(("n" ++ i).asSymbol, 60), NamedControl.kr(("v" ++ i).asSymbol, 100)]
			};
			Out.ar(out, KR106.ar(params, keys))
		})
	}

	*new { |server, out = 0, target, addAction = \addToHead|
		^super.new.init(server ? Server.default, out, target, addAction)
	}

	init { |srv, out, target, addAction|
		server = srv;
		values = IdentityDictionary.new;
		paramNames.do { |n, i| values[n] = defaults[i] };
		slotNote = Array.newClear(slots);
		synth = Synth.basicNew(\juno106, server);
		// the synth starts once its def is loaded
		this.class.def.add(nil, synth.newMsg(target ? server.defaultGroup, [\out, out], addAction));
	}

	// Keys go round the 16 slots, so a release and the next press never
	// share a slot within one control block (the UGen reads its inputs once
	// per block). With all 16 held, the oldest is taken over.
	noteOn { |note, velocity = 100|
		var s = (0..(slots - 1)).collect { |i| (next + i) % slots }.detect { |i| slotNote[i].isNil } ? next;
		next = (s + 1) % slots;
		slotNote[s] = note;
		synth.set(("n" ++ s).asSymbol, note, ("v" ++ s).asSymbol, velocity, ("g" ++ s).asSymbol, 1);
	}
	noteOff { |note|
		var s = slotNote.indexOf(note);
		if(s.notNil) {
			slotNote[s] = nil;
			synth.set(("g" ++ s).asSymbol, 0);
		}
	}
	allNotesOff { slots.do { |s| slotNote[s] = nil; synth.set(("g" ++ s).asSymbol, 0) } }

	set { |...pairs|
		var more = [];
		pairs.pairsDo { |name, value|
			values[name] = value;
			// as the plugin does: switching a chorus on clears Chorus Off
			if([\chorusI, \chorusII].includes(name) and: { value > 0.5 } and: { values[\chorusOff] > 0.5 }) {
				values[\chorusOff] = 0;
				more = more ++ [\chorusOff, 0];
			};
		};
		synth.set(*(pairs ++ more));
	}
	get { |name| ^values[name] }

	// A factory preset by name or index, from the Juno-106 bank (\j106,
	// which also selects the Juno-106 model) or the Juno-60 one (\j60).
	// Converted as the plugin loads them.
	preset { |which, bank = \j106|
		var j106 = bank == \j106, p = Juno106Presets.find(which, bank), list;
		if(p.isNil) { ("Juno106: no preset" + which + "in bank" + bank).warn; ^this };
		list = [\adsrMode, if(j106, 1, 0)];
		p[2].do { |raw, i|
			var name = paramNames[i], v = raw;
			if(live.includes(name).not) {
				if(unitSliders.includes(i)) { v = raw / 127 };
				// the Juno-106's DCO LFO slider has its taper in the patch byte
				if(j106 and: { i == 5 }) { v = this.class.dcoLfoInverseTaper(v) };
				// PWM: a patch stores byte/127, the Juno-106 slider is byte/105
				if(j106 and: { i == 6 }) { v = min(1, v * (127 / 105)) };
				list = list ++ [name, v];
			}
		};
		this.set(*list);
	}
	*presetNames { |bank = \j106| ^Juno106Presets.all.select { |p| p[1] == bank }.collect(_[0]) }

	*dcoLfoInverseTaper { |t|
		var a, b, c;
		if(t <= 0) { ^0 };
		if(t >= 1) { ^1 };
		a = 5 * t; b = 1 - (5 * t); c = t.neg;
		^(b.neg + ((b * b) - (4 * a * c)).sqrt) / (2 * a)
	}

	free { synth.free }
}
