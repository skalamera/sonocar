export interface VehicleProfile {
  id?: string;
  year: string;
  make: string;
  model: string;
  trim?: string;
  engine: string;
  mileage: string;
  vin?: string;
  workshopLibraryKey?: string;
  notes?: string;
}

export const EMPTY_VEHICLE: VehicleProfile = {
  id: "",
  year: "",
  make: "",
  model: "",
  trim: "",
  engine: "",
  mileage: "",
  vin: "",
  workshopLibraryKey: "",
  notes: "",
};

export function formatVehicleDisplayName(v: VehicleProfile): string {
  const parts = [v.year, v.make, v.model].map((s) => (s ?? "").trim()).filter(Boolean);
  const trimClean = (v.trim ?? "").trim();
  if (trimClean && !v.model.toLowerCase().includes(trimClean.toLowerCase())) {
    parts.push(trimClean);
  }
  return parts.length > 0 ? parts.join(" ") : "Unspecified Vehicle";
}

export function formatVehicleSummaryLine(v: VehicleProfile): string {
  const base = formatVehicleDisplayName(v);
  const extras = [
    v.engine.trim() || null,
    v.mileage.trim() ? `${v.mileage.trim()} mi` : null,
  ].filter(Boolean) as string[];
  return extras.length > 0 ? `${base} • ${extras.join(" • ")}` : base;
}

export type RecordingZone =
  | "ENGINE_BAY"
  | "WHEEL_BRAKES"
  | "UNDERBODY_EXHAUST"
  | "CABIN_DASH"
  | "STARTUP_IDLE"
  | "DRIVING";

export const RECORDING_ZONES: {
  id: RecordingZone;
  label: string;
  shortLabel: string;
  filmingTip: string;
}[] = [
  {
    id: "ENGINE_BAY",
    label: "Engine Bay",
    shortLabel: "Engine",
    filmingTip:
      "Hold phone 1–2 ft above belts, pulleys, and valve cover. Sweep slowly across left, center, and right.",
  },
  {
    id: "WHEEL_BRAKES",
    label: "Wheel / Brakes",
    shortLabel: "Wheel",
    filmingTip:
      "Aim at the suspect wheel well, brake caliper, and CV boot. Turn wheel or roll slowly if safe.",
  },
  {
    id: "UNDERBODY_EXHAUST",
    label: "Underbody / Exhaust",
    shortLabel: "Exhaust",
    filmingTip:
      "Film along the exhaust pipe, heat shields, and catalytic converter from a safe clearance.",
  },
  {
    id: "CABIN_DASH",
    label: "Cabin / Dashboard",
    shortLabel: "Cabin",
    filmingTip:
      "Capture the instrument cluster warning lights, steering column, HVAC vents, or footwell.",
  },
  {
    id: "STARTUP_IDLE",
    label: "Startup / Idle",
    shortLabel: "Startup",
    filmingTip:
      "Start filming 2 seconds before turning the key or pressing Start, then hold steady for 10 seconds.",
  },
  {
    id: "DRIVING",
    label: "Driving / Road",
    shortLabel: "Driving",
    filmingTip:
      "Have a passenger film safely, or mount the phone securely while capturing speed/RPM context.",
  },
];

export type DrivingCondition =
  | "COLD_START"
  | "WARM_IDLE"
  | "ACCELERATING"
  | "DECELERATING"
  | "BRAKING"
  | "TURNING"
  | "OVER_BUMPS"
  | "AC_ON"
  | "UPHILL_LOAD"
  | "CONSTANT";

export const DRIVING_CONDITIONS: { id: DrivingCondition; label: string }[] = [
  { id: "COLD_START", label: "Cold Start" },
  { id: "WARM_IDLE", label: "Warm Idle" },
  { id: "ACCELERATING", label: "Accelerating" },
  { id: "DECELERATING", label: "Decelerating" },
  { id: "BRAKING", label: "Braking" },
  { id: "TURNING", label: "Turning" },
  { id: "OVER_BUMPS", label: "Over Bumps" },
  { id: "AC_ON", label: "A/C On" },
  { id: "UPHILL_LOAD", label: "Going Uphill / Load" },
  { id: "CONSTANT", label: "Constant" },
];

