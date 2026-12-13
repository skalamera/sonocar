import { describe, expect, it } from "vitest";
import { analyzePcm } from "@/lib/audio/fft";

describe("analyzePcm", () => {
  it("identifies high-pitch 3200 Hz sine wave in the high band", () => {
    const sampleRate = 44100;
    const durationSec = 2.0;
    const freqHz = 3200.0;
    const n = Math.floor(sampleRate * durationSec);
    const samples = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      samples[i] = 0.5 * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
    }

    const telemetry = analyzePcm(samples, sampleRate);

    expect(Math.abs(telemetry.dominantFrequencyHz - freqHz)).toBeLessThan(25);
    expect(telemetry.highBandRatio).toBeGreaterThan(0.7);
    expect(telemetry.isRhythmic).toBe(false);
    expect(telemetry.waveformEnvelope).toHaveLength(64);
    expect(telemetry.spectrumBands).toHaveLength(32);
  });

  it("identifies low-pitch 120 Hz sine wave in the low band", () => {
    const sampleRate = 44100;
    const durationSec = 2.0;
    const freqHz = 120.0;
    const n = Math.floor(sampleRate * durationSec);
    const samples = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      samples[i] = 0.6 * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
    }

    const telemetry = analyzePcm(samples, sampleRate);

    expect(Math.abs(telemetry.dominantFrequencyHz - freqHz)).toBeLessThan(25);
    expect(telemetry.lowBandRatio).toBeGreaterThan(0.7);
  });

  it("detects rhythmic 5 Hz (300 BPM) pulsed knock cadence", () => {
    const sampleRate = 44100;
    const durationSec = 4.0;
    const pulseRateHz = 5.0;
    const n = Math.floor(sampleRate * durationSec);
    const samples = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      const phaseInPulse = (t * pulseRateHz) % 1.0;
      const env = Math.exp(-phaseInPulse * 18.0);
      samples[i] = 0.8 * env * Math.sin(2 * Math.PI * 750.0 * t);
    }

    const telemetry = analyzePcm(samples, sampleRate);

    expect(telemetry.isRhythmic).toBe(true);
    expect(telemetry.estimatedPulseHz).not.toBeNull();
    expect(Math.abs((telemetry.estimatedPulseHz ?? 0) - pulseRateHz)).toBeLessThan(
      0.8
    );
  });
});
