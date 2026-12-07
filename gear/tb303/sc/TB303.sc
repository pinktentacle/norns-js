// TB303: the Roland TB-303's voice as one UGen: its main board from the CPU
// latch on, modelled part by part from the service notes and fitted to a real
// unit by Lemus. No sequencer: its inputs are the lines the 303's CPU drives.
//
//   TB303.ar(gate, note, accented, slide, retrig, ...knobs..., fullCutOff, unit)
//
// gate      GATE: high (> 0) while a note sounds; a rising edge starts one
// note      the pitch, a MIDI note number (36 is C2, 65.4 Hz)
// accented  ACCENT for this note (0/1)
// slide     SLIDE (0/1): with GATE kept high, the pitch glides to the next
//           note instead of starting a new one
// retrig    a rising edge starts a new note while GATE stays high
// knobs     the panel's, as pot rotations 0..1: tuning, cutoff, resonance,
//           envMod, decay, accent, volume; waveform 0 saw, 1 square
// fullCutOff  how high CUT OFF reaches, Hz: 2300 a typical unit (as Lemus
//           ships it), 1200 to 3000 across units; 0 the measured unit's own
//           pot (about 1350). Read once.
// unit      1 Lemus's fitted unit (default), 0 the service notes' parts. Read once.
//
// The lines may be audio rate (then exact to the sample). As the 303's CPU
// plays a step: GATE high for the first half of the step and low after,
// unless the step slides into the next: then GATE stays high, and SLIDE
// goes high with the next step's note and stays high to that step's end.
//
// The output is the OUTPUT jack, volts / 2.72: about 0.2 at its loudest
// with volume 0.7. AGPL-3.0, like Lemus's voice.

TB303 : UGen {
	*ar { |gate = 0, note = 36, accented = 0, slide = 0, retrig = 0,
		tuning = 0.5, cutoff = 0.5, resonance = 0.5, envMod = 0.5, decay = 0.5, accent = 0.5,
		volume = 0.7, waveform = 0, fullCutOff = 2300, unit = 1|
		^this.multiNew('audio', gate, note, accented, slide, retrig,
			tuning, cutoff, resonance, envMod, decay, accent, volume, waveform, fullCutOff, unit)
	}
}