export interface CaptureContext {
  zone: RecordingZone;
  conditions: DrivingCondition[];
  notes: string;
  windFilterEnabled?: boolean;
}

export interface PeakAcousticEvent {
  timestamp_sec: number;
  peak_freq_hz: number;
  relative_intensity: number;
}

export interface AcousticTelemetry {
  durationMs: number;
  sampleRateHz: number;
  peakDbFs: number;
  rmsDbFs: number;
  dominantFrequencyHz: number;
  secondaryPeakHz: number | null;
  spectralCentroidHz: number;
  lowBandRatio: number;
  midBandRatio: number;
  highBandRatio: number;
  estimatedPulseHz: number | null;
  estimatedBpm: number | null;
  isRhythmic: boolean;
  acousticCharacter: string;
  waveformEnvelope: number[];
  spectrumBands: number[];
  peakEvents: PeakAcousticEvent[];
  localAcousticHints: string[];
  windFilterApplied?: boolean;
  windClippingDetected?: boolean;
}

export type UrgencyLevel =
  | "SAFE_TO_DRIVE"
  | "SERVICE_SOON"
  | "DRIVE_WITH_CAUTION"
  | "DO_NOT_DRIVE";

export const URGENCY_LABELS: Record<UrgencyLevel, string> = {
  SAFE_TO_DRIVE: "Safe to Drive",
  SERVICE_SOON: "Service Soon",
  DRIVE_WITH_CAUTION: "Drive With Caution",
  DO_NOT_DRIVE: "Do Not Drive",
};

export interface TimelineMoment {
  timestamp_sec: number;
  clip_index?: number;
  label: string;
  modality: "audio" | "video" | "audio_and_video";
  detail: string;
}

export interface ProbableCause {
  name: string;
  system: string;
  likelihood_percent: number;
  explanation: string;
  audio_evidence: string;
  visual_evidence: string;
  diy_cost_range: string;
  shop_cost_range: string;
  difficulty: string;
}

export interface TroubleshootingStep {
  step_number: number;
  title: string;
  instructions: string;
  if_confirmed: string;
  if_ruled_out: string;
  safety_note: string;
}

export interface DiagnosticReport {
  headline: string;
  urgency_level: UrgencyLevel;
  driveability_verdict: string;
  pinpointed_source_area: string;
  audio_summary: string;
  audio_characteristics: string[];
  visual_summary: string;
  visual_observations: string[];
  timeline_moments: TimelineMoment[];
  probable_causes: ProbableCause[];
  troubleshooting_steps: TroubleshootingStep[];
  follow_up_recording_tips: string[];
}

export interface MediaAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  addedAtMs: number;
  acousticSummary?: string;
  telemetry?: AcousticTelemetry;
}

export interface ChatMessage {
  id: string;
  role: "user" | "model";
  text: string;
  timestampMs: number;
  attachments?: MediaAttachment[];
}

export type GeminiModelId = "gemini-4-hydrogen" | "gemini-4-neon";

export interface DiagnosticSession {
  id: string;
  createdAtMs: number;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  thumbnailDataUrl: string | null;
  vehicle: VehicleProfile;
  context: CaptureContext;
  telemetry: AcousticTelemetry | null;
  report: DiagnosticReport | null;
  interactionId: string | null;
  modelUsed: string | null;
  checkedSteps: number[];
  chatMessages: ChatMessage[];
  extraAttachments?: MediaAttachment[];
  additionalNotes?: string[];
  needsReanalyze?: boolean;
}

const AUDIO_EXT_TO_MIME: Record<string, string> = {
  m4a: "audio/mp4",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  wave: "audio/wav",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  flac: "audio/flac",
  aac: "audio/aac",
  weba: "audio/webm",
};

const VIDEO_EXT_TO_MIME: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  mkv: "video/x-matroska",
  "3gp": "video/3gpp",
  webm: "video/webm",
};

