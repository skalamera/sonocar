"use client";

import { useEffect, useRef, useState } from "react";
import {
  AudioWaveform,
  Car,
  ChevronRight,
  Mic,
  Settings,
  Sparkles,
  Trash2,
  Upload,
  Video,
} from "lucide-react";
import {
  RECORDING_ZONES,
  URGENCY_LABELS,
  formatVehicleDisplayName,
  formatVehicleSummaryLine,
  isAudioMimeType,
  type DiagnosticSession,
  type RecordingZone,
  type UrgencyLevel,
  type VehicleProfile,
} from "@/lib/models";

export function urgencyBadgeClasses(urgency: UrgencyLevel): string {
  switch (urgency) {
    case "SAFE_TO_DRIVE":
      return "border-[#10B981]/35 bg-[#10B981]/15 text-[#10B981]";
    case "SERVICE_SOON":
      return "border-[#FBBF24]/35 bg-[#FBBF24]/15 text-[#FBBF24]";
    case "DRIVE_WITH_CAUTION":
      return "border-[#FB923C]/35 bg-[#FB923C]/15 text-[#FB923C]";
    case "DO_NOT_DRIVE":
      return "border-[#F43F5E]/40 bg-[#F43F5E]/15 text-[#F43F5E]";
  }
}

export function urgencyDotClass(urgency: UrgencyLevel): string {
  switch (urgency) {
    case "SAFE_TO_DRIVE":
      return "bg-[#10B981]";
    case "SERVICE_SOON":
      return "bg-[#FBBF24]";
    case "DRIVE_WITH_CAUTION":
      return "bg-[#FB923C]";
    case "DO_NOT_DRIVE":
      return "bg-[#F43F5E]";
  }
}

