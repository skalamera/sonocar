"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  AudioWaveform,
  CheckCircle2,
  Loader2,
  Mic,
  Play,
  Sparkles,
  Square,
  Video,
  X,
} from "lucide-react";
import {
  DRIVING_CONDITIONS,
  RECORDING_ZONES,
  formatVehicleDisplayName,
  isAudioMimeType,
  type CaptureContext,
  type DiagnosticSession,
  type DrivingCondition,
  type RecordingZone,
  type VehicleProfile,
} from "@/lib/models";
import {
  formatWorkshopLabel,
  hasAbcCoilConversion,
  matchVehicleDossier,
} from "@/lib/vehicleKnowledge";
import { extractMonoPcmInBrowser } from "@/lib/audio/videoAnalyzer";
import {
  applyRoadWindFilter,
  assessAudioQuality,
  encodeMonoWav16,
  type AudioQualityReport,
} from "@/lib/audio/windFilter";
import { formatSeconds } from "@/components/AcousticVisualizers";

type PreviewState =
  | { status: "loading" }
  | { status: "no_audio" }
  | {
      status: "ready";
      quality: AudioQualityReport;
      origUrl: string;
      filtUrl: string;
    };

export function ContextSetupView({
  session,
  garageVehicles,
  videoBlob,
  durationMs,
  aiConfigured,
  onBack,
  onOpenGarage,
  onStartAnalysis,
}: {
  session: DiagnosticSession;
  garageVehicles: VehicleProfile[];
  videoBlob: Blob | null;
  durationMs: number;
  aiConfigured: boolean;
  onBack: () => void;
  onOpenGarage: () => void;
  onStartAnalysis: (
    vehicle: VehicleProfile,
    context: CaptureContext,
    useAi: boolean
  ) => void;
}) {
  const [zone, setZone] = useState<RecordingZone>(session.context.zone);
  const [conditions, setConditions] = useState<DrivingCondition[]>(
    session.context.conditions
  );
  const [notes, setNotes] = useState(session.context.notes);
  const [windFilterEnabled, setWindFilterEnabled] = useState<boolean>(
    Boolean(session.context.windFilterEnabled)
  );
  const [previewState, setPreviewState] = useState<PreviewState>({
    status: "loading",
  });
  const [playingMode, setPlayingMode] = useState<"orig" | "filt" | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [selectedVehicleId, setSelectedVehicleId] = useState(
    session.vehicle.id ?? ""
  );
  const [year, setYear] = useState(session.vehicle.year);
  const [make, setMake] = useState(session.vehicle.make);
  const [model, setModel] = useState(session.vehicle.model);
  const [trim, setTrim] = useState(session.vehicle.trim ?? "");
  const [engine, setEngine] = useState(session.vehicle.engine);
  const [mileage, setMileage] = useState(session.vehicle.mileage);
  const [vin, setVin] = useState(session.vehicle.vin ?? "");
  const [workshopLibraryKey, setWorkshopLibraryKey] = useState(
    session.vehicle.workshopLibraryKey ?? ""
  );
  const [vehicleNotes, setVehicleNotes] = useState(
    session.vehicle.notes ?? ""
  );

  const hasAnyVehicleData = Boolean(
    selectedVehicleId.trim() ||
      year.trim() ||
      make.trim() ||
      model.trim() ||
      trim.trim() ||
      engine.trim() ||
      mileage.trim() ||
      vin.trim() ||
      workshopLibraryKey.trim() ||
      vehicleNotes.trim()
  );

  const clearVehicle = () => {
    setSelectedVehicleId("");
    setYear("");
    setMake("");
    setModel("");
    setTrim("");
    setEngine("");
    setMileage("");
    setVin("");
    setWorkshopLibraryKey("");
    setVehicleNotes("");
  };

  const sizeMb = (session.fileSizeBytes / (1024 * 1024)).toFixed(1);
  const audioOnly = isAudioMimeType(session.mimeType, session.fileName);

  const stopPreviewPlayback = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    setPlayingMode(null);
  };

  useEffect(() => {
    let cancelled = false;
    let origUrlToRevoke: string | null = null;
    let filtUrlToRevoke: string | null = null;

    stopPreviewPlayback();

    if (!videoBlob || videoBlob.size === 0) {
      setPreviewState({ status: "no_audio" });
      return;
    }

    setPreviewState({ status: "loading" });

    (async () => {
      const pcm = await extractMonoPcmInBrowser(videoBlob);
      if (cancelled) return;
      if (pcm.samples.length === 0) {
        setPreviewState({ status: "no_audio" });
        return;
      }

      const quality = assessAudioQuality(pcm.samples, pcm.sampleRateHz);
      const filtered = applyRoadWindFilter(pcm.samples, pcm.sampleRateHz);

      const origBytes = encodeMonoWav16(pcm.samples, pcm.sampleRateHz);
      const filtBytes = encodeMonoWav16(filtered, pcm.sampleRateHz);
      const origBlob = new Blob([origBytes.buffer as ArrayBuffer], {
        type: "audio/wav",
      });
      const filtBlob = new Blob([filtBytes.buffer as ArrayBuffer], {
        type: "audio/wav",
      });

      origUrlToRevoke = URL.createObjectURL(origBlob);
      filtUrlToRevoke = URL.createObjectURL(filtBlob);

      if (cancelled) {
        URL.revokeObjectURL(origUrlToRevoke);
        URL.revokeObjectURL(filtUrlToRevoke);
        return;
      }

      setPreviewState({
        status: "ready",
        quality,
        origUrl: origUrlToRevoke,
        filtUrl: filtUrlToRevoke,
      });
    })();

    return () => {
      cancelled = true;
      stopPreviewPlayback();
      if (origUrlToRevoke) URL.revokeObjectURL(origUrlToRevoke);
      if (filtUrlToRevoke) URL.revokeObjectURL(filtUrlToRevoke);
    };
  }, [videoBlob]);

  const togglePreviewPlayback = (mode: "orig" | "filt", url: string) => {
    if (playingMode === mode) {
      stopPreviewPlayback();
      return;
    }
    stopPreviewPlayback();
    const audio = new Audio(url);
    audio.onended = () => {
      setPlayingMode(null);
      if (audioRef.current === audio) audioRef.current = null;
    };
    audio.onerror = () => {
      setPlayingMode(null);
      if (audioRef.current === audio) audioRef.current = null;
    };
    audioRef.current = audio;
    setPlayingMode(mode);
    audio.play().catch(() => {
      stopPreviewPlayback();
    });
  };

  const toggleCondition = (id: DrivingCondition) => {
    setConditions((prev) =>
      prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]
    );
  };

  const handleSubmit = (useAi: boolean) => {
    stopPreviewPlayback();
    onStartAnalysis(
      {
        id: selectedVehicleId,
        year,
        make,
        model,
        trim,
        engine,
        mileage,
        vin,
        workshopLibraryKey,
        notes: vehicleNotes,
      },
      {
        zone,
        conditions,
        notes,
        windFilterEnabled:
          windFilterEnabled && previewState.status === "ready",
      },
      useAi
    );
  };

  return (
    <div className="min-h-[100dvh] bg-[#06090F] pb-10">
      <div className="mx-auto max-w-lg px-4 pt-3">
        <header className="mb-4 flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[#1E2B3E] bg-[#0E141F] text-[#F8FAFC]"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <h1 className="text-lg font-bold text-[#F8FAFC]">
            Diagnostic Context
          </h1>
        </header>

        <div className="space-y-4">
          {/* Clip summary */}
          <div className="glass-card-accent flex items-center gap-3 rounded-2xl p-3">
            <div className="flex h-[70px] w-[70px] shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#1E2B3E] bg-[#151E2E]">
              {session.thumbnailDataUrl ? (
                <img
                  src={session.thumbnailDataUrl}
                  alt=""
                  className="h-full w-full object-cover"
                />
              ) : audioOnly ? (
                <Mic className="h-6 w-6 text-[#00E5FF]" />
              ) : (
                <Video className="h-5 w-5 text-[#64748B]" />
              )}
            </div>
            <div>
              <p className="text-sm font-bold text-[#F8FAFC]">
                {audioOnly
                  ? "Audio Clip Ready for Analysis"
                  : "Clip Ready for Analysis"}
              </p>
              <p className="mt-0.5 text-xs font-medium text-[#00E5FF]">
                Duration:{" "}
                {durationMs > 0 ? formatSeconds(durationMs / 1000) : "--"} ·
                Size: {sizeMb} MB
              </p>
              <p className="mt-0.5 text-xs text-[#94A3B8]">
                {audioOnly
                  ? "On-Device FFT + AI Acoustic Diagnosis"
                  : "On-Device FFT + Multimodal AI"}
              </p>
            </div>
          </div>

          {/* Audio Isolation & Preview */}
          <section className="glass-card rounded-2xl p-4">
            <div className="mb-3 flex items-center gap-2">
              <span className="h-3 w-[3px] rounded-full bg-[#00E5FF]" />
              <span className="text-[10.5px] font-bold tracking-[0.1em] text-[#94A3B8]">
                AUDIO ISOLATION &amp; PREVIEW
              </span>
            </div>

            {previewState.status === "loading" && (
              <div className="flex items-center gap-2.5 text-xs text-[#94A3B8]">
                <Loader2 className="h-4 w-4 animate-spin text-[#00E5FF]" />
                <span>
                  Checking clip for wind buffeting &amp; preparing A/B preview...
                </span>
              </div>
            )}

            {previewState.status === "no_audio" && (
              <p className="text-xs text-[#64748B]">
                No local audio track decoded from this clip. Road / Wind Noise
                Filter is unavailable.
              </p>
            )}

            {previewState.status === "ready" && (
              <div className="space-y-3">
                {previewState.quality.severity === "SEVERE" && (
                  <div className="flex items-start gap-2 rounded-xl border border-[#F43F5E]/45 bg-[#F43F5E]/15 p-2.5 text-xs">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F43F5E]" />
                    <div>
                      <p className="font-bold text-[#FDA4AF]">
                        {previewState.quality.warningTitle}
                      </p>
                      <p className="mt-0.5 text-[#F8FAFC]">
                        {previewState.quality.warningMessage}
                      </p>
                    </div>
                  </div>
                )}

                {previewState.quality.severity === "MODERATE" && (
                  <div className="flex items-start gap-2 rounded-xl border border-[#FBBF24]/40 bg-[#FBBF24]/10 p-2.5 text-xs">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FBBF24]" />
                    <div>
                      <p className="font-bold text-[#FBBF24]">
                        {previewState.quality.warningTitle}
                      </p>
                      <p className="mt-0.5 text-[#F8FAFC]">
                        {previewState.quality.warningMessage}
                      </p>
                    </div>
                  </div>
                )}

                {previewState.quality.severity === "CLEAN" && (
                  <div className="flex items-center gap-2 rounded-xl border border-[#10B981]/35 bg-[#10B981]/10 px-2.5 py-2 text-xs font-medium text-[#10B981]">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>Clean mic signal — filter is optional</span>
                  </div>
                )}

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-[#F8FAFC]">
                      Road / Wind Noise Filter
                    </p>
                    <p className="mt-0.5 text-xs leading-relaxed text-[#94A3B8]">
                      Cuts wind &amp; tire roar (&lt;160 Hz) + steady road hiss to
                      isolate rattles, squeals, whines, and knocks. Leave off for
                      deep low-end drones.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={windFilterEnabled}
                    aria-label="Road or Wind Noise Filter"
                    onClick={() => setWindFilterEnabled((v) => !v)}
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition ${
                      windFilterEnabled
                        ? "border-[#00E5FF] bg-[#00E5FF]"
                        : "border-[#1E2B3E] bg-[#151E2E]"
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full transition ${
                        windFilterEnabled
                          ? "translate-x-6 bg-[#02161E]"
                          : "translate-x-1 bg-[#94A3B8]"
                      }`}
                    />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      togglePreviewPlayback("orig", previewState.origUrl)
                    }
                    className={`flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-xs font-semibold transition ${
                      playingMode === "orig"
                        ? "border-[#38BDF8] bg-[#38BDF8]/15 text-[#38BDF8]"
                        : "border-[#1E2B3E] bg-[#151E2E]/70 text-[#F8FAFC] hover:border-[#38BDF8]/60"
                    }`}
                  >
                    {playingMode === "orig" ? (
                      <Square className="h-3.5 w-3.5 fill-current" />
                    ) : (
                      <Play className="h-3.5 w-3.5 fill-current" />
                    )}
                    {playingMode === "orig" ? "Stop Original" : "Play Original"}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      togglePreviewPlayback("filt", previewState.filtUrl)
                    }
                    className={`flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-xs font-semibold transition ${
                      playingMode === "filt" || windFilterEnabled
                        ? "border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]"
                        : "border-[#1E2B3E] bg-[#151E2E]/70 text-[#F8FAFC] hover:border-[#00E5FF]/60"
                    }`}
                  >
                    {playingMode === "filt" ? (
                      <Square className="h-3.5 w-3.5 fill-current" />
                    ) : (
                      <Play className="h-3.5 w-3.5 fill-current" />
                    )}
                    {playingMode === "filt" ? "Stop Filtered" : "Play Filtered"}
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Zone chips */}
          <section className="glass-card rounded-2xl p-4">
            <div className="mb-3 flex items-center gap-2">
              <span className="h-3 w-[3px] rounded-full bg-[#00E5FF]" />
              <span className="text-[10.5px] font-bold tracking-[0.1em] text-[#94A3B8]">
                WHERE WAS THIS FILMED?
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {RECORDING_ZONES.map((z) => {
                const selected = zone === z.id;
                return (
                  <button
                    key={z.id}
                    type="button"
                    onClick={() => setZone(z.id)}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                      selected
                        ? "border-[#00E5FF]/70 bg-[#00E5FF]/20 text-[#00E5FF]"
                        : "border-[#1E2B3E] bg-[#151E2E]/60 text-[#94A3B8] hover:text-white"
                    }`}
                  >
                    {z.label}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Driving conditions & notes */}
          <section className="glass-card rounded-2xl p-4">
            <div className="mb-3 flex items-center gap-2">
              <span className="h-3 w-[3px] rounded-full bg-[#38BDF8]" />
              <span className="text-[10.5px] font-bold tracking-[0.1em] text-[#94A3B8]">
                WHEN DOES THE NOISE HAPPEN?
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {DRIVING_CONDITIONS.map((c) => {
                const selected = conditions.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => toggleCondition(c.id)}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                      selected
                        ? "border-[#38BDF8]/70 bg-[#38BDF8]/20 text-[#38BDF8]"
                        : "border-[#1E2B3E] bg-[#151E2E]/60 text-[#94A3B8] hover:text-white"
                    }`}
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>

            <label className="mt-3.5 block">
              <span className="mb-1.5 block text-xs font-medium text-[#94A3B8]">
                Symptom Notes (optional)
              </span>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g., Louder when turning or right after cold start"
                className="w-full rounded-xl border border-[#1E2B3E] bg-[#151E2E]/70 px-3 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#00E5FF] focus:outline-none"
              />
            </label>
          </section>

          {/* Vehicle details */}
          <section className="glass-card rounded-2xl p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="h-3 w-[3px] rounded-full bg-[#00E5FF]" />
                <span className="text-[10.5px] font-bold tracking-[0.1em] text-[#94A3B8]">
                  VEHICLE DETAILS
                </span>
              </div>
              <div className="flex items-center gap-3">
                {hasAnyVehicleData && (
                  <button
                    type="button"
                    onClick={clearVehicle}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#94A3B8] transition hover:text-[#F43F5E]"
                  >
                    <X className="h-3.5 w-3.5" />
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={onOpenGarage}
                  className="text-xs font-semibold text-[#00E5FF] hover:underline"
                >
                  Manage Garage
                </button>
              </div>
            </div>

            {garageVehicles.length > 0 && (
              <div className="mb-3 flex flex-wrap gap-1.5">
                {garageVehicles.map((gv, gi) => {
                  const selected =
                    selectedVehicleId === (gv.id ?? "") &&
                    year === gv.year &&
                    make === gv.make &&
                    model === gv.model;
                  return (
                    <button
                      key={gv.id || gi}
                      type="button"
                      onClick={() => {
                        if (selected) {
                          clearVehicle();
                        } else {
                          setSelectedVehicleId(gv.id ?? "");
                          setYear(gv.year);
                          setMake(gv.make);
                          setModel(gv.model);
                          setTrim(gv.trim ?? "");
                          setEngine(gv.engine);
                          setMileage(gv.mileage);
                          setVin(gv.vin ?? "");
                          setWorkshopLibraryKey(gv.workshopLibraryKey ?? "");
                          setVehicleNotes(gv.notes ?? "");
                        }
                      }}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                        selected
                          ? "border-[#00E5FF]/70 bg-[#00E5FF]/20 text-[#00E5FF]"
                          : "border-[#1E2B3E] bg-[#151E2E]/60 text-[#94A3B8] hover:text-white"
                      }`}
                    >
                      {formatVehicleDisplayName(gv)}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={clearVehicle}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                    !hasAnyVehicleData
                      ? "border-[#00E5FF]/70 bg-[#00E5FF]/20 text-[#00E5FF]"
                      : "border-[#1E2B3E] bg-[#151E2E]/60 text-[#94A3B8] hover:text-white"
                  }`}
                >
                  None / Other
                </button>
              </div>
            )}

            {(() => {
              const matched = matchVehicleDossier({
                year,
                make,
                model,
                trim,
                engine,
                mileage,
                notes: vehicleNotes,
              });
              const coilConverted = hasAbcCoilConversion({
                year,
                make,
                model,
                trim,
                engine,
                mileage,
                notes: vehicleNotes,
              });
              if (!matched && !coilConverted && !workshopLibraryKey) return null;
              return (
                <div className="mb-3 flex flex-wrap gap-1.5">
                  {matched && (
                    <span className="inline-flex items-center rounded-full border border-[#00E5FF]/40 bg-[#00E5FF]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#00E5FF]">
                      {matched.chassisCode} Diagnostic Profile Active
                    </span>
                  )}
                  {coilConverted && (
                    <span className="inline-flex items-center rounded-full border border-[#10B981]/45 bg-[#10B981]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#10B981]">
                      Coilover / ABC Delete
                    </span>
                  )}
                  {workshopLibraryKey && (
                    <span className="inline-flex items-center rounded-full border border-[#38BDF8]/40 bg-[#38BDF8]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#38BDF8]">
                      {formatWorkshopLabel(workshopLibraryKey)}
                    </span>
                  )}
                </div>
              );
            })()}
            <div className="grid grid-cols-3 gap-2.5">
              <input
                type="text"
                value={year}
                onChange={(e) => setYear(e.target.value)}
                placeholder="Year"
                aria-label="Vehicle year"
                className="rounded-xl border border-[#1E2B3E] bg-[#151E2E]/70 px-3 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#00E5FF] focus:outline-none"
              />
              <input
                type="text"
                value={make}
                onChange={(e) => setMake(e.target.value)}
                placeholder="Make"
                aria-label="Vehicle make"
                className="col-span-2 rounded-xl border border-[#1E2B3E] bg-[#151E2E]/70 px-3 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#00E5FF] focus:outline-none"
              />
            </div>
            <input
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="Model (e.g. CL 600 / Civic)"
              aria-label="Vehicle model"
              className="mt-2.5 w-full rounded-xl border border-[#1E2B3E] bg-[#151E2E]/70 px-3 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#00E5FF] focus:outline-none"
            />
            <div className="mt-2.5 grid grid-cols-5 gap-2.5">
              <input
                type="text"
                value={engine}
                onChange={(e) => setEngine(e.target.value)}
                placeholder="Engine (e.g. 5.5L V12)"
                aria-label="Vehicle engine"
                className="col-span-3 rounded-xl border border-[#1E2B3E] bg-[#151E2E]/70 px-3 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#00E5FF] focus:outline-none"
              />
              <input
                type="text"
                value={mileage}
                onChange={(e) => setMileage(e.target.value)}
                placeholder="Mileage"
                aria-label="Vehicle mileage"
                className="col-span-2 rounded-xl border border-[#1E2B3E] bg-[#151E2E]/70 px-3 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#00E5FF] focus:outline-none"
              />
            </div>
          </section>

          {aiConfigured ? (
            <button
              type="button"
              onClick={() => handleSubmit(true)}
              className="cyan-gradient-btn flex h-[54px] w-full items-center justify-center gap-2 rounded-2xl text-base font-bold transition"
            >
              <Sparkles className="h-5 w-5" />
              {audioOnly ? "Analyze Audio Recording" : "Analyze Audio & Video"}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleSubmit(false)}
              className="flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl border border-[#00E5FF] bg-[#00E5FF]/10 text-sm font-bold text-[#00E5FF]"
            >
              <AudioWaveform className="h-5 w-5" />
              Run Offline Acoustic Analysis
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
