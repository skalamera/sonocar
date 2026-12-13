import type { AcousticTelemetry, PeakAcousticEvent } from "@/lib/models";

const FFT_SIZE = 2048;
const FFT_HOP = 1024;
const WAVEFORM_BUCKETS = 64;
const SPECTRUM_BANDS = 32;

/**
 * In-place radix-2 Cooley-Tukey FFT. `real` and `imag` must share the same power-of-2 length.
 */
export function fft(real: Float64Array, imag: Float64Array): void {
  const n = real.length;
  if (n !== imag.length) {
    throw new Error("real and imag arrays must have the same length");
  }
  if (n <= 0 || (n & (n - 1)) !== 0) {
    throw new Error("FFT length must be a power of 2");
  }

  let j = 0;
  for (let i = 1; i < n; i++) {
    let bit = n >> 1;
    while ((j & bit) !== 0) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tr = real[i];
      real[i] = real[j];
      real[j] = tr;
      const ti = imag[i];
      imag[i] = imag[j];
      imag[j] = ti;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const halfLen = len >> 1;
    const angleStep = (-2.0 * Math.PI) / len;
    const wStepReal = Math.cos(angleStep);
    const wStepImag = Math.sin(angleStep);

    for (let start = 0; start < n; start += len) {
      let wReal = 1.0;
      let wImag = 0.0;
      for (let k = 0; k < halfLen; k++) {
        const evenIdx = start + k;
        const oddIdx = evenIdx + halfLen;
        const tReal = wReal * real[oddIdx] - wImag * imag[oddIdx];
        const tImag = wReal * imag[oddIdx] + wImag * real[oddIdx];

        real[oddIdx] = real[evenIdx] - tReal;
        imag[oddIdx] = imag[evenIdx] - tImag;
        real[evenIdx] += tReal;
        imag[evenIdx] += tImag;

        const nextWReal = wReal * wStepReal - wImag * wStepImag;
        wImag = wReal * wStepImag + wImag * wStepReal;
        wReal = nextWReal;
      }
    }
  }
}

