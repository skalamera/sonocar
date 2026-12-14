import { describe, expect, it } from "vitest";
import {
  applyRoadWindFilter,
  assessAudioQuality,
  encodeMonoWav16,
} from "./windFilter";

function toneMagnitude(
  samples: Float32Array,
  sampleRate: number,
  targetHz: number
): number {
  const start = Math.floor(samples.length / 4);
  const len = Math.floor(samples.length / 2);
  let re = 0;
  let im = 0;
  for (let i = 0; i < len; i++) {
    const s = samples[start + i];
    const angle = (2 * Math.PI * targetHz * i) / sampleRate;
    re += s * Math.cos(angle);
    im -= s * Math.sin(angle);
  }
  return Math.sqrt(re * re + im * im) / len;
}

describe("windFilter", () => {
  it("attenuates 60 Hz rumble while preserving 2500 Hz mechanical squeal", () => {
    const sampleRate = 16000;
    const numSamples = sampleRate * 2;
    const mixed = new Float32Array(numSamples);
    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      mixed[i] =
        0.65 * Math.sin(2 * Math.PI * 60 * t) +
        0.12 * Math.sin(2 * Math.PI * 2500 * t);
    }

    const filtered = applyRoadWindFilter(mixed, sampleRate);
    expect(filtered.length).toBe(mixed.length);

    const orig60 = toneMagnitude(mixed, sampleRate, 60);
    const filt60 = toneMagnitude(filtered, sampleRate, 60);
    const orig2500 = toneMagnitude(mixed, sampleRate, 2500);
    const filt2500 = toneMagnitude(filtered, sampleRate, 2500);

    const origRatio = orig2500 / (orig60 + 1e-9);
    const filtRatio = filt2500 / (filt60 + 1e-9);

    expect(filtRatio).toBeGreaterThanOrEqual(origRatio * 4);
    expect(filt2500).toBeGreaterThanOrEqual(orig2500 * 0.7);
  });

  it("detects severe clipped wind vs clean tone", () => {
    const sampleRate = 16000;
    const numSamples = sampleRate * 2;

    const windClipped = new Float32Array(numSamples);
    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      windClipped[i] = Math.max(
        -1,
        Math.min(1, 1.35 * Math.sin(2 * Math.PI * 55 * t))
      );
    }
    const severe = assessAudioQuality(windClipped, sampleRate);
    expect(severe.severity).toBe("SEVERE");
    expect(severe.clippedSampleRatio).toBeGreaterThan(0.008);
    expect(severe.sub150HzRatio).toBeGreaterThan(0.6);
    expect(severe.warningTitle).toBeTruthy();

    const cleanTone = new Float32Array(numSamples);
    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      cleanTone[i] = 0.25 * Math.sin(2 * Math.PI * 1500 * t);
    }
    const clean = assessAudioQuality(cleanTone, sampleRate);
    expect(clean.severity).toBe("CLEAN");
    expect(clean.clippedSampleRatio).toBeCloseTo(0, 6);
  });

  it("encodes a valid RIFF WAVE header and expected byte length", () => {
    const samples = new Float32Array(400);
    for (let i = 0; i < samples.length; i++) {
      samples[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / 16000);
    }
    const wav = encodeMonoWav16(samples, 16000);
    expect(wav.length).toBe(44 + samples.length * 2);

    const ascii = (offset: number, len: number) =>
      String.fromCharCode(...wav.slice(offset, offset + len));
    expect(ascii(0, 4)).toBe("RIFF");
    expect(ascii(8, 4)).toBe("WAVE");
    expect(ascii(12, 4)).toBe("fmt ");
    expect(ascii(36, 4)).toBe("data");
  });
});