const MIME_ALIASES: Record<string, string> = {
  "audio/x-m4a": "audio/mp4",
  "audio/m4a": "audio/mp4",
  "audio/x-wav": "audio/wav",
  "audio/wave": "audio/wav",
  "audio/vnd.wave": "audio/wav",
  "audio/mp3": "audio/mpeg",
  "audio/x-mpeg": "audio/mpeg",
  "audio/x-aac": "audio/aac",
  "audio/x-flac": "audio/flac",
};

export function inferMediaMimeType(
  fileName: string,
  rawMime?: string | null
): string {
  const baseMime = (rawMime ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  const normalizedMime = MIME_ALIASES[baseMime] ?? baseMime;
  const ext = fileName.trim().toLowerCase().split(".").pop() ?? "";

  if (normalizedMime === "audio/webm" || normalizedMime === "video/webm") {
    if (ext in AUDIO_EXT_TO_MIME) return AUDIO_EXT_TO_MIME[ext];
    return normalizedMime;
  }
  if (
    normalizedMime.startsWith("audio/") ||
    normalizedMime.startsWith("video/")
  ) {
    return normalizedMime;
  }

  if (ext in AUDIO_EXT_TO_MIME) return AUDIO_EXT_TO_MIME[ext];
  if (ext in VIDEO_EXT_TO_MIME) return VIDEO_EXT_TO_MIME[ext];
  return "video/mp4";
}

export function isAudioMimeType(
  mime?: string | null,
  fileName?: string | null
): boolean {
  return inferMediaMimeType(fileName ?? "", mime).startsWith("audio/");
}

export function formatSupplementalSummary(
  attachments?: MediaAttachment[],
  notes?: string[]
): string {
  const clips = attachments ?? [];
  const noteCount = notes?.filter((n) => n.trim().length > 0).length ?? 0;
  if (clips.length === 0 && noteCount === 0) return "";

  const parts: string[] = [];
  if (clips.length === 1) {
    const isAudio = isAudioMimeType(clips[0].mimeType, clips[0].fileName);
    parts.push(isAudio ? "1 audio clip" : "1 video");
  } else if (clips.length > 1) {
    const allAudio = clips.every((c) => isAudioMimeType(c.mimeType, c.fileName));
    const allVideo = clips.every((c) => !isAudioMimeType(c.mimeType, c.fileName));
    parts.push(
      allAudio
        ? `${clips.length} audio clips`
        : allVideo
          ? `${clips.length} videos`
          : `${clips.length} clips`
    );
  }
  if (noteCount > 0) {
    parts.push(noteCount === 1 ? "1 note" : `${noteCount} notes`);
  }
  return `${parts.join(" · ")} added`;
}

export function formatTelemetrySummaryLine(t: AcousticTelemetry): string {
  const cadence =
    t.isRhythmic && t.estimatedPulseHz !== null
      ? `Rhythmic ${t.estimatedPulseHz} Hz`
      : "Continuous";
  return [
    `Peak ${Math.round(t.dominantFrequencyHz)} Hz`,
    cadence,
    t.acousticCharacter,
    `Bands L:${Math.round(t.lowBandRatio * 100)}% M:${Math.round(t.midBandRatio * 100)}% H:${Math.round(t.highBandRatio * 100)}%`,
  ].join(" · ");
}

export function resolveMomentClipIndex(
  moment: Pick<TimelineMoment, "clip_index" | "modality">,
  clips: Array<{ isAudio: boolean }>
): number {
  if (clips.length <= 1) return 0;
  if (typeof moment.clip_index === "number" && Number.isFinite(moment.clip_index)) {
    return Math.max(0, Math.min(Math.round(moment.clip_index), clips.length - 1));
  }
  if (
    (moment.modality === "video" || moment.modality === "audio_and_video") &&
    clips[0]?.isAudio
  ) {
    const firstVideoIdx = clips.findIndex((c) => !c.isAudio);
    if (firstVideoIdx >= 0) return firstVideoIdx;
  }
  return 0;
}
