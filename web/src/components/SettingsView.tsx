"use client";

import { useState } from "react";
import { ArrowLeft, Check, CheckCircle2, Cloud, PlayCircle } from "lucide-react";
import type { GeminiModelId, VehicleProfile } from "@/lib/models";

export function SettingsView({
  aiConfigured,
  initialModel,
  initialVehicle,
  onBack,
  onReplayIntro,
  onSave,
}: {
  aiConfigured: boolean;
  initialModel: GeminiModelId;
  initialVehicle: VehicleProfile;
  onBack: () => void;
  onReplayIntro: () => void;
  onSave: (model: GeminiModelId, vehicle: VehicleProfile) => void;
}) {
  const [selectedModel, setSelectedModel] =
    useState<GeminiModelId>(initialModel);
  const [year, setYear] = useState(initialVehicle.year);
  const [make, setMake] = useState(initialVehicle.make);
  const [modelName, setModelName] = useState(initialVehicle.model);
  const [engine, setEngine] = useState(initialVehicle.engine);
  const [mileage, setMileage] = useState(initialVehicle.mileage);
  const [saved, setSaved] = useState(false);

  const handleSave = () => {
    onSave(selectedModel, { year, make, model: modelName, engine, mileage });
    setSaved(true);
    window.setTimeout(() => setSaved(false), 2200);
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
          <h1 className="text-lg font-bold text-[#F8FAFC]">Settings</h1>
        </header>

        <div className="space-y-4">
          {/* Hosted Gemini Status */}
          <section className="glass-card-accent rounded-2xl p-4">
            <div className="flex items-center gap-2">
              <span className="h-3 w-[3px] rounded-full bg-[#00E5FF]" />
              <span className="text-[10.5px] font-bold tracking-[0.1em] text-[#94A3B8]">
                HOSTED GEMINI BACKEND
              </span>
            </div>
            <div className="mt-3 flex items-start gap-3">
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                  aiConfigured
                    ? "border-[#10B981]/35 bg-[#10B981]/15 text-[#10B981]"
                    : "border-[#FBBF24]/35 bg-[#FBBF24]/15 text-[#FBBF24]"
                }`}
              >
                {aiConfigured ? (
                  <CheckCircle2 className="h-5 w-5" />
                ) : (
                  <Cloud className="h-5 w-5" />
                )}
              </div>
              <div>
                <p className="text-sm font-bold text-[#F8FAFC]">
                  {aiConfigured
                    ? "Hosted AI Ready"
                    : "Server GEMINI_API_KEY Not Set"}
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-[#94A3B8]">
                  {aiConfigured
                    ? "Your Gemini API key is secured server-side. Visitors can diagnose car videos immediately without entering a key."
                    : "Set GEMINI_API_KEY in .env.local or your Vercel project environment variables to enable AI video + audio diagnostics."}
                </p>
              </div>
            </div>
          </section>

          {/* Model selector */}
          <section className="glass-card rounded-2xl p-4">
            <div className="mb-3 flex items-center gap-2">
              <span className="h-3 w-[3px] rounded-full bg-[#00E5FF]" />
              <span className="text-[10.5px] font-bold tracking-[0.1em] text-[#94A3B8]">
                GEMINI DIAGNOSTIC MODEL
              </span>
            </div>

            <div className="space-y-2.5">
              <label
                className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition ${
                  selectedModel === "gemini-4-hydrogen"
                    ? "border-[#00E5FF] bg-[#00E5FF]/10"
                    : "border-[#1E2B3E] bg-[#151E2E]/45"
                }`}
              >
                <input
                  type="radio"
                  name="gemini-model"
                  value="gemini-4-hydrogen"
                  checked={selectedModel === "gemini-4-hydrogen"}
                  onChange={() => setSelectedModel("gemini-4-hydrogen")}
                  className="h-4 w-4 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-[#F8FAFC]">
                      Gemini 4 Hydrogen
                    </span>
                    <span className="rounded bg-[#10B981]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#10B981]">
                      FREE TIER
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#94A3B8]">
                    Fast multimodal video + audio diagnosis (Recommended)
                  </p>
                </div>
              </label>

              <label
                className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition ${
                  selectedModel === "gemini-4-neon"
                    ? "border-[#00E5FF] bg-[#00E5FF]/10"
                    : "border-[#1E2B3E] bg-[#151E2E]/45"
                }`}
              >
                <input
                  type="radio"
                  name="gemini-model"
                  value="gemini-4-neon"
                  checked={selectedModel === "gemini-4-neon"}
                  onChange={() => setSelectedModel("gemini-4-neon")}
                  className="h-4 w-4 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-[#F8FAFC]">
                      Gemini 4 Neon
                    </span>
                    <span className="rounded bg-[#FBBF24]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#FBBF24]">
                      PAID TIER
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#94A3B8]">
                    Deeper frontier reasoning for subtle or complex faults
                  </p>
                </div>
              </label>
            </div>
          </section>

          {/* Default vehicle profile */}
          <section className="glass-card rounded-2xl p-4">
            <div className="flex items-center gap-2">
              <span className="h-3 w-[3px] rounded-full bg-[#00E5FF]" />
              <span className="text-[10.5px] font-bold tracking-[0.1em] text-[#94A3B8]">
                DEFAULT VEHICLE PROFILE
              </span>
            </div>
            <p className="mt-1.5 text-xs text-[#94A3B8]">
              Saved locally in your browser and pre-filled for new clips.
            </p>

            <div className="mt-3 grid grid-cols-3 gap-2.5">
              <input
                type="text"
                value={year}
                onChange={(e) => setYear(e.target.value)}
                placeholder="Year"
                aria-label="Default year"
                className="rounded-xl border border-[#1E2B3E] bg-[#151E2E]/70 px-3 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#00E5FF] focus:outline-none"
              />
              <input
                type="text"
                value={make}
                onChange={(e) => setMake(e.target.value)}
                placeholder="Make"
                aria-label="Default make"
                className="col-span-2 rounded-xl border border-[#1E2B3E] bg-[#151E2E]/70 px-3 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#00E5FF] focus:outline-none"
              />
            </div>
            <input
              type="text"
              value={modelName}
              onChange={(e) => setModelName(e.target.value)}
              placeholder="Model"
              aria-label="Default model"
              className="mt-2.5 w-full rounded-xl border border-[#1E2B3E] bg-[#151E2E]/70 px-3 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#00E5FF] focus:outline-none"
            />
            <div className="mt-2.5 grid grid-cols-5 gap-2.5">
              <input
                type="text"
                value={engine}
                onChange={(e) => setEngine(e.target.value)}
                placeholder="Engine"
                aria-label="Default engine"
                className="col-span-3 rounded-xl border border-[#1E2B3E] bg-[#151E2E]/70 px-3 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#00E5FF] focus:outline-none"
              />
              <input
                type="text"
                value={mileage}
                onChange={(e) => setMileage(e.target.value)}
                placeholder="Mileage"
                aria-label="Default mileage"
                className="col-span-2 rounded-xl border border-[#1E2B3E] bg-[#151E2E]/70 px-3 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#00E5FF] focus:outline-none"
              />
            </div>
          </section>

          <button
            type="button"
            onClick={handleSave}
            className="cyan-gradient-btn flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl text-base font-bold transition"
          >
            {saved && <Check className="h-5 w-5" />}
            {saved ? "Settings Saved" : "Save Settings"}
          </button>

          <button
            type="button"
            onClick={onReplayIntro}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-[#1E2B3E] bg-[#0E141F] text-sm font-semibold text-[#94A3B8] transition hover:border-[#00E5FF]/40 hover:text-[#00E5FF]"
          >
            <PlayCircle className="h-4 w-4 text-[#00E5FF]" />
            Replay Logo Reveal
          </button>
        </div>
      </div>
    </div>
  );
}