export function analyzePcm(
  samples: Float32Array,
  sampleRateHz: number
): AcousticTelemetry {
  if (samples.length === 0 || sampleRateHz <= 0) {
    return {
      durationMs: 0,
      sampleRateHz: Math.max(sampleRateHz, 44100),
      peakDbFs: -96,
      rmsDbFs: -96,
      dominantFrequencyHz: 0,
      secondaryPeakHz: null,
      spectralCentroidHz: 0,
      lowBandRatio: 0,
      midBandRatio: 0,
      highBandRatio: 0,
      estimatedPulseHz: null,
      estimatedBpm: null,
      isRhythmic: false,
      acousticCharacter: "No audio signal decoded",
      waveformEnvelope: Array.from({ length: WAVEFORM_BUCKETS }, () => 0),
      spectrumBands: Array.from({ length: SPECTRUM_BANDS }, () => 0),
      peakEvents: [],
      localAcousticHints: [
        "No decodable audio waveform was extracted locally; AI analysis will still inspect the uploaded video and audio track.",
      ],
    };
  }

  const durationMs = Math.floor((samples.length * 1000) / sampleRateHz);
  let sumSq = 0;
  let peakAbs = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const a = Math.abs(s);
    if (a > peakAbs) peakAbs = a;
    sumSq += s * s;
  }
  const rms = Math.sqrt(sumSq / samples.length);
  const rmsDb = linearToDb(rms);
  const peakDb = linearToDb(peakAbs);

  const waveformEnvelope = computeWaveformEnvelope(samples, WAVEFORM_BUCKETS);
  const avgPower = computeAveragedPowerSpectrum(samples);

  const nyquist = sampleRateHz / 2.0;
  const binHz = sampleRateHz / FFT_SIZE;
  const minDiagBin = Math.max(1, Math.ceil(30.0 / binHz));
  const maxDiagBin = Math.min(
    avgPower.length - 1,
    Math.floor(Math.min(10000.0, nyquist) / binHz)
  );

  let peakBin = minDiagBin;
  let peakPower = -1.0;
  for (let b = minDiagBin; b <= maxDiagBin; b++) {
    if (avgPower[b] > peakPower) {
      peakPower = avgPower[b];
      peakBin = b;
    }
  }
  const dominantFreqHz = interpolatePeakFreq(avgPower, peakBin, binHz);

  let secondaryBin: number | null = null;
  let secondaryPower = 0.0;
  for (let b = minDiagBin + 1; b < maxDiagBin; b++) {
    const isLocalMax =
      avgPower[b] > avgPower[b - 1] && avgPower[b] >= avgPower[b + 1];
    if (!isLocalMax) continue;
    const freq = b * binHz;
    const sep = Math.abs(freq - dominantFreqHz) / Math.max(dominantFreqHz, 1.0);
    if (
      sep >= 0.15 &&
      avgPower[b] >= peakPower * 0.15 &&
      avgPower[b] > secondaryPower
    ) {
      secondaryPower = avgPower[b];
      secondaryBin = b;
    }
  }
  const secondaryPeakHz =
    secondaryBin !== null
      ? interpolatePeakFreq(avgPower, secondaryBin, binHz)
      : null;

  let weightedFreqSum = 0.0;
  let magSum = 0.0;
  let lowEnergy = 0.0;
  let midEnergy = 0.0;
  let highEnergy = 0.0;
  const minBandBin = Math.max(1, Math.floor(20.0 / binHz));
  for (let b = minBandBin; b <= maxDiagBin; b++) {
    const f = b * binHz;
    const p = avgPower[b];
    const m = Math.sqrt(p);
    weightedFreqSum += f * m;
    magSum += m;
    if (f < 250.0) lowEnergy += p;
    else if (f < 2000.0) midEnergy += p;
    else highEnergy += p;
  }

  const centroidHz = magSum > 1e-12 ? weightedFreqSum / magSum : 0.0;
  const totalBandEnergy = lowEnergy + midEnergy + highEnergy;
  const lowRatio = totalBandEnergy > 1e-12 ? lowEnergy / totalBandEnergy : 0;
  const midRatio = totalBandEnergy > 1e-12 ? midEnergy / totalBandEnergy : 0;
  const highRatio = totalBandEnergy > 1e-12 ? highEnergy / totalBandEnergy : 0;

  const spectrumBands = computeLogSpectrumBands(
    avgPower,
    binHz,
    Math.min(10000.0, nyquist),
    SPECTRUM_BANDS
  );
  const cadence = detectPulseCadence(samples, sampleRateHz);
  const peakEvents = detectPeakEvents(samples, sampleRateHz);

  const character = buildCharacterLabel(
    dominantFreqHz,
    lowRatio,
    midRatio,
    highRatio,
    cadence.isRhythmic,
    cadence.pulseHz,
    rmsDb
  );
  const hints = buildLocalHints(
    dominantFreqHz,
    lowRatio,
    midRatio,
    highRatio,
    cadence.isRhythmic,
    cadence.pulseHz,
    peakDb
  );

  return {
    durationMs,
    sampleRateHz,
    peakDbFs: peakDb,
    rmsDbFs: rmsDb,
    dominantFrequencyHz: round1(dominantFreqHz),
    secondaryPeakHz: secondaryPeakHz !== null ? round1(secondaryPeakHz) : null,
    spectralCentroidHz: round1(centroidHz),
    lowBandRatio: lowRatio,
    midBandRatio: midRatio,
    highBandRatio: highRatio,
    estimatedPulseHz: cadence.pulseHz !== null ? round2(cadence.pulseHz) : null,
    estimatedBpm: cadence.bpm !== null ? round1(cadence.bpm) : null,
    isRhythmic: cadence.isRhythmic,
    acousticCharacter: character,
    waveformEnvelope,
    spectrumBands,
    peakEvents,
    localAcousticHints: hints,
  };
}

function linearToDb(value: number): number {
  if (value <= 1e-5) return -96;
  return Math.max(-96, 20 * Math.log10(value));
}

function computeWaveformEnvelope(samples: Float32Array, buckets: number): number[] {
  const out = new Float32Array(buckets);
  const total = samples.length;
  let maxVal = 0;
  for (let b = 0; b < buckets; b++) {
    const start = Math.floor((b * total) / buckets);
    const end = Math.min(
      total,
      Math.max(start + 1, Math.floor(((b + 1) * total) / buckets))
    );
    let sumSq = 0;
    for (let i = start; i < end; i++) {
      sumSq += samples[i] * samples[i];
    }
    const rms = Math.sqrt(sumSq / (end - start));
    out[b] = rms;
    if (rms > maxVal) maxVal = rms;
  }
  if (maxVal > 1e-5) {
    return Array.from(out, (v) => Math.min(1, Math.max(0, v / maxVal)));
  }
  return Array.from(out, () => 0);
}

