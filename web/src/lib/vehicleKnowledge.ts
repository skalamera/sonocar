import type { VehicleProfile } from "@/lib/models";

export interface KnownAcousticSignature {
  symptom: string;
  frequencyOrCadence: string;
  likelyComponent: string;
  distinguishingCheck: string;
}

export interface VehicleDossier {
  id: string;
  displayName: string;
  chassisCode: string;
  engineCode: string;
  transmissionCode: string;
  suspensionSystem: string;
  diagnosticGuidance: string[];
  knownAcousticSignatures: KnownAcousticSignature[];
}

export const CL600_2003_CHARM_URL =
  "https://charm.li/Mercedes%20Benz/2003/CL%20600%20%28215.376%29%20V12-5.5L%20Turbo%20%28275.950%29/";

export const STRUTMASTERS_NOTE_SNIPPET =
  "Converted ABC hydraulic suspension to Strutmasters coil springs & shocks (ABC deleted)";

export const CL600_2003_PRESET: VehicleProfile = {
  id: "preset-2003-cl600-c215",
  year: "2003",
  make: "Mercedes-Benz",
  model: "CL 600",
  trim: "C215 V12 Biturbo",
  engine: "5.5L Biturbo V12 (M275)",
  mileage: "",
  vin: "",
  workshopLibraryKey: CL600_2003_CHARM_URL,
  notes:
    "C215 chassis · M275 V12 Biturbo · 722.6 5-speed auto · ABC Active Body Control hydraulic suspension",
};

export function isCharmManualUrl(raw?: string | null): boolean {
  const val = (raw ?? "").trim().toLowerCase();
  return val.startsWith("https://charm.li/");
}

export function formatWorkshopLabel(key?: string | null): string {
  const trimmed = (key ?? "").trim();
  if (!trimmed) return "";
  if (isCharmManualUrl(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const parts = parsed.pathname
        .split("/")
        .filter(Boolean)
        .map((p) => decodeURIComponent(p));
      if (parts.length >= 3) {
        return `CHARM: ${parts[1]} ${parts[2]}`;
      }
      if (parts.length >= 1) {
        return `CHARM: ${parts[parts.length - 1]}`;
      }
    } catch {
      // Fallback below
    }
    return "Operation CHARM Manual";
  }
  return trimmed;
}

export function resolveDefaultWorkshopKey(vehicle: VehicleProfile): string {
  const explicit = (vehicle.workshopLibraryKey ?? "").trim();
  if (explicit) return explicit;
  const dossier = matchVehicleDossier(vehicle);
  if (dossier?.id === "mercedes-c215-cl600-m275") {
    return CL600_2003_CHARM_URL;
  }
  return "";
}

