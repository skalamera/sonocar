"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Car,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  EMPTY_VEHICLE,
  formatVehicleDisplayName,
  type VehicleProfile,
} from "@/lib/models";
import {
  CL600_2003_PRESET,
  STRUTMASTERS_NOTE_SNIPPET,
  formatWorkshopLabel,
  hasAbcCoilConversion,
  isCharmManualUrl,
  matchVehicleDossier,
} from "@/lib/vehicleKnowledge";

interface RecallItem {
  campaignNumber: string;
  reportDate: string;
  component: string;
  summary: string;
  consequence: string;
  remedy: string;
}

export function GarageView({
  vehicles,
  activeVehicleId,
  onBack,
  onSelectActive,
  onSaveVehicle,
  onDeleteVehicle,
}: {
  vehicles: VehicleProfile[];
  activeVehicleId: string | null;
  onBack: () => void;
  onSelectActive: (id: string) => void;
  onSaveVehicle: (vehicle: VehicleProfile, setActive: boolean) => void;
  onDeleteVehicle: (id: string) => void;
}) {
  const [workshopKeys, setWorkshopKeys] = useState<string[]>([]);
  const [workshopConfigured, setWorkshopConfigured] = useState(false);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<VehicleProfile | null>(null);
  const [pendingDelete, setPendingDelete] = useState<VehicleProfile | null>(
    null
  );

  // Per-card NHTSA recalls cache
  const [recallsByCar, setRecallsByCar] = useState<
    Record<string, { loading: boolean; open: boolean; items?: RecallItem[] }>
  >({});

  useEffect(() => {
    fetch("/api/workshop/keys")
      .then((r) => r.json())
      .then((data: { configured?: boolean; keys?: string[] }) => {
        setWorkshopConfigured(Boolean(data.configured));
        setWorkshopKeys(Array.isArray(data.keys) ? data.keys : []);
      })
      .catch(() => {});
  }, []);

  const hasCl600 = vehicles.some((v) => matchVehicleDossier(v) !== null);

  const toggleRecalls = async (car: VehicleProfile) => {
    const id = car.id || formatVehicleDisplayName(car);
    const existing = recallsByCar[id];
    if (existing?.items) {
      setRecallsByCar((prev) => ({
        ...prev,
        [id]: { ...existing, open: !existing.open },
      }));
      return;
    }

    setRecallsByCar((prev) => ({
      ...prev,
      [id]: { loading: true, open: true },
    }));
    try {
      const res = await fetch("/api/vehicle/recalls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vin: car.vin,
          make: car.make,
          model: car.model,
          year: car.year,
        }),
      });
      const json = (await res.json()) as { recalls?: RecallItem[] };
      setRecallsByCar((prev) => ({
        ...prev,
        [id]: {
          loading: false,
          open: true,
          items: Array.isArray(json.recalls) ? json.recalls : [],
        },
      }));
    } catch {
      setRecallsByCar((prev) => ({
        ...prev,
        [id]: { loading: false, open: true, items: [] },
      }));
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#06090F] pb-12">
      <div className="mx-auto max-w-lg px-4 pt-3">
        <header className="mb-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[#1E2B3E] bg-[#0E141F] text-[#F8FAFC]"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div>
              <h1 className="text-lg font-bold text-[#F8FAFC]">My Garage</h1>
              <p className="text-xs text-[#94A3B8]">
                {vehicles.length} saved · Active vehicle pre-fills new scans
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setEditorOpen(true);
            }}
            className="inline-flex items-center gap-1 rounded-full border border-[#00E5FF]/50 bg-[#00E5FF]/15 px-3 py-1.5 text-xs font-bold text-[#00E5FF] transition hover:bg-[#00E5FF]/25"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Vehicle
          </button>
        </header>

        <div className="space-y-3.5">
          {!hasCl600 && (
            <section className="glass-card-accent rounded-2xl p-4">
              <div className="mb-2 flex items-center gap-2">
                <span className="h-3 w-[3px] rounded-full bg-[#00E5FF]" />
                <span className="text-[10.5px] font-bold tracking-[0.1em] text-[#94A3B8]">
                  FEATURED MODEL PROFILE
                </span>
              </div>
              <h2 className="text-base font-bold text-[#F8FAFC]">
                2003 Mercedes-Benz CL 600 (C215 · M275)
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
                Live Operation CHARM factory service manual retrieval (WIS),
                built-in C215 ABC suspension &amp; M275 Biturbo V12 acoustic
                signatures, and NHTSA VIN/recall lookups.
              </p>
              <button
                type="button"
                onClick={() =>
                  onSaveVehicle(
                    { ...CL600_2003_PRESET, id: crypto.randomUUID() },
                    true
                  )
                }
                className="cyan-gradient-btn mt-3 flex h-11 w-full items-center justify-center gap-1.5 rounded-xl text-sm font-bold"
              >
                <Plus className="h-4 w-4" />
                Add 2003 CL 600 to Garage
              </button>
            </section>
          )}

          {vehicles.length === 0 ? (
            <div className="glass-card flex flex-col items-center rounded-2xl p-6 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full border border-[#1E2B3E] bg-[#151E2E]">
                <Car className="h-6 w-6 text-[#00E5FF]" />
              </div>
              <p className="mt-3 text-base font-bold text-[#F8FAFC]">
                Your Garage is Empty
              </p>
              <p className="mt-1 max-w-xs text-xs text-[#94A3B8]">
                Save multiple vehicles with VINs, engines, and model-specific
                diagnostic profiles.
              </p>
              <button
                type="button"
                onClick={() => {
                  setEditing(null);
                  setEditorOpen(true);
                }}
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl border border-[#00E5FF]/55 bg-[#00E5FF]/15 px-4 py-2 text-xs font-bold text-[#00E5FF]"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Custom Vehicle
              </button>
            </div>
          ) : (
            vehicles.map((car, index) => {
              const cid = car.id || String(index);
              const isActive =
                car.id === activeVehicleId || (!activeVehicleId && index === 0);
              const dossier = matchVehicleDossier(car);
              const recState = recallsByCar[cid];

              return (
                <article
                  key={cid}
                  className={`rounded-2xl p-4 ${
                    isActive ? "glass-card-accent" : "glass-card"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-base font-bold text-[#F8FAFC]">
                        {formatVehicleDisplayName(car)}
                      </h3>
                      <p className="mt-0.5 text-xs text-[#94A3B8]">
                        {[
                          car.engine.trim() || null,
                          car.mileage.trim() ? `${car.mileage.trim()} mi` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ") || "Add engine/mileage details"}
                      </p>
                    </div>
                    {isActive && (
                      <span className="shrink-0 rounded-full border border-[#10B981]/45 bg-[#10B981]/15 px-2.5 py-0.5 text-[10.5px] font-bold text-[#10B981]">
                        ACTIVE
                      </span>
                    )}
                  </div>

                  {(dossier || car.workshopLibraryKey || car.vin) && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {dossier && (
                        <span className="inline-flex items-center rounded-full border border-[#00E5FF]/40 bg-[#00E5FF]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#00E5FF]">
                          {dossier.chassisCode} Profile Active
                        </span>
                      )}
                      {hasAbcCoilConversion(car) && (
                        <span className="inline-flex items-center rounded-full border border-[#10B981]/45 bg-[#10B981]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#10B981]">
                          Coilover / ABC Delete
                        </span>
                      )}
                      {car.workshopLibraryKey &&
                        (isCharmManualUrl(car.workshopLibraryKey) ? (
                          <a
                            href={car.workshopLibraryKey}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-full border border-[#38BDF8]/45 bg-[#38BDF8]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#38BDF8] transition hover:bg-[#38BDF8]/20"
                          >
                            <BookOpen className="h-3 w-3" />
                            {formatWorkshopLabel(car.workshopLibraryKey)}
                            <ExternalLink className="h-2.5 w-2.5 opacity-80" />
                          </a>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#38BDF8]/40 bg-[#38BDF8]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#38BDF8]">
                            <BookOpen className="h-3 w-3" />
                            {formatWorkshopLabel(car.workshopLibraryKey)}
                          </span>
                        ))}
                      {car.vin && (
                        <span className="inline-flex items-center rounded-full border border-[#1E2B3E] bg-[#151E2E] px-2.5 py-0.5 font-mono text-[10.5px] text-[#94A3B8]">
                          VIN {car.vin}
                        </span>
                      )}
                    </div>
                  )}

                  {car.notes && (
                    <p className="mt-2 line-clamp-2 text-xs text-[#64748B]">
                      {car.notes}
                    </p>
                  )}

                  <div className="mt-3.5 flex items-center gap-2">
                    {!isActive && car.id && (
                      <button
                        type="button"
                        onClick={() => onSelectActive(car.id!)}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#00E5FF]/60 bg-[#00E5FF]/12 py-2 text-xs font-bold text-[#00E5FF]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Set Active
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => toggleRecalls(car)}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#1E2B3E] bg-[#151E2E]/70 py-2 text-xs font-semibold text-[#F8FAFC] hover:border-[#38BDF8]/50"
                    >
                      {recState?.loading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#38BDF8]" />
                      ) : (
                        <AlertTriangle className="h-3.5 w-3.5 text-[#38BDF8]" />
                      )}
                      {recState?.items
                        ? `Recalls (${recState.items.length})`
                        : "Check Recalls"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(car);
                        setEditorOpen(true);
                      }}
                      aria-label="Edit vehicle"
                      className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#1E2B3E] bg-[#151E2E]/60 text-[#94A3B8] hover:text-white"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDelete(car)}
                      aria-label="Delete vehicle"
                      className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#1E2B3E] bg-[#151E2E]/60 text-[#F43F5E] hover:border-[#F43F5E]/50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {recState?.open && recState.items && (
                    <div className="mt-3 space-y-2 rounded-xl border border-[#1E2B3E] bg-[#151E2E]/70 p-3">
                      {recState.items.length === 0 ? (
                        <p className="text-xs text-[#10B981]">
                          No NHTSA safety recalls returned for this vehicle.
                        </p>
                      ) : (
                        recState.items.slice(0, 5).map((r, ri) => (
                          <div key={`${r.campaignNumber}-${ri}`}>
                            <p className="text-xs font-bold text-[#FBBF24]">
                              {r.campaignNumber} · {r.component}
                            </p>
                            {r.summary && (
                              <p className="mt-0.5 text-xs text-[#94A3B8]">
                                {r.summary.slice(0, 240)}
                              </p>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      </div>

      {editorOpen && (
        <VehicleEditorModal
          initial={editing}
          workshopKeys={workshopKeys}
          workshopConfigured={workshopConfigured}
          onClose={() => setEditorOpen(false)}
          onSave={(saved) => {
            onSaveVehicle(saved, true);
            setEditorOpen(false);
          }}
        />
      )}

      {pendingDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-[#1E2B3E] bg-[#151E2E] p-5 text-[#F8FAFC]">
            <h3 className="text-base font-bold">
              Remove {formatVehicleDisplayName(pendingDelete)}?
            </h3>
            <p className="mt-1.5 text-sm text-[#94A3B8]">
              Removes this car from your Garage. Saved diagnostic history reports
              remain untouched.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingDelete(null)}
                className="rounded-xl px-4 py-2 text-sm text-[#94A3B8] hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (pendingDelete.id) onDeleteVehicle(pendingDelete.id);
                  setPendingDelete(null);
                }}
                className="rounded-xl bg-[#F43F5E]/20 px-4 py-2 text-sm font-semibold text-[#F43F5E]"
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function VehicleEditorModal({
  initial,
  workshopKeys,
  workshopConfigured,
  onClose,
  onSave,
}: {
  initial: VehicleProfile | null;
  workshopKeys: string[];
  workshopConfigured: boolean;
  onClose: () => void;
  onSave: (v: VehicleProfile) => void;
}) {
  const [vin, setVin] = useState(initial?.vin ?? "");
  const [year, setYear] = useState(initial?.year ?? "");
  const [make, setMake] = useState(initial?.make ?? "");
  const [model, setModel] = useState(initial?.model ?? "");
  const [trim, setTrim] = useState(initial?.trim ?? "");
  const [engine, setEngine] = useState(initial?.engine ?? "");
  const [mileage, setMileage] = useState(initial?.mileage ?? "");
  const [workshopLibraryKey, setWorkshopLibraryKey] = useState(
    initial?.workshopLibraryKey ?? ""
  );
  const [notes, setNotes] = useState(initial?.notes ?? "");

  const [vinBusy, setVinBusy] = useState(false);
  const [vinStatus, setVinStatus] = useState<{
    ok: boolean;
    msg: string;
  } | null>(null);

  const [charmBusy, setCharmBusy] = useState(false);
  const [charmMatches, setCharmMatches] = useState<
    Array<{ label: string; url: string }>
  >([]);
  const [charmMessage, setCharmMessage] = useState<string | null>(null);

  const handleFindCharm = async () => {
    setCharmBusy(true);
    setCharmMessage(null);
    setCharmMatches([]);
    try {
      const qs = new URLSearchParams({
        make: make.trim(),
        year: year.trim(),
        model: model.trim(),
      });
      const res = await fetch(`/api/workshop/charm-lookup?${qs.toString()}`);
      const json = (await res.json()) as {
        matches?: Array<{ label: string; url: string }>;
        error?: string;
      };
      if (!res.ok) {
        setCharmMessage(json.error || "CHARM lookup failed.");
        return;
      }
      const list = Array.isArray(json.matches) ? json.matches : [];
      setCharmMatches(list);
      if (list.length === 0) {
        setCharmMessage(
          "No Operation CHARM manual matched that Year/Make (covers 1982–2013)."
        );
      } else if (list.length === 1) {
        setWorkshopLibraryKey(list[0].url);
        setCharmMessage(`Linked: ${list[0].label}`);
      } else {
        setCharmMessage("Tap a matching factory manual below to link it:");
      }
    } catch {
      setCharmMessage("Could not reach Operation CHARM lookup endpoint.");
    } finally {
      setCharmBusy(false);
    }
  };

  const handleDecodeVin = async () => {
    setVinBusy(true);
    setVinStatus(null);
    try {
      const res = await fetch(
        `/api/vehicle/vin?vin=${encodeURIComponent(vin.trim())}`
      );
      const json = (await res.json()) as {
        vin?: string;
        year?: string;
        make?: string;
        model?: string;
        trim?: string;
        engine?: string;
        error?: string;
      };
      if (!res.ok) {
        setVinStatus({ ok: false, msg: json.error || "VIN decode failed." });
        return;
      }
      if (json.vin) setVin(json.vin);
      if (json.year) setYear(json.year);
      if (json.make) setMake(json.make);
      if (json.model) setModel(json.model);
      if (json.trim) setTrim(json.trim);
      if (json.engine) setEngine(json.engine);
      setVinStatus({ ok: true, msg: "Decoded via NHTSA VPIC" });
    } catch {
      setVinStatus({ ok: false, msg: "Could not reach NHTSA VPIC service." });
    } finally {
      setVinBusy(false);
    }
  };

  const applyCl600Preset = () => {
    setYear(CL600_2003_PRESET.year);
    setMake(CL600_2003_PRESET.make);
    setModel(CL600_2003_PRESET.model);
    setTrim(CL600_2003_PRESET.trim ?? "");
    setEngine(CL600_2003_PRESET.engine);
    if (!workshopLibraryKey.trim()) {
      setWorkshopLibraryKey(CL600_2003_PRESET.workshopLibraryKey ?? "");
    }
    if (!notes.trim()) {
      setNotes(CL600_2003_PRESET.notes ?? "");
    }
  };

  const handleSave = () => {
    onSave({
      ...EMPTY_VEHICLE,
      id: initial?.id || crypto.randomUUID(),
      vin: vin.trim().toUpperCase(),
      year: year.trim(),
      make: make.trim(),
      model: model.trim(),
      trim: trim.trim(),
      engine: engine.trim(),
      mileage: mileage.trim(),
      workshopLibraryKey: workshopLibraryKey.trim(),
      notes: notes.trim(),
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-3 backdrop-blur-sm sm:items-center">
      <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-3xl border border-[#1E2B3E] bg-[#0E141F] p-5 text-[#F8FAFC]">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold">
            {initial ? "Edit Vehicle" : "Add Vehicle to Garage"}
          </h2>
          <button
            type="button"
            onClick={applyCl600Preset}
            className="inline-flex items-center gap-1 rounded-full border border-[#00E5FF]/45 bg-[#00E5FF]/12 px-2.5 py-1 text-[11px] font-semibold text-[#00E5FF]"
          >
            <Sparkles className="h-3 w-3" />
            2003 CL 600 Preset
          </button>
        </div>

        <div className="mt-4 space-y-2.5">
          <div className="flex gap-2">
            <input
              type="text"
              value={vin}
              onChange={(e) => setVin(e.target.value.toUpperCase())}
              placeholder="17-char VIN (optional)"
              aria-label="Vehicle VIN"
              className="flex-1 rounded-xl border border-[#1E2B3E] bg-[#151E2E]/75 px-3 py-2 font-mono text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#00E5FF] focus:outline-none"
            />
            <button
              type="button"
              disabled={vinBusy || vin.trim().length < 17}
              onClick={handleDecodeVin}
              className="inline-flex items-center gap-1 rounded-xl border border-[#00E5FF]/55 bg-[#00E5FF]/12 px-3 py-2 text-xs font-bold text-[#00E5FF] disabled:opacity-45"
            >
              {vinBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Search className="h-3.5 w-3.5" />
              )}
              Decode
            </button>
          </div>
          {vinStatus && (
            <p
              className={`text-xs ${
                vinStatus.ok ? "text-[#10B981]" : "text-[#FBBF24]"
              }`}
            >
              {vinStatus.msg}
            </p>
          )}

          <div className="grid grid-cols-3 gap-2">
            <input
              type="text"
              value={year}
              onChange={(e) => setYear(e.target.value)}
              placeholder="Year"
              className="rounded-xl border border-[#1E2B3E] bg-[#151E2E]/75 px-3 py-2 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#00E5FF] focus:outline-none"
            />
            <input
              type="text"
              value={make}
              onChange={(e) => setMake(e.target.value)}
              placeholder="Make"
              className="col-span-2 rounded-xl border border-[#1E2B3E] bg-[#151E2E]/75 px-3 py-2 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#00E5FF] focus:outline-none"
            />
          </div>

          <input
            type="text"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="Model (e.g. CL 600)"
            className="w-full rounded-xl border border-[#1E2B3E] bg-[#151E2E]/75 px-3 py-2 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#00E5FF] focus:outline-none"
          />

          <input
            type="text"
            value={trim}
            onChange={(e) => setTrim(e.target.value)}
            placeholder="Trim / Chassis (e.g. C215 V12 Biturbo)"
            className="w-full rounded-xl border border-[#1E2B3E] bg-[#151E2E]/75 px-3 py-2 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#00E5FF] focus:outline-none"
          />

          <div className="grid grid-cols-5 gap-2">
            <input
              type="text"
              value={engine}
              onChange={(e) => setEngine(e.target.value)}
              placeholder="Engine (e.g. M275 V12)"
              className="col-span-3 rounded-xl border border-[#1E2B3E] bg-[#151E2E]/75 px-3 py-2 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#00E5FF] focus:outline-none"
            />
            <input
              type="text"
              value={mileage}
              onChange={(e) => setMileage(e.target.value)}
              placeholder="Mileage"
              className="col-span-2 rounded-xl border border-[#1E2B3E] bg-[#151E2E]/75 px-3 py-2 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#00E5FF] focus:outline-none"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label className="text-[11px] font-semibold text-[#94A3B8]">
                Factory Service Manual (Operation CHARM URL or Key)
              </label>
              <button
                type="button"
                disabled={charmBusy || !make.trim() || !year.trim()}
                onClick={handleFindCharm}
                className="inline-flex items-center gap-1 rounded-lg border border-[#38BDF8]/50 bg-[#38BDF8]/12 px-2 py-0.5 text-[10.5px] font-bold text-[#38BDF8] disabled:opacity-45"
              >
                {charmBusy ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <BookOpen className="h-3 w-3" />
                )}
                Find CHARM Manual
              </button>
            </div>
            <input
              type="text"
              value={workshopLibraryKey}
              onChange={(e) => setWorkshopLibraryKey(e.target.value)}
              placeholder="https://charm.li/Mercedes%20Benz/2003/..."
              className="w-full rounded-xl border border-[#1E2B3E] bg-[#151E2E]/75 px-3 py-2 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#00E5FF] focus:outline-none"
            />
            {charmMessage && (
              <p className="mt-1 text-[11px] text-[#38BDF8]">{charmMessage}</p>
            )}
            {charmMatches.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {charmMatches.map((m) => (
                  <button
                    key={m.url}
                    type="button"
                    onClick={() => {
                      setWorkshopLibraryKey(m.url);
                      setCharmMessage(`Linked: ${m.label}`);
                    }}
                    className={`rounded-lg border px-2 py-1 text-left text-[11px] font-semibold ${
                      workshopLibraryKey === m.url
                        ? "border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]"
                        : "border-[#1E2B3E] bg-[#151E2E] text-[#94A3B8]"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            )}
            {workshopKeys.length > 0 ? (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {workshopKeys.map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setWorkshopLibraryKey(k)}
                    className={`rounded-lg border px-2 py-1 text-[11px] font-semibold ${
                      workshopLibraryKey === k
                        ? "border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]"
                        : "border-[#1E2B3E] bg-[#151E2E] text-[#94A3B8]"
                    }`}
                  >
                    {formatWorkshopLabel(k)}
                  </button>
                ))}
              </div>
            ) : (
              <p className="mt-1 text-[11px] text-[#64748B]">
                {workshopConfigured
                  ? "Paste any charm.li vehicle URL or click Find CHARM Manual."
                  : "Paste any charm.li URL (1982–2013) or click Find CHARM Manual."}
              </p>
            )}
          </div>

          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Vehicle history, recent repairs, or mods (optional)"
            className="w-full rounded-xl border border-[#1E2B3E] bg-[#151E2E]/75 px-3 py-2 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#00E5FF] focus:outline-none"
          />

          {(make.toLowerCase().includes("mercedes") ||
            model.toLowerCase().includes("cl") ||
            notes.toLowerCase().includes("abc") ||
            notes.toLowerCase().includes("strutmasters")) && (() => {
            const converted = hasAbcCoilConversion({
              ...EMPTY_VEHICLE,
              make,
              model,
              trim,
              notes,
            });
            return (
              <button
                type="button"
                onClick={() => {
                  if (converted) {
                    const cleaned = notes
                      .replace(STRUTMASTERS_NOTE_SNIPPET, "")
                      .replace(/\s*·\s*$/, "")
                      .replace(/^\s*·\s*/, "")
                      .trim();
                    setNotes(cleaned);
                  } else {
                    setNotes(
                      notes.trim()
                        ? `${notes.trim()} · ${STRUTMASTERS_NOTE_SNIPPET}`
                        : STRUTMASTERS_NOTE_SNIPPET
                    );
                  }
                }}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                  converted
                    ? "border-[#10B981]/60 bg-[#10B981]/18 text-[#10B981]"
                    : "border-[#1E2B3E] bg-[#151E2E] text-[#94A3B8] hover:border-[#00E5FF]/45 hover:text-[#F8FAFC]"
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Strutmasters / Coil-Spring Conversion (ABC Deleted)
              </button>
            );
          })()}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-4 py-2 text-sm text-[#94A3B8] hover:text-white"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="cyan-gradient-btn rounded-xl px-5 py-2 text-sm font-bold"
          >
            Save Vehicle
          </button>
        </div>
      </div>
    </div>
  );
}