function computeAveragedPowerSpectrum(samples: Float32Array): Float64Array {
  const hann = new Float64Array(FFT_SIZE);
  for (let i = 0; i < FFT_SIZE; i++) {
    hann[i] = 0.5 * (1.0 - Math.cos((2.0 * Math.PI * i) / (FFT_SIZE - 1)));
  }

  const real = new Float64Array(FFT_SIZE);
  const imag = new Float64Array(FFT_SIZE);

  if (samples.length < FFT_SIZE) {
    for (let i = 0; i < samples.length; i++) {
      real[i] = samples[i] * hann[i];
    }
    fft(real, imag);
    const power = new Float64Array(FFT_SIZE / 2 + 1);
    for (let k = 0; k < power.length; k++) {
      power[k] = real[k] * real[k] + imag[k] * imag[k];
    }
    return power;
  }

  const framePowers: Float64Array[] = [];
  const frameRmsList: number[] = [];

  for (let offset = 0; offset + FFT_SIZE <= samples.length; offset += FFT_HOP) {
    let sumSq = 0;
    for (let i = 0; i < FFT_SIZE; i++) {
      const s = samples[offset + i];
      real[i] = s * hann[i];
      imag[i] = 0;
      sumSq += s * s;
    }
    const frameRms = Math.sqrt(sumSq / FFT_SIZE);
    fft(real, imag);
    const power = new Float64Array(FFT_SIZE / 2 + 1);
    for (let k = 0; k < power.length; k++) {
      power[k] = real[k] * real[k] + imag[k] * imag[k];
    }
    framePowers.push(power);
    frameRmsList.push(frameRms);
  }

  if (framePowers.length === 0) return new Float64Array(FFT_SIZE / 2 + 1);

  let maxFrameRms = 0;
  for (const r of frameRmsList) if (r > maxFrameRms) maxFrameRms = r;
  const activeThreshold = maxFrameRms * 0.1;

  const avg = new Float64Array(FFT_SIZE / 2 + 1);
  let used = 0;
  for (let idx = 0; idx < framePowers.length; idx++) {
    if (maxFrameRms < 1e-5 || frameRmsList[idx] >= activeThreshold) {
      const fp = framePowers[idx];
      for (let k = 0; k < avg.length; k++) avg[k] += fp[k];
      used++;
    }
  }
  const divisor = Math.max(1, used);
  for (let k = 0; k < avg.length; k++) avg[k] /= divisor;
  return avg;
}

function interpolatePeakFreq(
  power: Float64Array,
  bin: number,
  binHz: number
): number {
  if (bin <= 0 || bin >= power.length - 1) return bin * binHz;
  const alpha = power[bin - 1];
  const beta = power[bin];
  const gamma = power[bin + 1];
  const denom = alpha - 2.0 * beta + gamma;
  const shift =
    Math.abs(denom) > 1e-15
      ? Math.max(-0.5, Math.min(0.5, (0.5 * (alpha - gamma)) / denom))
      : 0.0;
  return (bin + shift) * binHz;
}

function computeLogSpectrumBands(
  avgPower: Float64Array,
  binHz: number,
  maxFreq: number,
  numBands: number
): number[] {
  const minFreq = 20.0;
  const safeMax = Math.max(minFreq * 2.0, maxFreq);
  const raw = new Float64Array(numBands);
  let peak = 0;

  for (let i = 0; i < numBands; i++) {
    const fLow = minFreq * Math.pow(safeMax / minFreq, i / numBands);
    const fHigh = minFreq * Math.pow(safeMax / minFreq, (i + 1) / numBands);
    const binStart = Math.max(1, Math.floor(fLow / binHz));
    const binEnd = Math.min(
      avgPower.length - 1,
      Math.max(binStart, Math.ceil(fHigh / binHz))
    );
    let sum = 0;
    for (let b = binStart; b <= binEnd; b++) {
      sum += avgPower[b];
    }
    const bandAvg = sum / Math.max(1, binEnd - binStart + 1);
    const mag = Math.sqrt(bandAvg);
    raw[i] = mag;
    if (mag > peak) peak = mag;
  }

  if (peak <= 1e-12) return Array.from({ length: numBands }, () => 0);
  const floorRatio = 1e-3;
  const logDenom = -Math.log10(floorRatio);
  return Array.from(raw, (m) => {
    const norm = Math.max(floorRatio, m / peak);
    return Math.max(0, Math.min(1, (Math.log10(norm) + logDenom) / logDenom));
  });
}

