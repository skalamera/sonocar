import type { AcousticTelemetry } from "@/lib/models";
import { analyzePcm } from "@/lib/audio/fft";
import { applyRoadWindFilter, assessAudioQuality } from "@/lib/audio/windFilter";

const MAX_ANALYZE_SECONDS = 60;

export interface VideoAnalysisPreview {
  telemetry: AcousticTelemetry;
  durationMs: number;
  thumbnailDataUrl: string | null;
}

export async function extractVideoMetadataAndThumbnail(
  file: Blob,
  mimeHint?: string
): Promise<{ durationMs: number; thumbnailDataUrl: string | null }> {
  if (typeof document === "undefined") {
    return { durationMs: 0, thumbnailDataUrl: null };
  }

  const resolvedMime = (mimeHint || file.type || "").toLowerCase();
  const url = URL.createObjectURL(file);
  try {
    if (resolvedMime.startsWith("audio/")) {
      const audio = document.createElement("audio");
      audio.preload = "metadata";
      audio.src = url;

      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(() => resolve(), 5000);
        audio.onloadedmetadata = () => {
          window.clearTimeout(timer);
          resolve();
        };
        audio.onerror = () => {
          window.clearTimeout(timer);
          resolve();
        };
      });

      const durationSec =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration
          : 0;
      return {
        durationMs: Math.round(durationSec * 1000),
        thumbnailDataUrl: null,
      };
    }

    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    video.src = url;

    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => resolve(), 6000);
      video.onloadeddata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error("Could not load video preview"));
      };
    });

    const durationSec =
      Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const durationMs = Math.round(durationSec * 1000);

    // Seek briefly for a representative frame
    const seekTarget = durationSec > 1 ? 0.5 : 0;
    if (seekTarget > 0) {
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(() => resolve(), 2500);
        video.onseeked = () => {
          window.clearTimeout(timer);
          resolve();
        };
        try {
          video.currentTime = seekTarget;
        } catch {
          window.clearTimeout(timer);
          resolve();
        }
      });
    }

    let thumbnailDataUrl: string | null = null;
    if (video.videoWidth > 0 && video.videoHeight > 0) {
      const targetWidth = Math.min(320, video.videoWidth);
      const targetHeight = Math.round(
        (video.videoHeight / video.videoWidth) * targetWidth
      );
      const canvas = document.createElement("canvas");
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(video, 0, 0, targetWidth, targetHeight);
        thumbnailDataUrl = canvas.toDataURL("image/jpeg", 0.8);
      }
    }

    return { durationMs, thumbnailDataUrl };
  } catch {
    return { durationMs: 0, thumbnailDataUrl: null };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function extractMonoPcmInBrowser(
  file: Blob
): Promise<{ samples: Float32Array; sampleRateHz: number }> {
  if (typeof window === "undefined") {
    return { samples: new Float32Array(0), sampleRateHz: 44100 };
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;

  if (!AudioCtx) {
    return { samples: new Float32Array(0), sampleRateHz: 44100 };
  }

  const ctx = new AudioCtx();
  try {
    const buffer = await file.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(buffer);

    const sampleRate = audioBuffer.sampleRate;
    const maxSamples = Math.min(
      audioBuffer.length,
      sampleRate * MAX_ANALYZE_SECONDS
    );
    const channels = audioBuffer.numberOfChannels;
    const mono = new Float32Array(maxSamples);

    for (let ch = 0; ch < channels; ch++) {
      const channelData = audioBuffer.getChannelData(ch);
      for (let i = 0; i < maxSamples; i++) {
        mono[i] += channelData[i] / channels;
      }
    }

    return { samples: mono, sampleRateHz: sampleRate };
  } catch {
    return { samples: new Float32Array(0), sampleRateHz: 44100 };
  } finally {
    await ctx.close().catch(() => {});
  }
}

export async function analyzeVideoAudioInBrowser(
  file: Blob,
  applyWindFilter = false
): Promise<AcousticTelemetry> {
  const { samples, sampleRateHz } = await extractMonoPcmInBrowser(file);
  if (samples.length === 0) {
    return analyzePcm(samples, sampleRateHz);
  }
  const quality = assessAudioQuality(samples, sampleRateHz);
  const target = applyWindFilter
    ? applyRoadWindFilter(samples, sampleRateHz)
    : samples;
  const telemetry = analyzePcm(target, sampleRateHz);
  return {
    ...telemetry,
    windFilterApplied: applyWindFilter,
    windClippingDetected: quality.severity === "SEVERE",
  };
}

export async function summarizeBlobAcoustics(file: Blob): Promise<string> {
  const { samples, sampleRateHz } = await extractMonoPcmInBrowser(file);
  if (samples.length === 0) return "";
  const t = analyzePcm(samples, sampleRateHz);
  const parts = [
    `Peak ${Math.round(t.dominantFrequencyHz)} Hz`,
    t.isRhythmic && t.estimatedPulseHz !== null
      ? `Rhythmic ${t.estimatedPulseHz} Hz`
      : "Continuous",
    t.acousticCharacter,
    `Bands L:${Math.round(t.lowBandRatio * 100)}% M:${Math.round(t.midBandRatio * 100)}% H:${Math.round(t.highBandRatio * 100)}%`,
  ];
  return parts.join(" · ");
}
