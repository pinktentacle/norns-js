// TR909: the Roland TR-909's voicing board as one UGen: the analog voices
// are their circuits, run from the service notes' schematic by Lemus's
// circuit solver, fitted to a real unit (AudioRealism's); the hi-hat and
// cymbals are their counters, sample ROMs, D/As, VCAs and filters.
//
//   TR909.ar(trig, bits, accents, totalAccent, velocity, ...knobs..., roms, jacks: false)
//
// trig         a rising edge fires a step; at audio rate, at its sample
// bits         the step's voices: TR909.bits([\bd, \ch]); add TR909.bit[\total]
//              for a step that carries TOTAL ACCENT
// accents      the voices accented on that step (BD-HT and CH have an accent)
// totalAccent  the TOTAL ACCENT knob, 0..1
// velocity     0: the sequencer's accent codes; 1..127: a MIDI note's
// knobs        pot rotations 0..1: bdTune bdLevel bdAttack bdDecay, sdTune
//              sdLevel sdTone sdSnappy, lt/mt/ht Tune Level Decay, rsLevel,
//              hcLevel, hhLevel chDecay ohDecay, crLevel crTune, rdLevel
//              rdTune, volume (MASTER)
// unit         1: the fitted unit (default); 0: the service notes' parts
// hhRom crRom rdRom   buffers of the sample ROMs (32768 frames, a byte value
//              0..255 each: TR909.loadRom); -1: that voice is silent
// jacks        true: 12 outputs, L R then the MULTI OUT jacks
//              bd sd lt mt ht rs hc hh cr rd; false: L R
//
// The outputs are volts / 10. AGPL-3.0, like Lemus's solver and netlists.
// The ROMs are Roland's: none comes with this.

TR909 : MultiOutUGen {
	classvar <bit, <voices;

	*initClass {
		voices = #[\bd, \sd, \lt, \mt, \ht, \rs, \hc, \ch, \cr, \rd, \oh];
		bit = IdentityDictionary.new;
		voices.do { |v, i| bit[v] = 1 << i };
		bit[\total] = 2048;
	}

	*ar { |trig = 0, bits = 0, accents = 0, totalAccent = 0, velocity = 0,
		bdTune = 0.5, bdLevel = 0.75, bdAttack = 0.5, bdDecay = 0.5,
		sdTune = 0.5, sdLevel = 0.75, sdTone = 0.5, sdSnappy = 0.5,
		ltTune = 0.5, ltLevel = 0.75, ltDecay = 0.5, mtTune = 0.5, mtLevel = 0.75, mtDecay = 0.5,
		htTune = 0.5, htLevel = 0.75, htDecay = 0.5, rsLevel = 0.75, hcLevel = 0.75,
		hhLevel = 0.75, chDecay = 0.5, ohDecay = 0.5, crLevel = 0.75, crTune = 0.5,
		rdLevel = 0.75, rdTune = 0.5, volume = 0.7, unit = 1,
		hhRom = -1, crRom = -1, rdRom = -1, jacks = false|
		^this.multiNew('audio', if(jacks, 12, 2), trig, bits, accents, totalAccent, velocity,
			bdTune, bdLevel, bdAttack, bdDecay, sdTune, sdLevel, sdTone, sdSnappy,
			ltTune, ltLevel, ltDecay, mtTune, mtLevel, mtDecay, htTune, htLevel, htDecay,
			rsLevel, hcLevel, hhLevel, chDecay, ohDecay, crLevel, crTune, rdLevel, rdTune,
			volume, unit, hhRom, crRom, rdRom)
	}

	*bits { |names, total = false|
		^names.asArray.inject(if(total, 2048, 0)) { |sum, v| sum + bit[v] }
	}

	// a ROM image (32 KB) into a buffer of 32768 frames, a byte a frame
	*loadRom { |server, path, action|
		var file = File(path, "rb"), bytes, buf;
		if(file.isOpen.not) { ("TR909: no ROM at " ++ path).warn; ^nil };
		bytes = Int8Array.newClear(32768);
		file.read(bytes);
		file.close;
		buf = Buffer.loadCollection(server, bytes.collect { |b| (b + 256) % 256 }, 1, action);
		^buf
	}

	init { |numOutputs ... theInputs|
		inputs = theInputs;
		^this.initOutputs(numOutputs, rate)
	}
}
