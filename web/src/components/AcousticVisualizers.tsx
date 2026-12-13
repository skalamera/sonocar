"use client";

import { useEffect, useRef } from "react";
import type { PeakAcousticEvent } from "@/lib/models";

export function formatSeconds(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function WaveformTimeline({
  envelope,
  peakEvents,
  durationMs,
  currentPositionMs,
  onSeekSeconds,
}: {
  envelope: number[];
  peakEvents: PeakAcousticEvent[];
  durationMs: number;
  currentPositionMs: number;
  onSeekSeconds: (sec: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const safeDurationSec = Math.max(0.1, durationMs / 1000);
  const playFraction = Math.min(
    1,
    Math.max(0, currentPositionMs / Math.max(1, durationMs))
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const bars = envelope.length > 0 ? envelope : Array.from({ length: 48 }, () => 0.1);
    const count = bars.length;
    const gap = 3;
    const barW = Math.max(2, (w - gap * (count - 1)) / count);
    const centerY = h / 2;

    // Subtle centerline
    ctx.strokeStyle = "rgba(30, 43, 62, 0.8)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, centerY);
    ctx.lineTo(w, centerY);
    ctx.stroke();

    for (let i = 0; i < count; i++) {
      const amp = Math.min(1, Math.max(0.06, bars[i]));
      const barH = amp * (h * 0.82);
      const x = i * (barW + gap);
      const barFrac = i / count;
      const played = barFrac <= playFraction;
      if (played) {
        ctx.fillStyle = "#00E5FF";
      } else if (amp > 0.78) {
        ctx.fillStyle = "rgba(56, 189, 248, 0.65)";
      } else {
        ctx.fillStyle = "#1E2B3E";
      }
      ctx.beginPath();
      ctx.roundRect(x, centerY - barH / 2, barW, barH, barW / 2);
      ctx.fill();
    }

    // Peak anomaly markers
    for (const ev of peakEvents) {
      const frac = Math.min(1, Math.max(0, ev.timestamp_sec / safeDurationSec));
      const px = frac * w;
      ctx.fillStyle = "rgba(251, 191, 36, 0.25)";
      ctx.beginPath();
      ctx.arc(px, 7, 6.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#FBBF24";
      ctx.beginPath();
      ctx.arc(px, 7, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Playhead with soft cyan halo
    const playX = playFraction * w;
    ctx.strokeStyle = "rgba(0, 229, 255, 0.3)";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(playX, 0);
    ctx.lineTo(playX, h);
    ctx.stroke();

    ctx.strokeStyle = "#F8FAFC";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(playX, 0);
    ctx.lineTo(playX, h);
    ctx.stroke();
  }, [envelope, peakEvents, playFraction, safeDurationSec]);

  return (
    <div className="glass-card rounded-[18px] p-3.5">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="h-3 w-[3px] rounded-full bg-[#00E5FF]" />
          <span className="text-[10.5px] font-bold tracking-[0.1em] text-[#94A3B8]">
            WAVEFORM TIMELINE · TAP TO SEEK
          </span>
        </div>
        <span className="text-xs font-semibold text-[#00E5FF]">
          {formatSeconds(currentPositionMs / 1000)} / {formatSeconds(safeDurationSec)}
        </span>
      </div>

      <canvas
        ref={canvasRef}
        className="h-[78px] w-full cursor-pointer touch-none"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const frac = Math.min(
            1,
            Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width))
          );
          onSeekSeconds(frac * safeDurationSec);
        }}
      />
    </div>
  );
}

export function SpectrumChart({
  bands,
  dominantFreqHz,
  lowRatio,
  midRatio,
  highRatio,
}: {
  bands: number[];
  dominantFreqHz: number;
  lowRatio: number;
  midRatio: number;
  highRatio: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Subtle horizontal grid
    ctx.strokeStyle = "rgba(30, 43, 62, 0.6)";
    ctx.lineWidth = 0.8;
    for (const frac of [0.25, 0.55, 0.85]) {
      const y = h * (1 - frac);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const safeBands = bands.length > 0 ? bands : Array.from({ length: 32 }, () => 0);
    const count = safeBands.length;
    const gap = 3;
    const barW = Math.max(2, (w - gap * (count - 1)) / count);

    for (let i = 0; i < count; i++) {
      const level = Math.min(1, Math.max(0.03, safeBands[i]));
      const barH = level * (h - 6);
      const x = i * (barW + gap);
      const rgb =
        i < count * 0.36
          ? "8, 145, 178"
          : i < count * 0.72
            ? "0, 229, 255"
            : "129, 140, 248";

      const grad = ctx.createLinearGradient(0, h - barH, 0, h);
      grad.addColorStop(0, `rgba(${rgb}, ${(0.35 + 0.65 * level).toFixed(2)})`);
      grad.addColorStop(1, `rgba(${rgb}, 0.12)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(x, h - barH, barW, barH, 3);
      ctx.fill();
    }
  }, [bands]);

  return (
    <div className="glass-card rounded-[18px] p-3.5">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="h-3 w-[3px] rounded-full bg-[#00E5FF]" />
          <span className="text-[10.5px] font-bold tracking-[0.1em] text-[#94A3B8]">
            FFT SPECTRUM · 20 Hz – 10 kHz
          </span>
        </div>
        <span className="rounded-lg border border-[#00E5FF]/35 bg-[#00E5FF]/15 px-2 py-0.5 text-[11px] font-bold text-[#00E5FF]">
          Peak {Math.round(dominantFreqHz)} Hz
        </span>
      </div>

      <canvas ref={canvasRef} className="h-[88px] w-full" />

      <div className="mt-2.5 flex items-center justify-between text-xs text-[#94A3B8]">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#0891B2]" />
          Low · {Math.round(lowRatio * 100)}%
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#00E5FF]" />
          Mid · {Math.round(midRatio * 100)}%
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#818CF8]" />
          High · {Math.round(highRatio * 100)}%
        </span>
      </div>
    </div>
  );
}
