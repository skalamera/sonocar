"use client";

import { useState } from "react";
import { ArrowLeft, AudioWaveform, Sparkles, Video } from "lucide-react";
import {
  DRIVING_CONDITIONS,
  RECORDING_ZONES,
  type CaptureContext,
  type DiagnosticSession,
  type DrivingCondition,
  type RecordingZone,
  type VehicleProfile,
} from "@/lib/models";
import { formatSeconds } from "@/components/AcousticVisualizers";

export function ContextSetupView({
  session,
  durationMs,
  aiConfigured,
  onBack,
  onStartAnalysis,
}: {
  session: DiagnosticSession;
  durationMs: number;
  aiConfigured: boolean;
  onBack: () => void;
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

  const [year, setYear] = useState(session.vehicle.year);
  const [make, setMake] = useState(session.vehicle.make);
  const [model, setModel] = useState(session.vehicle.model);
  const [engine, setEngine] = useState(session.vehicle.engine);
  const [mileage, setMileage] = useState(session.vehicle.mileage);

  const sizeMb = (session.fileSizeBytes / (1024 * 1024)).toFixed(1);

  const toggleCondition = (id: DrivingCondition) => {
    setConditions((prev) =>
      prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]
    );
  };

  const handleSubmit = (useAi: boolean) => {
    onStartAnalysis(
      { year, make, model, engine, mileage },
      { zone, conditions, notes },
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
              ) : (
                <Video className="h-5 w-5 text-[#64748B]" />
              )}
            </div>
            <div>
              <p className="text-sm font-bold text-[#F8FAFC]">
                Clip Ready for Analysis
              </p>
              <p className="mt-0.5 text-xs font-medium text-[#00E5FF]">
                Duration:{" "}
                {durationMs > 0 ? formatSeconds(durationMs / 1000) : "--"} ·
                Size: {sizeMb} MB
              </p>
              <p className="mt-0.5 text-xs text-[#94A3B8]">
                On-Device FFT + Multimodal AI
              </p>
            </div>
          </div>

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
            <div className="mb-3 flex items-center gap-2">
              <span className="h-3 w-[3px] rounded-full bg-[#00E5FF]" />
              <span className="text-[10.5px] font-bold tracking-[0.1em] text-[#94A3B8]">
                VEHICLE DETAILS
              </span>
            </div>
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
              Analyze Audio & Video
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
