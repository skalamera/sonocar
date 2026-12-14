import { fft } from "@/lib/audio/fft";

export type WindSeverity = "CLEAN" | "MODERATE" | "SEVERE";

export interface AudioQualityReport {
  severity: WindSeverity;
  clippedSampleRatio: number;
  sub150HzRatio: number;
  lowEndBurstScore: number;
  warningTitle: string | null;
  warningMessage: string | null;
}

const STFT_SIZE = 2048;
const STFT_HOP = 1024;
const HIGH_PASS_CUTOFF_HZ = 160.0;

/**
 * Evaluates raw mono PCM for microphone wind buffeting, clipping, and sub-150 Hz road/wind rumble.
 */
export function assessAudioQuality(
  samples: Float32Array,
  sampleRateHz: number
): AudioQualityReport {
  if (samples.length === 0 || sampleRateHz <= 0) {
    return {
      severity: "CLEAN",
      clippedSampleRatio: 0,
      sub150HzRatio: 0,
      lowEndBurstScore: 0,
      warningTitle: null,
      warningMessage: null,
    };
  }

  let clippedCount = 0;
  for (let i = 0; i < samples.length; i++) {
    if (Math.abs(samples[i]) >= 0.985) {
      clippedCount++;
    }
  }
  const clippedRatio = clippedCount / samples.length;

  const hannWindow = new Float64Array(STFT_SIZE);
  for (let n = 0; n < STFT_SIZE; n++) {
    hannWindow[n] = 0.5 * (1.0 - Math.cos((2.0 * Math.PI * n) / (STFT_SIZE - 1)));
  }

  const binHz = sampleRateHz / STFT_SIZE;
  const minDiagBin = Math.max(1, Math.ceil(20.0 / binHz));
  const cutoff150Bin = Math.min(STFT_SIZE / 2, Math.floor(150.0 / binHz));
  const maxDiagBin = Math.min(
    STFT_SIZE / 2,
    Math.floor(Math.min(10000.0, sampleRateHz / 2.0) / binHz)
  );

  const frameCount = Math.max(1, Math.floor((samples.length - STFT_SIZE) / STFT_HOP) + 1);
  const stride = Math.max(1, Math.ceil(frameCount / 80.0));

  const real = new Float64Array(STFT_SIZE);
  const imag = new Float64Array(STFT_SIZE);
  let totalLowPower = 0;
  let totalDiagPower = 0;

  let frameIdx = 0;
  let start = 0;
  while (frameIdx < frameCount) {
    if (frameIdx % stride === 0) {
      for (let i = 0; i < STFT_SIZE; i++) {
        const sample = start + i < samples.length ? samples[start + i] : 0;
        real[i] = sample * hannWindow[i];
        imag[i] = 0;
      }
      fft(real, imag);
      for (let b = minDiagBin; b <= maxDiagBin; b++) {
        const magSq = real[b] * real[b] + imag[b] * imag[b];
        totalDiagPower += magSq;
        if (b <= cutoff150Bin) {
          totalLowPower += magSq;
        }
      }
    }
    frameIdx++;
    start += STFT_HOP;
  }

  const sub150HzRatio =
    totalDiagPower > 1e-9
      ? Math.min(1, Math.max(0, totalLowPower / totalDiagPower))
      : 0;

  const winSize = Math.max(STFT_SIZE, Math.floor(sampleRateHz * 0.25));
  const winCount = Math.max(1, Math.floor(samples.length / winSize));
  let burstWindows = 0;
  for (let w = 0; w < winCount; w++) {
    const wStart = w * winSize;
    const wEnd = Math.min(samples.length, wStart + winSize);
    let winPeak = 0;
    for (let i = wStart; i < wEnd; i++) {
      const a = Math.abs(samples[i]);
      if (a > winPeak) winPeak = a;
    }
    if (winPeak >= 0.92) {
      for (let i = 0; i < STFT_SIZE; i++) {
        const idx = wStart + i;
        const s = idx < wEnd ? samples[idx] : 0;
        real[i] = s * hannWindow[i];
        imag[i] = 0;
      }
      fft(real, imag);
      let wLow = 0;
      let wTot = 0;
      for (let b = minDiagBin; b <= maxDiagBin; b++) {
        const p = real[b] * real[b] + imag[b] * imag[b];
        wTot += p;
        if (b <= cutoff150Bin) wLow += p;
      }
      if (wTot > 1e-9 && wLow / wTot >= 0.55) {
        burstWindows++;
      }
    }
  }
  const lowEndBurstScore = burstWindows / winCount;

  let severity: WindSeverity = "CLEAN";
  if (
    clippedRatio >= 0.008 ||
    (clippedRatio >= 0.002 && sub150HzRatio >= 0.55) ||
    (lowEndBurstScore >= 0.35 && sub150HzRatio >= 0.65)
  ) {
    severity = "SEVERE";
  } else if (sub150HzRatio >= 0.45 || clippedRatio >= 0.002) {
    severity = "MODERATE";
  }

  let warningTitle: string | null = null;
  let warningMessage: string | null = null;
  if (severity === "SEVERE") {
    warningTitle = "Heavy Wind / Clipping Detected";
    warningMessage =
      "Wind buffeting maxed out the mic in parts of this clip. Turn on the Road / Wind Noise Filter below and preview playback—if mechanical sounds are still buried, re-record out of direct airflow.";
  } else if (severity === "MODERATE") {
    warningTitle = "Noticeable Road / Wind Rumble";
    warningMessage =
      "Low-end road or wind noise (<150 Hz) is strong here. Enable Road / Wind Noise Filter below for rattles, squeals, or ticks (leave it off if hunting a deep low-end wheel bearing or exhaust drone).";
  }

  return {
    severity,
    clippedSampleRatio: clippedRatio,
    sub150HzRatio,
    lowEndBurstScore,
    warningTitle,
    warningMessage,
  };
}