export function HomeView({
  sessions,
  aiConfigured,
  defaultVehicle,
  garageCount,
  isImporting,
  onSelectVideoFile,
  onOpenLiveCamera,
  onOpenLiveAudio,
  onOpenSession,
  onDeleteSession,
  onOpenGarage,
  onOpenSettings,
}: {
  sessions: DiagnosticSession[];
  aiConfigured: boolean;
  defaultVehicle: VehicleProfile;
  garageCount: number;
  isImporting: boolean;
  onSelectVideoFile: (file: File, zone?: RecordingZone) => void;
  onOpenLiveCamera: () => void;
  onOpenLiveAudio: () => void;
  onOpenSession: (session: DiagnosticSession) => void;
  onDeleteSession: (sessionId: string) => void;
  onOpenGarage: () => void;
  onOpenSettings: () => void;
}) {
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const deleteDialogRef = useRef<HTMLDialogElement | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  useEffect(() => {
    const dlg = deleteDialogRef.current;
    if (!dlg) return;
    if (pendingDeleteId && !dlg.open) {
      dlg.showModal();
    } else if (!pendingDeleteId && dlg.open) {
      dlg.close();
    }
  }, [pendingDeleteId]);

  return (
    <div className="relative min-h-[100dvh] bg-[#06090F] pb-10">
      {/* Ambient top cyan glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-72"
        style={{
          background:
            "radial-gradient(ellipse 75% 65% at 50% 0%, rgba(0,229,255,0.16), rgba(56,189,248,0.05) 55%, transparent 100%)",
        }}
      />

      <div className="relative mx-auto max-w-lg px-4 pt-4">
        {/* Top bar */}
        <header className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#00E5FF]/40 bg-gradient-to-br from-[#00E5FF]/20 to-[#38BDF8]/10">
              <AudioWaveform className="h-5 w-5 text-[#00E5FF]" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-[#F8FAFC]">
                SonoCar
              </h1>
              <p className="text-xs text-[#94A3B8]">
                Acoustic + Vision Diagnostics
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenSettings}
              className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                aiConfigured
                  ? "border-[#10B981]/35 bg-[#10B981]/15 text-[#10B981]"
                  : "border-[#00E5FF]/35 bg-[#00E5FF]/15 text-[#00E5FF]"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  aiConfigured ? "bg-[#10B981]" : "bg-[#00E5FF]"
                }`}
              />
              {aiConfigured ? "AI Ready" : "Acoustic Only"}
            </button>

            <button
              type="button"
              onClick={onOpenGarage}
              aria-label="My Garage"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[#1E2B3E] bg-[#151E2E]/80 text-[#00E5FF] hover:border-[#00E5FF]/40"
            >
              <Car className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Settings"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[#1E2B3E] bg-[#151E2E]/80 text-[#F8FAFC] hover:border-[#00E5FF]/40"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Hidden file inputs for native mobile camera & video upload */}
        <input
          ref={cameraInputRef}
          type="file"
          accept="video/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) onSelectVideoFile(file, "ENGINE_BAY");
          }}
        />
        <input
          ref={uploadInputRef}
          type="file"
          accept="video/*,audio/*,.m4a,.mp3,.wav,.ogg,.flac,.aac"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) onSelectVideoFile(file);
          }}
        />

        {/* Hero card */}
        <section className="glass-card-accent relative overflow-hidden rounded-3xl p-5">
          {/* Decorative sine wave */}
          <svg
            aria-hidden="true"
            viewBox="0 0 120 40"
            className="pointer-events-none absolute top-4 right-4 h-10 w-28 opacity-85"
          >
            <defs>
              <linearGradient id="waveGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#00E5FF" stopOpacity="0.15" />
                <stop offset="100%" stopColor="#00E5FF" stopOpacity="0.85" />
              </linearGradient>
            </defs>
            <path
              d="M2,20 Q12,6 22,20 T42,20 T62,20 T82,20 T102,20 T118,20"
              fill="none"
              stroke="url(#waveGrad)"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </svg>

          <div className="flex items-center gap-2">
            <span className="h-3 w-[3px] rounded-full bg-[#00E5FF]" />
            <span className="text-[10.5px] font-bold tracking-[0.1em] text-[#94A3B8]">
              MULTIMODAL NVH SCANNER
            </span>
          </div>

          <h2 className="mt-2.5 text-2xl font-bold tracking-tight text-[#F8FAFC]">
            Diagnose any car noise
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-[#94A3B8]">
            Film 10–30 seconds near the sound. SonoCar isolates frequency peaks
            and inspects both audio and video frames to pinpoint the issue.
          </p>

          <div className="mt-3.5 flex flex-wrap gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#1E2B3E] bg-[#151E2E]/85 px-2.5 py-1 text-xs font-medium text-[#94A3B8]">
              <AudioWaveform className="h-3.5 w-3.5 text-[#00E5FF]" />
              FFT Spectrum
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#1E2B3E] bg-[#151E2E]/85 px-2.5 py-1 text-xs font-medium text-[#94A3B8]">
              <Video className="h-3.5 w-3.5 text-[#00E5FF]" />
              Video Vision
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#1E2B3E] bg-[#151E2E]/85 px-2.5 py-1 text-xs font-medium text-[#94A3B8]">
              <Sparkles className="h-3.5 w-3.5 text-[#00E5FF]" />
              AI Mechanic
            </span>
          </div>

          <div className="mt-5 space-y-2.5">
            <button
              type="button"
              disabled={isImporting}
              onClick={() => cameraInputRef.current?.click()}
              className="cyan-gradient-btn flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl text-base font-bold transition disabled:opacity-60"
            >
              <Video className="h-5 w-5" />
              Record Video + Audio
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isImporting}
                onClick={onOpenLiveAudio}
                className="flex h-12 items-center justify-center gap-1.5 rounded-2xl border border-[#00E5FF]/40 bg-[#00E5FF]/10 px-3 text-xs font-bold text-[#00E5FF] transition hover:bg-[#00E5FF]/18 disabled:opacity-60"
              >
                <Mic className="h-4 w-4 shrink-0" />
                Record Audio Only
              </button>
              <button
                type="button"
                disabled={isImporting}
                onClick={() => uploadInputRef.current?.click()}
                className="flex h-12 items-center justify-center gap-1.5 rounded-2xl border border-[#1E2B3E] bg-[#151E2E]/50 px-3 text-xs font-semibold text-[#F8FAFC] transition hover:border-[#00E5FF]/40 disabled:opacity-60"
              >
                <Upload className="h-4 w-4 shrink-0 text-[#00E5FF]" />
                {isImporting ? "Reading..." : "Import Audio / Video"}
              </button>
            </div>

            <button
              type="button"
              disabled={isImporting}
              onClick={onOpenLiveCamera}
              className="flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-[#1E2B3E]/80 bg-[#0E141F]/60 text-xs font-semibold text-[#94A3B8] transition hover:border-[#00E5FF]/40 hover:text-[#00E5FF]"
              title="Use in-browser webcam + mic recorder (great on desktop)"
            >
              <Video className="h-3.5 w-3.5 text-[#38BDF8]" />
              Live Browser Camera Recorder
            </button>
          </div>

          {!aiConfigured && (
            <div className="mt-3.5 rounded-xl border border-[#FBBF24]/35 bg-[#FBBF24]/10 p-3 text-xs text-[#FDE68A]">
              Server <code className="font-mono">GEMINI_API_KEY</code> is not set
              yet — offline FFT audio spectrum works now; add the env var on
              your host for AI video + audio diagnosis.
            </div>
          )}
        </section>

        {/* Garage vehicle strip */}
        <button
          type="button"
          onClick={onOpenGarage}
          className="glass-card mt-3.5 flex w-full items-center gap-3 rounded-2xl p-3.5 text-left transition hover:border-[#00E5FF]/35"
        >
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#00E5FF]/25 bg-[#00E5FF]/10">
            <Car className="h-5 w-5 text-[#00E5FF]" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold tracking-[0.1em] text-[#64748B]">
              {garageCount > 0
                ? `MY GARAGE · ${garageCount} ${garageCount === 1 ? "VEHICLE" : "VEHICLES"}`
                : "MY GARAGE · ADD VEHICLES"}
            </p>
            <p className="truncate text-sm font-semibold text-[#F8FAFC]">
              {formatVehicleSummaryLine(defaultVehicle)}
            </p>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-[#00E5FF]" />
        </button>

        {/* Diagnostic history */}
        <div className="mt-5 mb-2.5 flex items-center justify-between px-0.5">
          <div className="flex items-center gap-2">
            <span className="h-3 w-[3px] rounded-full bg-[#00E5FF]" />
            <span className="text-[10.5px] font-bold tracking-[0.1em] text-[#94A3B8]">
              DIAGNOSTIC HISTORY
            </span>
          </div>
          <span className="text-xs text-[#64748B]">{sessions.length} saved</span>
        </div>

        {sessions.length === 0 ? (
          <div className="glass-card flex flex-col items-center rounded-2xl p-6 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full border border-[#1E2B3E] bg-[#151E2E]">
              <AudioWaveform className="h-6 w-6 text-[#00E5FF]/70" />
            </div>
            <p className="mt-2.5 text-sm font-semibold text-[#F8FAFC]">
              No diagnostics yet
            </p>
            <p className="mt-1 text-xs text-[#94A3B8]">
              Record under the hood, near a wheel, or import a clip to inspect it.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {sessions.map((session) => {
              const title =
                session.report?.headline ||
                session.telemetry?.acousticCharacter ||
                `${RECORDING_ZONES.find((z) => z.id === session.context.zone)?.label ?? "Vehicle"} Clip`;
              const zoneShort =
                RECORDING_ZONES.find((z) => z.id === session.context.zone)
                  ?.shortLabel ?? "Clip";
              const dateStr = new Date(session.createdAtMs).toLocaleString([], {
                month: "short",
                day: "numeric",
                hour: "numeric",
                minute: "2-digit",
              });

              return (
                <div
                  key={session.id}
                  className="glass-card flex items-center gap-3 rounded-2xl p-3 transition hover:border-[#00E5FF]/35"
                >
                  <button
                    type="button"
                    onClick={() => onOpenSession(session)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <div className="relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#1E2B3E] bg-[#151E2E]">
                      {session.thumbnailDataUrl ? (
                        <img
                          src={session.thumbnailDataUrl}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                      ) : isAudioMimeType(session.mimeType, session.fileName) ? (
                        <div className="flex flex-col items-center gap-0.5 text-[#00E5FF]">
                          <Mic className="h-5 w-5" />
                          <span className="text-[8.5px] font-bold tracking-wider">
                            AUDIO
                          </span>
                        </div>
                      ) : (
                        <Video className="h-5 w-5 text-[#64748B]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {session.report ? (
                          <span
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-bold ${urgencyBadgeClasses(
                              session.report.urgency_level
                            )}`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${urgencyDotClass(
                                session.report.urgency_level
                              )}`}
                            />
                            {URGENCY_LABELS[session.report.urgency_level]}
                          </span>
                        ) : (
                          <span className="text-[10.5px] font-bold text-[#00E5FF]">
                            {session.telemetry ? "ACOUSTIC ONLY" : "PENDING"}
                          </span>
                        )}
                        <span className="text-[11px] text-[#64748B]">
                          {dateStr}
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-sm font-bold text-[#F8FAFC]">
                        {title}
                      </p>
                      <p className="truncate text-xs text-[#94A3B8]">
                        {formatVehicleDisplayName(session.vehicle)} · {zoneShort}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    aria-label="Delete diagnostic"
                    onClick={() => setPendingDeleteId(session.id)}
                    className="rounded-lg p-2 text-[#64748B] hover:bg-[#151E2E] hover:text-[#F43F5E]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Native <dialog> delete confirmation (Modern Web Guidance) */}
      <dialog
        ref={deleteDialogRef}
        aria-labelledby="delete-dialog-title"
        onClose={() => {
          const dlg = deleteDialogRef.current;
          const choice = dlg?.returnValue;
          if (dlg) dlg.returnValue = "";
          if (choice === "delete" && pendingDeleteId) {
            onDeleteSession(pendingDeleteId);
          }
          setPendingDeleteId(null);
        }}
        className="m-auto w-[min(90vw,360px)] rounded-2xl border border-[#1E2B3E] bg-[#151E2E] p-5 text-[#F8FAFC] shadow-2xl"
      >
        <h1 id="delete-dialog-title" className="text-base font-bold">
          Delete Diagnostic?
        </h1>
        <p className="mt-2 text-sm text-[#94A3B8]">
          This removes the saved video clip and its diagnostic report from this
          browser.
        </p>
        <form method="dialog" className="mt-5 flex justify-end gap-2">
          <button
            value="cancel"
            autoFocus
            className="rounded-xl border border-[#1E2B3E] bg-[#0E141F] px-4 py-2 text-sm font-semibold text-[#94A3B8] hover:text-white"
          >
            Cancel
          </button>
          <button
            value="delete"
            className="rounded-xl bg-[#F43F5E] px-4 py-2 text-sm font-bold text-white hover:brightness-110"
          >
            Delete
          </button>
        </form>
      </dialog>
    </div>
  );
}