function detectPulseCadence(
  samples: Float32Array,
  sampleRateHz: number
): { isRhythmic: boolean; pulseHz: number | null; bpm: number | null } {
  const hop = Math.max(1, Math.floor(sampleRateHz * 0.01));
  const win = hop * 2;
  if (samples.length < hop * 20) {
    return { isRhythmic: false, pulseHz: null, bpm: null };
  }

  const envRate = sampleRateHz / hop;
  const envLen = Math.floor((samples.length - win) / hop) + 1;
  if (envLen < 20) {
    return { isRhythmic: false, pulseHz: null, bpm: null };
  }

  const env = new Float64Array(envLen);
  let sum = 0;
  for (let i = 0; i < envLen; i++) {
    const start = i * hop;
    let sq = 0;
    for (let j = 0; j < win; j++) {
      const s = samples[start + j];
      sq += s * s;
    }
    const rms = Math.sqrt(sq / win);
    env[i] = rms;
    sum += rms;
  }

  const mean = sum / envLen;
  if (mean < 1e-4) return { isRhythmic: false, pulseHz: null, bpm: null };

  let acSq = 0;
  const centered = new Float64Array(envLen);
  for (let i = 0; i < envLen; i++) {
    const c = env[i] - mean;
    centered[i] = c;
    acSq += c * c;
  }
  const std = Math.sqrt(acSq / envLen);
  if (std / mean < 0.14 || acSq < 1e-10) {
    return { isRhythmic: false, pulseHz: null, bpm: null };
  }

  const minLag = Math.max(2, Math.ceil(envRate / 22.0));
  const maxLag = Math.min(Math.floor(envLen / 2), Math.floor(envRate / 1.4));
  if (minLag >= maxLag - 2) {
    return { isRhythmic: false, pulseHz: null, bpm: null };
  }

  const corr = new Float64Array(maxLag + 1);
  for (let lag = minLag; lag <= maxLag; lag++) {
    let num = 0;
    let denomA = 0;
    let denomB = 0;
    const count = envLen - lag;
    for (let i = 0; i < count; i++) {
      const a = centered[i];
      const b = centered[i + lag];
      num += a * b;
      denomA += a * a;
      denomB += b * b;
    }
    const denom = Math.sqrt(denomA * denomB);
    corr[lag] = denom > 1e-12 ? num / denom : 0;
  }

  let bestLag = -1;
  let bestCorr = 0;
  for (let lag = minLag + 1; lag < maxLag; lag++) {
    if (corr[lag] > corr[lag - 1] && corr[lag] >= corr[lag + 1] && corr[lag] > bestCorr) {
      bestCorr = corr[lag];
      bestLag = lag;
    }
  }

  if (bestLag <= 0 || bestCorr < 0.3) {
    return { isRhythmic: false, pulseHz: null, bpm: null };
  }

  const pulseHz = envRate / bestLag;
  return {
    isRhythmic: true,
    pulseHz,
    bpm: pulseHz * 60.0,
  };
}

function detectPeakEvents(
  samples: Float32Array,
  sampleRateHz: number
): PeakAcousticEvent[] {
  const stepSamples = Math.max(1, Math.floor(sampleRateHz * 0.05));
  const numBlocks = Math.floor(samples.length / stepSamples);
  if (numBlocks < 3) return [];

  const blockRms = new Float32Array(numBlocks);
  let maxRms = 0;
  for (let b = 0; b < numBlocks; b++) {
    const start = b * stepSamples;
    let sq = 0;
    for (let i = start; i < start + stepSamples; i++) {
      sq += samples[i] * samples[i];
    }
    const rms = Math.sqrt(sq / stepSamples);
    blockRms[b] = rms;
    if (rms > maxRms) maxRms = rms;
  }
  if (maxRms < 1e-4) return [];

  const sorted = Array.from(blockRms).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const threshold = Math.max(maxRms * 0.45, median * 1.45);

  const candidates = Array.from({ length: numBlocks }, (_, i) => i)
    .filter((i) => blockRms[i] >= threshold)
    .sort((a, b) => blockRms[b] - blockRms[a]);

  const minSeparationBlocks = Math.max(1, Math.floor(1.5 / 0.05));
  const picked: number[] = [];
  for (const b of candidates) {
    if (picked.every((p) => Math.abs(p - b) >= minSeparationBlocks)) {
      picked.push(b);
      if (picked.length >= 4) break;
    }
  }

  return picked
    .sort((a, b) => a - b)
    .map((b) => {
      const centerSample = b * stepSamples + Math.floor(stepSamples / 2);
      const localFreq = estimateLocalPeakFreq(samples, centerSample, sampleRateHz);
      return {
        timestamp_sec: round1(centerSample / sampleRateHz),
        peak_freq_hz: round1(localFreq),
        relative_intensity: Math.min(1, Math.max(0, blockRms[b] / maxRms)),
      };
    });
}