class BiquadHighPass {
  private b0: number;
  private b1: number;
  private b2: number;
  private a1: number;
  private a2: number;
  private z1 = 0;
  private z2 = 0;

  constructor(sampleRateHz: number, cutoffHz: number, q: number) {
    const omega = (2.0 * Math.PI * cutoffHz) / sampleRateHz;
    const cosW = Math.cos(omega);
    const alpha = Math.sin(omega) / (2.0 * q);
    const a0 = 1.0 + alpha;
    this.b0 = ((1.0 + cosW) * 0.5) / a0;
    this.b1 = -(1.0 + cosW) / a0;
    this.b2 = ((1.0 + cosW) * 0.5) / a0;
    this.a1 = (-2.0 * cosW) / a0;
    this.a2 = (1.0 - alpha) / a0;
  }

  process(x: number): number {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

/**
 * Applies a 4th-order 160 Hz Butterworth high-pass filter, STFT stationary road-floor reduction,
 * and safe makeup gain with limiting. Returns a new Float32Array of the same length.
 */
export function applyRoadWindFilter(
  samples: Float32Array,
  sampleRateHz: number
): Float32Array {
  if (samples.length < STFT_SIZE || sampleRateHz <= 0) {
    return new Float32Array(samples);
  }

  const fc = Math.min(HIGH_PASS_CUTOFF_HZ, sampleRateHz * 0.45);
  const stage1 = new BiquadHighPass(sampleRateHz, fc, 0.5411961);
  const stage2 = new BiquadHighPass(sampleRateHz, fc, 1.30656296);

  const hp = new Float64Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    hp[i] = stage2.process(stage1.process(samples[i]));
  }

  const halfBins = STFT_SIZE / 2;
  const window = new Float64Array(STFT_SIZE);
  for (let n = 0; n < STFT_SIZE; n++) {
    window[n] = Math.sin((Math.PI * (n + 0.5)) / STFT_SIZE);
  }

  const frameStarts: number[] = [];
  let pos = 0;
  while (pos < hp.length) {
    frameStarts.push(pos);
    if (pos + STFT_SIZE >= hp.length) break;
    pos += STFT_HOP;
  }

  const numFrames = frameStarts.length;
  const frameReal: Float64Array[] = [];
  const frameImag: Float64Array[] = [];
  const frameMag: Float64Array[] = [];

  for (let f = 0; f < numFrames; f++) {
    const fStart = frameStarts[f];
    const re = new Float64Array(STFT_SIZE);
    const im = new Float64Array(STFT_SIZE);
    for (let n = 0; n < STFT_SIZE; n++) {
      const idx = fStart + n;
      const s = idx < hp.length ? hp[idx] : 0;
      re[n] = s * window[n];
    }
    fft(re, im);
    const mags = new Float64Array(halfBins + 1);
    for (let b = 0; b <= halfBins; b++) {
      mags[b] = Math.sqrt(re[b] * re[b] + im[b] * im[b]);
    }
    frameReal.push(re);
    frameImag.push(im);
    frameMag.push(mags);
  }

  const temporalP20 = new Float64Array(halfBins + 1);
  const col = new Float64Array(numFrames);
  const p20Index = Math.max(
    0,
    Math.min(numFrames - 1, Math.floor((numFrames - 1) * 0.2))
  );
  for (let b = 0; b <= halfBins; b++) {
    for (let f = 0; f < numFrames; f++) {
      col[f] = frameMag[f][b];
    }
    col.sort();
    temporalP20[b] = col[p20Index];
  }

  // Cap by spectral-neighbor median so continuous narrowband mechanical whines/squeals are preserved
  const noiseFloor = new Float64Array(halfBins + 1);
  const neighborBuf = new Float64Array(24);
  for (let b = 0; b <= halfBins; b++) {
    let nCount = 0;
    for (let d = -12; d <= 12; d++) {
      if (Math.abs(d) < 3) continue;
      const nb = b + d;
      if (nb >= 0 && nb <= halfBins) {
        neighborBuf[nCount++] = temporalP20[nb];
      }
    }
    if (nCount > 0) {
      const slice = neighborBuf.subarray(0, nCount);
      slice.sort();
      const neighborMedian = slice[Math.floor(nCount / 2)];
      noiseFloor[b] = Math.min(temporalP20[b], neighborMedian * 1.15);
    } else {
      noiseFloor[b] = temporalP20[b];
    }
  }

  const out = new Float64Array(hp.length + STFT_SIZE);
  const norm = new Float64Array(hp.length + STFT_SIZE);
  const rawGain = new Float64Array(halfBins + 1);
  const smoothGain = new Float64Array(halfBins + 1);

  for (let f = 0; f < numFrames; f++) {
    const mags = frameMag[f];
    for (let b = 0; b <= halfBins; b++) {
      const g = 1.0 - 1.35 * (noiseFloor[b] / Math.max(mags[b], 1e-9));
      rawGain[b] = Math.max(0.15, Math.min(1.0, g));
    }
    for (let b = 0; b <= halfBins; b++) {
      const left = rawGain[Math.max(0, b - 1)];
      const center = rawGain[b];
      const right = rawGain[Math.min(halfBins, b + 1)];
      smoothGain[b] = 0.25 * left + 0.5 * center + 0.25 * right;
    }

    const re = frameReal[f];
    const im = frameImag[f];
    re[0] *= smoothGain[0];
    im[0] *= smoothGain[0];
    re[halfBins] *= smoothGain[halfBins];
    im[halfBins] *= smoothGain[halfBins];
    for (let b = 1; b < halfBins; b++) {
      const g = smoothGain[b];
      re[b] *= g;
      im[b] *= g;
      const mirror = STFT_SIZE - b;
      re[mirror] *= g;
      im[mirror] *= g;
    }

    for (let i = 0; i < STFT_SIZE; i++) {
      im[i] = -im[i];
    }
    fft(re, im);

    const fStart = frameStarts[f];
    for (let n = 0; n < STFT_SIZE; n++) {
      const invSample = (re[n] / STFT_SIZE) * window[n];
      out[fStart + n] += invSample;
      norm[fStart + n] += window[n] * window[n];
    }
  }

  const result = new Float32Array(samples.length);
  let maxAbs = 0;
  for (let i = 0; i < result.length; i++) {
    const denom = Math.max(norm[i], 1e-6);
    const valD = out[i] / denom;
    const fVal = Number.isFinite(valD) ? valD : 0;
    result[i] = fVal;
    const a = Math.abs(fVal);
    if (a > maxAbs) maxAbs = a;
  }

  const gainScale =
    maxAbs >= 0.001 && maxAbs <= 0.45 ? Math.min(2.5, 0.85 / maxAbs) : 1.0;

  for (let i = 0; i < result.length; i++) {
    const scaled = result[i] * gainScale;
    result[i] = Math.max(-0.98, Math.min(0.98, scaled));
  }
  return result;
}

/**
 * Encodes mono [-1, 1] PCM samples into a 16-bit little-endian RIFF/WAVE byte array.
 */
export function encodeMonoWav16(
  samples: Float32Array,
  sampleRateHz: number
): Uint8Array {
  const safeRate = Math.max(8000, Math.round(sampleRateHz));
  const dataBytes = samples.length * 2;
  const totalBytes = 44 + dataBytes;
  const buffer = new ArrayBuffer(totalBytes);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  bytes.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  view.setUint32(4, 36 + dataBytes, true);
  bytes.set([0x57, 0x41, 0x56, 0x45], 8); // WAVE
  bytes.set([0x66, 0x6d, 0x74, 0x20], 12); // fmt 
  view.setUint32(16, 16, true); // PCM subchunk size
  view.setUint16(20, 1, true); // AudioFormat = 1
  view.setUint16(22, 1, true); // NumChannels = 1
  view.setUint32(24, safeRate, true);
  view.setUint32(28, safeRate * 2, true); // ByteRate
  view.setUint16(32, 2, true); // BlockAlign
  view.setUint16(34, 16, true); // BitsPerSample
  bytes.set([0x64, 0x61, 0x74, 0x61], 36); // data
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const pcm16 = Math.max(-32768, Math.min(32767, Math.trunc(clamped * 32767)));
    view.setInt16(offset, pcm16, true);
    offset += 2;
  }

  return bytes;
}