const CL600_C215_M275_DOSSIER: VehicleDossier = {
  id: "mercedes-c215-cl600-m275",
  displayName: "Mercedes-Benz CL 600 (C215 · M275 Biturbo V12)",
  chassisCode: "C215 (MY2003–2006)",
  engineCode: "M275.950 5.5L SOHC 36V Twin-Turbo V12",
  transmissionCode: "722.649 5G-Tronic 5-Speed Automatic",
  suspensionSystem:
    "ABC (Active Body Control — ~2,900 PSI / ~200 bar hydraulic tandem pump + struts + nitrogen accumulators)",
  diagnosticGuidance: [
    "ABC vs. Engine Accessories: Always check if a cabin/firewall whine (300–1,200 Hz, peaking 1,800–2,500 RPM) tracks ABC line pressure — a failed ABC pulsation damper (A2203270215) resonates through the bulkhead and mimics a supercharger or alternator whine.",
    "Uphill / Load Faults on M275: High-load uphill hesitation, metallic ping, or low-frequency shudder often points to M275 ignition coil pack rails (left/right bank), ignition voltage transformer (~180V), Bosch 010 charge-air intercooler pump heat-soak, or collapsed hydraulic motor mounts.",
    "Water-Cooled Alternator & Serpentine Drive: M275 uses a liquid-cooled alternator and plastic idler/deflection pulleys on a single serpentine belt; bearing chirp/squeal can be isolated by briefly removing the belt.",
    "Safety Warning (ABC): Active Body Control operates near 2,900 PSI (~200 bar); NEVER loosen hydraulic banjo bolts or accumulator fittings without depressurizing the system and supporting the vehicle on jack stands.",
  ],
  knownAcousticSignatures: [
    {
      symptom: "High-pitched whir, drone, or electric whine peaking at 1,800–2,500 RPM",
      frequencyOrCadence: "300–1,200 Hz harmonic hum/whir varying with engine RPM",
      likelyComponent:
        "ABC Pulsation Damper (A2203270215) or ABC Tandem Hydraulic Pump",
      distinguishingCheck:
        "Have an assistant press the ABC Sport/Raise button at ~2,000 RPM or feel the ABC damper pressure hose pulse carefully — pitch/volume change confirms pulsation damper failure.",
    },
    {
      symptom: "Sharp clunk, thump, or bottoming knock over sharp bumps",
      frequencyOrCadence: "Low-frequency single/double impulse over road joints",
      likelyComponent:
        "Ruptured ABC Nitrogen Accumulators (front/rear spheres) or ABC Strut Lower Ball Joints",
      distinguishingCheck:
        "Check for white ABC warning on cluster over dips and inspect Pentosin CHF 11S fluid level/frothing in the ABC reservoir.",
    },
    {
      symptom: "Metallic rattle or flutter on throttle tip-in, uphill load, or decel",
      frequencyOrCadence: "1.5–4.0 kHz metallic rattle / buzz",
      likelyComponent:
        "M275 Turbocharger Wastegate Linkage, Heat Shields, or Secondary Air Injection Check Valves",
      distinguishingCheck:
        "Note if rattle happens right on off-throttle decel at 1,500–2,200 RPM (classic wastegate flapper/linkage play) vs constant uphill RPM band (exhaust heat shield).",
    },
    {
      symptom: "Deep body/cabin tremor, thud, or drivetrain drone climbing hills at 1,500–2,200 RPM",
      frequencyOrCadence: "20–120 Hz vibration / shudder under load",
      likelyComponent:
        "Collapsed Hydraulic Motor/Transmission Mounts, Worn 722.6 Driveshaft Giubo Flex Discs / Center Bearing, or Torque Converter Clutch (TCC) Shudder",
      distinguishingCheck:
        "Inspect front engine mounts for leaking hydraulic fluid and check engine rock when power-braking briefly; check if manually downshifting 4->3 changes pitch.",
    },
    {
      symptom: "Rhythmic cold-start screech, squeal, or dry bearing chirp at front of engine",
      frequencyOrCadence: "1.8–4.5 kHz tonal chirp/squeal scaling linearly with RPM",
      likelyComponent:
        "Serpentine Idler Pulley, Belt Tensioner, or Delphi Water-Cooled Alternator Bearing",
      distinguishingCheck:
        "Look visually for belt glaze/wobble at the grooved idler or tensioner pulley; use a mechanic's stethoscope on stationary bracket bolts away from moving belt.",
    },
    {
      symptom: "Jet-turbine high-pitched air whine for 45–90s on cold start only",
      frequencyOrCadence: "800–2,500 Hz continuous blower whine fading out once warm",
      likelyComponent: "Secondary Air Injection (SAI) Blower Motor / Pump Bearings",
      distinguishingCheck:
        "Confirm whether it cuts off completely once idle drops below 800 RPM after ~60 seconds.",
    },
  ],
};

const ABC_CONVERSION_PATTERN =
  /\b(strutmasters|coilover|coil[- ]?over|coil[- ]?spring|coil conversion|abc[- ]?delete|abc[- ]?bypass|abc[- ]?conversion|abc removed|converted[^.\n]{0,30}abc|regular shocks|passive shocks|non-?abc|no abc)\b/i;

export function hasAbcCoilConversion(vehicle: VehicleProfile): boolean {
  const text = `${vehicle.notes ?? ""} ${vehicle.trim ?? ""} ${vehicle.model ?? ""}`.toLowerCase();
  return ABC_CONVERSION_PATTERN.test(text);
}

const CL600_C215_M137_DOSSIER: VehicleDossier = {
  ...CL600_C215_M275_DOSSIER,
  id: "mercedes-c215-cl600-m137",
  displayName: "Mercedes-Benz CL 600 (C215 · M137 Naturally Aspirated V12)",
  chassisCode: "C215 (MY2001–2002)",
  engineCode: "M137.970 5.8L SOHC 36V V12 (Naturally Aspirated)",
  diagnosticGuidance: CL600_C215_M275_DOSSIER.diagnosticGuidance.map((line) =>
    line.replaceAll("M275", "M137")
  ),
};