function estimateLocalPeakFreq(
  samples: Float32Array,
  centerSample: number,
  sampleRateHz: number
): number {
  const half = FFT_SIZE / 2;
  const start = Math.max(0, Math.min(Math.max(0, samples.length - FFT_SIZE), centerSample - half));
  const real = new Float64Array(FFT_SIZE);
  const imag = new Float64Array(FFT_SIZE);
  const count = Math.min(FFT_SIZE, samples.length - start);
  for (let i = 0; i < count; i++) {
    const hann = 0.5 * (1.0 - Math.cos((2.0 * Math.PI * i) / (FFT_SIZE - 1)));
    real[i] = samples[start + i] * hann;
  }
  fft(real, imag);
  const binHz = sampleRateHz / FFT_SIZE;
  const minBin = Math.max(1, Math.ceil(30.0 / binHz));
  const maxBin = Math.min(
    FFT_SIZE / 2,
    Math.floor(Math.min(10000.0, sampleRateHz / 2.0) / binHz)
  );
  let bestBin = minBin;
  let bestPower = -1;
  for (let k = minBin; k <= maxBin; k++) {
    const p = real[k] * real[k] + imag[k] * imag[k];
    if (p > bestPower) {
      bestPower = p;
      bestBin = k;
    }
  }
  return bestBin * binHz;
}

function buildCharacterLabel(
  dominantFreqHz: number,
  lowRatio: number,
  midRatio: number,
  highRatio: number,
  isRhythmic: boolean,
  pulseHz: number | null,
  rmsDb: number
): string {
  if (rmsDb < -60) return "Very quiet signal";
  const cadenceTag =
    isRhythmic && pulseHz !== null ? `Rhythmic (${round1(pulseHz)} Hz)` : "Continuous";
  let bandTag = "Broadband mechanical noise";
  if (highRatio >= 0.45 || dominantFreqHz >= 2200) {
    bandTag = "High-pitched squeal / chirp";
  } else if (lowRatio >= 0.55 || dominantFreqHz < 220) {
    bandTag = "Low-frequency rumble / thump";
  } else if (midRatio >= 0.45) {
    bandTag = "Mid-range knock / rattle";
  }
  return `${cadenceTag} • ${bandTag}`;
}

function buildLocalHints(
  dominantFreqHz: number,
  lowRatio: number,
  midRatio: number,
  highRatio: number,
  isRhythmic: boolean,
  pulseHz: number | null,
  peakDb: number
): string[] {
  const hints: string[] = [];
  if (peakDb < -50) {
    hints.push(
      `Signal level is very low (${Math.round(peakDb)} dBFS). Recording closer to the noise source will improve detection.`
    );
  }
  if (highRatio >= 0.4 || dominantFreqHz >= 2200) {
    hints.push(
      `Strong high-frequency energy (~${Math.round(dominantFreqHz)} Hz) often aligns with serpentine/drive belt squeal, brake wear indicators, or dry pulley bearings.`
    );
  }
  if (isRhythmic && pulseHz !== null) {
    const bpm = Math.round(pulseHz * 60);
    hints.push(
      `Periodic pulsing detected at ~${round1(pulseHz)} Hz (${bpm} BPM), typical of rotational wheel/pulley faults or engine-cycle ticking/knocking.`
    );
  }
  if (lowRatio >= 0.55) {
    hints.push(
      "Dominant low-band energy (<250 Hz) is commonly associated with exhaust leaks, loose heat shields, worn engine mounts, or wheel bearing drone."
    );
  }
  if (midRatio >= 0.5 && !isRhythmic) {
    hints.push(
      "Mid-band energy (250–2000 Hz) suggests metallic rattle, resonant heat shield buzz, or intake/vacuum turbulence."
    );
  }
  if (hints.length === 0) {
    hints.push(
      `Broadband acoustic profile measured around ${Math.round(dominantFreqHz)} Hz dominant frequency.`
    );
  }
  return hints;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}
