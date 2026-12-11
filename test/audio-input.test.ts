// What the page asks the browser for when it opens a microphone.
//
// Echo cancellation yes: a phone whistled through its own speaker, and
// telephone apps have no Larsen because they cancel the speaker out of the
// microphone. Automatic gain and noise suppression no: a compressor and a
// gate, and neither stops a Larsen.

import { afterEach, describe, expect, it, vi } from "vitest";
import { openAudioInput } from "../src/engine/input.js";

const asked: MediaStreamConstraints[] = [];

function fakeBrowser(): void {
  const track = { getSettings: () => ({ channelCount: 1, sampleRate: 48000, echoCancellation: true }), stop: vi.fn() };
  const stream = { getAudioTracks: () => [track], getTracks: () => [track] };
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: async (c: MediaStreamConstraints) => {
        asked.push(c);
        return stream;
      },
    },
  });
}

const context = {
  sampleRate: 48000,
  createMediaStreamSource: () => ({ connect: vi.fn(), disconnect: vi.fn() }),
} as unknown as AudioContext;
const destination = {} as AudioNode;

afterEach(() => {
  vi.unstubAllGlobals();
  asked.length = 0;
});

describe("the microphone's constraints", () => {
  it("asks for echo cancellation, and refuses gain and noise processing", async () => {
    fakeBrowser();
    await openAudioInput({ context, destination, destinationInput: 1 });
    expect(asked[0]?.audio).toMatchObject({ echoCancellation: true, autoGainControl: false, noiseSuppression: false });
  });

  it("keeps the chosen device an exact constraint", async () => {
    fakeBrowser();
    await openAudioInput({ context, destination, destinationInput: 1, deviceId: "card-2" });
    expect(asked[0]?.audio).toMatchObject({ deviceId: { exact: "card-2" }, echoCancellation: true });
  });

  it("leaves everything to the browser when processed is asked for", async () => {
    fakeBrowser();
    await openAudioInput({ context, destination, processed: true });
    expect(asked[0]?.audio).toEqual({});
  });

  it("says what was granted", async () => {
    fakeBrowser();
    const lines: string[] = [];
    await openAudioInput({ context, destination, log: (l) => lines.push(l) });
    expect(lines.join("\n")).toMatch(/audio in: 1 ch at 48000 Hz, ec=true/);
  });
});