function toCoilConvertedDossier(base: VehicleDossier): VehicleDossier {
  const retainedEngineSignatures = base.knownAcousticSignatures.slice(2);
  const coilSignatures: KnownAcousticSignature[] = [
    {
      symptom: "Clunk, knock, or rattle over bumps, potholes, or driveway dips",
      frequencyOrCadence: "Low-to-mid impulse over road joints or body roll",
      likelyComponent:
        "Strutmasters / Coilover Top Strut Mounts & Bushings, Lower Strut Fork Bolt, C215 Front Control/Thrust Arm Ball Joints & Hydro-Bushings, or Sway Bar End Links",
      distinguishingCheck:
        "Check upper strut mount center nut & perch isolator under the hood for play/creaking, pry-test lower ball joints and front thrust arm bushings, and verify lower shock clevis bolts are tight.",
    },
    {
      symptom: "RPM- or steering-dependent whir or whine from front of engine",
      frequencyOrCadence: "300–1,500 Hz harmonic hum/whir varying with engine RPM or steering load",
      likelyComponent:
        "Power Steering Pump (single-stage PS conversion or looped ABC tandem pump half), Serpentine Idler/Tensioner Pulley, or Water-Cooled Alternator",
      distinguishingCheck:
        "Turn steering wheel lock-to-lock at idle — pitch/volume change or foaming reservoir confirms PS pump / low fluid / aeration vs. steady belt idler/alternator bearing noise.",
    },
  ];

  const isM137 = base.id.includes("m137");
  const engineLabel = isM137 ? "M137" : "M275";

  return {
    ...base,
    id: `${base.id}-coil`,
    displayName: `${base.displayName.replace(/\)$/, "")} · Coil-Spring / ABC Delete)`,
    suspensionSystem:
      "Converted from ABC to aftermarket passive coil springs & shocks (e.g., Strutmasters conversion kit) — factory ABC hydraulic struts, nitrogen accumulators, and valve blocks are REMOVED",
    diagnosticGuidance: [
      "ABC REMOVED (Coil-Spring Conversion): Do NOT diagnose factory ABC hydraulic struts, ABC nitrogen accumulators, ABC valve blocks, or ABC pulsation damper unless the owner states the original tandem pump's ABC side is still looped on the belt.",
      "Tandem Pump vs. Single Power Steering Pump Check: Many Strutmasters conversions either swap to an S500/CL500 single-stage power steering pump or loop the ABC half of the tandem pump; an engine-bay whine tracking RPM/steering should be checked at the power steering pump, serpentine idler/tensioner pulleys, and water-cooled alternator.",
      "C215 Mechanical Suspension & Strut Conversion Checks: With passive coil/shock assemblies (Strutmasters), clunks, rattles, or creaks over bumps typically come from upper strut top mounts/bushings, coil spring seat isolators, lower strut fork bolts, C215 front lower control arm / thrust arm ball joints & hydro-bushings, tie rod ends, or aftermarket sway bar end links (if installed).",
      `Uphill / Load Faults on ${engineLabel}: High-load uphill hesitation, metallic ping, or low-frequency shudder often points to ${engineLabel} ignition coil pack rails (left/right bank), ignition voltage transformer (~180V), Bosch 010 charge-air intercooler pump heat-soak, or collapsed hydraulic motor mounts.`,
      `Water-Cooled Alternator & Serpentine Drive: ${engineLabel} uses a liquid-cooled alternator and plastic idler/deflection pulleys on a single serpentine belt; bearing chirp/squeal can be isolated by briefly removing the belt.`,
    ],
    knownAcousticSignatures: [...coilSignatures, ...retainedEngineSignatures],
  };
}

export function matchVehicleDossier(
  vehicle: VehicleProfile
): VehicleDossier | null {
  const makeNorm = (vehicle.make ?? "").trim().toLowerCase();
  const modelNorm = (vehicle.model ?? "").trim().toLowerCase();
  const trimNorm = (vehicle.trim ?? "").trim().toLowerCase();
  const engineNorm = (vehicle.engine ?? "").trim().toLowerCase();
  const combined = `${makeNorm} ${modelNorm} ${trimNorm} ${engineNorm}`;

  const looksMercedes =
    !makeNorm ||
    makeNorm.includes("mercedes") ||
    makeNorm === "mb" ||
    makeNorm === "benz";
  const looksCl600 =
    /\bcl\s*600\b/.test(combined) ||
    combined.includes("c215") ||
    combined.includes("m275");

  if (!looksMercedes || !looksCl600) return null;

  const yearInt = Number.parseInt((vehicle.year ?? "").trim(), 10);
  const base =
    Number.isFinite(yearInt) &&
    yearInt >= 2000 &&
    yearInt <= 2002 &&
    !engineNorm.includes("275") &&
    !engineNorm.includes("biturbo")
      ? CL600_C215_M137_DOSSIER
      : CL600_C215_M275_DOSSIER;

  return hasAbcCoilConversion(vehicle) ? toCoilConvertedDossier(base) : base;
}

export function formatDossierForPrompt(dossier: VehicleDossier): string {
  const sigLines = dossier.knownAcousticSignatures
    .map(
      (s) =>
        `  - Symptom: ${s.symptom} [${s.frequencyOrCadence}] -> Likely: ${s.likelyComponent}. Check: ${s.distinguishingCheck}`
    )
    .join("\n");
  const guideLines = dossier.diagnosticGuidance.map((g) => `  - ${g}`).join("\n");

  return [
    `MODEL-SPECIFIC TECHNICAL REFERENCE (${dossier.displayName}):`,
    `- Chassis: ${dossier.chassisCode} | Engine: ${dossier.engineCode} | Transmission: ${dossier.transmissionCode}`,
    `- Suspension / Hydraulics: ${dossier.suspensionSystem}`,
    `- Platform Diagnostic Guidance:`,
    guideLines,
    `- Known Model-Specific Acoustic Signatures (evaluate against what you actually hear & see):`,
    sigLines,
  ].join("\n");
}
