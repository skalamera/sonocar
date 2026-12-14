"use client";

import { useEffect, useRef, useState } from "react";
import { AudioWaveform, Mic, Square, Video, X } from "lucide-react";
import { RECORDING_ZONES, type RecordingZone } from "@/lib/models";
import { formatSeconds } from "@/components/AcousticVisualizers";

const MAX_VIDEO_RECORD_SECONDS = 30;
const MAX_AUDIO_RECORD_SECONDS = 60;

export function LiveCameraModal({
  open,
  initialMode = "video",
  onClose,
  onCaptured,
}: {
  open: boolean;
  initialMode?: "video" | "audio";
  onClose: () => void;
  onCaptured: (blob: Blob, mimeType: string, zone: RecordingZone) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const [mode, setMode] = useState<"video" | "audio">(initialMode);
  const [zone, setZone] = useState<RecordingZone>("ENGINE_BAY");
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setMode(initialMode);
    }
  }, [open, initialMode]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    setError(null);
    setElapsedSec(0);
    setIsRecording(false);
    setMicLevel(0);

    async function startPreview() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError(
          mode === "audio"
            ? "Live microphone recording requires HTTPS and a supported browser. Use Import Video / Audio instead."
            : "Live camera preview requires HTTPS and a supported browser. Use the mobile camera button or Import Video / Audio instead."
        );
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video:
            mode === "video"
              ? {
                  facingMode: { ideal: "environment" },
                  width: { ideal: 1280 },
                  height: { ideal: 720 },
                }
              : false,
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (mode === "video" && videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        // Live mic level meter via Web Audio AnalyserNode
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (AudioCtx && stream.getAudioTracks().length > 0) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          const tick = () => {
            if (cancelled) return;
            analyser.getByteTimeDomainData(data);
            let maxDev = 0;
            for (let i = 0; i < data.length; i++) {
              const dev = Math.abs(data[i] - 128) / 128;
              if (dev > maxDev) maxDev = dev;
            }
            setMicLevel(Math.min(1, maxDev * 1.8));
            rafRef.current = requestAnimationFrame(tick);
          };
          tick();
        }
      } catch (e) {
        setError(
          e instanceof Error
            ? e.message
            : mode === "audio"
              ? "Microphone permission denied."
              : "Camera/microphone permission denied."
        );
      }
    }

    startPreview();

    return () => {
      cancelled = true;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      audioCtxRef.current?.close().catch(() => {});
      audioCtxRef.current = null;
    };
  }, [open, mode]);

  const maxRecordSeconds =
    mode === "audio" ? MAX_AUDIO_RECORD_SECONDS : MAX_VIDEO_RECORD_SECONDS;

  useEffect(() => {
    if (!isRecording) return;
    const id = window.setInterval(() => {
      setElapsedSec((prev) => {
        const next = prev + 1;
        if (
          next >= maxRecordSeconds &&
          recorderRef.current?.state === "recording"
        ) {
          recorderRef.current.stop();
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [isRecording, maxRecordSeconds]);

  const toggleRecording = () => {
    const stream = streamRef.current;
    if (!stream) return;

    if (isRecording) {
      recorderRef.current?.stop();
      setIsRecording(false);
      return;
    }

    chunksRef.current = [];
    setElapsedSec(0);
    setError(null);

    const preferredTypes =
      mode === "audio"
        ? [
            "audio/mp4",
            "audio/webm;codecs=opus",
            "audio/webm",
            "audio/ogg;codecs=opus",
            "audio/ogg",
          ]
        : [
            "video/mp4;codecs=avc1,mp4a.40.2",
            "video/mp4",
            "video/webm;codecs=vp9,opus",
            "video/webm",
          ];
    const mimeType =
      preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
    const fallbackClean = mode === "audio" ? "audio/webm" : "video/webm";

    try {
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        setIsRecording(false);
        const finalType = recorder.mimeType || mimeType || fallbackClean;
        const cleanType = finalType.split(";")[0] || fallbackClean;
        const normalizedType =
          mode === "audio" && cleanType.startsWith("video/")
            ? cleanType.replace("video/", "audio/")
            : cleanType;
        const blob = new Blob(chunksRef.current, { type: normalizedType });
        if (blob.size > 0) {
          onCaptured(blob, normalizedType, zone);
        }
      };

      recorder.start(500);
      setIsRecording(true);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not start MediaRecorder."
      );
    }
  };

  const activeZone = RECORDING_ZONES.find((z) => z.id === zone)!;
  const segments = 16;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="live-cam-title"
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = "";
        onClose();
      }}
      className="m-auto w-[min(94vw,520px)] rounded-3xl border border-[#1E2B3E] bg-[#06090F] p-0 text-[#F8FAFC] shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-[#1E2B3E] px-4 py-3">
        <div className="flex items-center gap-2">
          {mode === "audio" ? (
            <Mic className="h-4 w-4 text-[#00E5FF]" />
          ) : (
            <Video className="h-4 w-4 text-[#00E5FF]" />
          )}
          <h2 id="live-cam-title" className="text-sm font-bold">
            {mode === "audio" ? "Live Audio Recorder" : "Live Camera Recorder"}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-full border border-[#1E2B3E] bg-[#0E141F] p-1.5 text-[#94A3B8] hover:text-white"
          aria-label="Close recorder"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-3 p-4">
        <div className="grid grid-cols-2 gap-1 rounded-2xl border border-[#1E2B3E] bg-[#0E141F] p-1">
          <button
            type="button"
            disabled={isRecording}
            onClick={() => setMode("video")}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-1.5 text-xs font-semibold transition ${
              mode === "video"
                ? "cyan-gradient-btn font-bold"
                : "text-[#94A3B8] hover:text-white"
            }`}
          >
            <Video className="h-3.5 w-3.5" />
            Video + Audio
          </button>
          <button
            type="button"
            disabled={isRecording}
            onClick={() => setMode("audio")}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-1.5 text-xs font-semibold transition ${
              mode === "audio"
                ? "cyan-gradient-btn font-bold"
                : "text-[#94A3B8] hover:text-white"
            }`}
          >
            <Mic className="h-3.5 w-3.5" />
            Audio Only
          </button>
        </div>

        <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
          {RECORDING_ZONES.map((z) => (
            <button
              key={z.id}
              type="button"
              disabled={isRecording}
              onClick={() => setZone(z.id)}
              className={`shrink-0 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                zone === z.id
                  ? "border-[#00E5FF] bg-[#00E5FF] text-[#02161E]"
                  : "border-[#1E2B3E] bg-[#0E141F] text-[#94A3B8]"
              }`}
            >
              {z.label}
            </button>
          ))}
        </div>

        {mode === "video" ? (
          <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-[#1E2B3E] bg-black">
            <video
              ref={videoRef}
              muted
              playsInline
              autoPlay
              className="h-full w-full object-cover"
            />
            {isRecording && (
              <div className="absolute top-3 left-3 flex items-center gap-2 rounded-full bg-[#F43F5E]/90 px-3 py-1 text-xs font-bold text-white">
                <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
                REC {formatSeconds(elapsedSec)} / 0:30
              </div>
            )}
          </div>
        ) : (
          <div className="relative flex aspect-video w-full flex-col items-center justify-center overflow-hidden rounded-2xl border border-[#00E5FF]/35 bg-gradient-to-b from-[#0E141F] to-[#06090F] px-4">
            <div
              className="flex h-20 w-20 items-center justify-center rounded-full border border-[#00E5FF]/50 bg-[#00E5FF]/12 transition-transform duration-75"
              style={{
                transform: `scale(${1 + micLevel * 0.28})`,
                boxShadow: isRecording
                  ? `0 0 ${Math.round(14 + micLevel * 28)}px rgba(0, 229, 255, 0.35)`
                  : undefined,
              }}
            >
              <Mic className="h-9 w-9 text-[#00E5FF]" />
            </div>
            <div className="mt-3 flex items-center gap-1.5 text-xs font-bold tracking-wider text-[#00E5FF]">
              <AudioWaveform className="h-3.5 w-3.5" />
              <span>AUDIO ONLY · RAW MIC</span>
            </div>
            <p className="mt-1 font-mono text-sm font-semibold text-[#F8FAFC]">
              {formatSeconds(elapsedSec)} / 1:00
            </p>
            {isRecording && (
              <div className="absolute top-3 left-3 flex items-center gap-2 rounded-full bg-[#F43F5E]/90 px-3 py-1 text-xs font-bold text-white">
                <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
                REC AUDIO
              </div>
            )}
          </div>
        )}

        <p className="text-center text-xs text-[#94A3B8]">
          {mode === "audio"
            ? "Position mic near the noise source (raw unprocessed audio, up to 60s)."
            : activeZone.filmingTip}
        </p>

        {/* Live segmented mic meter */}
        <div className="flex items-center gap-2.5 rounded-xl border border-[#1E2B3E] bg-[#0E141F] px-3 py-2">
          <span className="text-[10px] font-bold tracking-wider text-[#94A3B8]">
            MIC
          </span>
          <div className="flex flex-1 gap-1">
            {Array.from({ length: segments }, (_, i) => {
              const threshold = (i + 1) / segments;
              const active = micLevel >= threshold * 0.65;
              const color = !active
                ? "bg-[#1E2B3E]"
                : i >= segments - 3
                  ? "bg-[#F43F5E]"
                  : i >= segments - 6
                    ? "bg-[#FBBF24]"
                    : i >= segments / 2
                      ? "bg-[#38BDF8]"
                      : "bg-[#00E5FF]";
              return (
                <div key={i} className={`h-2.5 flex-1 rounded-sm ${color}`} />
              );
            })}
          </div>
          <span
            className={`text-[10px] font-bold ${
              micLevel > 0.05 ? "text-[#00E5FF]" : "text-[#64748B]"
            }`}
          >
            {micLevel > 0.05 ? "SIGNAL" : "QUIET"}
          </span>
        </div>

        {error && (
          <p className="rounded-xl border border-[#F43F5E]/40 bg-[#F43F5E]/10 p-2.5 text-xs text-[#FDA4AF]">
            {error}
          </p>
        )}

        <div className="flex justify-center pt-1">
          <button
            type="button"
            disabled={Boolean(error)}
            onClick={toggleRecording}
            className={`flex h-16 w-16 items-center justify-center rounded-full border-4 transition ${
              isRecording
                ? "border-white bg-[#F43F5E] text-white"
                : "border-white/90 bg-gradient-to-br from-[#00E5FF] to-[#38BDF8] text-[#02161E]"
            } disabled:opacity-40`}
            aria-label={isRecording ? "Stop recording" : "Start recording"}
          >
            {isRecording ? (
              <Square className="h-6 w-6 fill-current" />
            ) : (
              <span className="h-5 w-5 rounded-full bg-[#02161E]" />
            )}
          </button>
        </div>
      </div>
    </dialog>
  );
}
