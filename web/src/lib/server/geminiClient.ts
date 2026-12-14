import {
  DRIVING_CONDITIONS,
  RECORDING_ZONES,
  formatTelemetrySummaryLine,
  formatVehicleSummaryLine,
  isAudioMimeType,
  type AcousticTelemetry,
  type CaptureContext,
  type DiagnosticReport,
  type GeminiModelId,
  type VehicleProfile,
} from "@/lib/models";
import {
  parseDiagnosticReport,
  parseInteractionResponse,
} from "@/lib/server/geminiParser";
import {
  formatDossierForPrompt,
  hasAbcCoilConversion,
  matchVehicleDossier,
  resolveDefaultWorkshopKey,
} from "@/lib/vehicleKnowledge";
import { fetchRecallsForVehicle } from "@/lib/server/nhtsa";
import { searchWorkshopLibraryChunks } from "@/lib/server/workshopLibrary";

const BASE_URL = "https://generativelanguage.googleapis.com";

const ALLOWED_MODELS = new Set<GeminiModelId>([
  "gemini-4-hydrogen",
  "gemini-4-neon",
]);

const SYSTEM_INSTRUCTION = `You are an ASE Master Automotive Technician and NVH (Noise, Vibration, Harshness) acoustic diagnostics specialist.
You diagnose car noises by jointly analyzing both the audio track (frequency, timbre, rhythm, harmonics, loudness changes)
and the video frames (visible engine/brake/suspension/exhaust components, belt wear, pulley wobble, fluid leaks, smoke, dash warning lights, camera distance/angle).
Cross-reference your audio/visual observations with the user's vehicle profile, capture zone, driving conditions, and the on-device FFT acoustic telemetry.
Be candid about uncertainty when visual coverage is partial, prioritize vehicle and personal safety, and recommend concrete, safe inspection steps.`;

const FOLLOW_UP_SYSTEM_INSTRUCTION = `You are an ASE Master Automotive Technician continuing a diagnostic session for a vehicle noise video.
Answer the owner's follow-up question concisely and practically based on the video, audio, and diagnostic findings from earlier in this interaction.
Always respect any aftermarket conversions, deletes, or modifications on the vehicle (for example, if factory ABC hydraulics were converted to Strutmasters coil springs/shocks, never revert to recommending deleted ABC struts or accumulators).
Include clear safety warnings whenever inspecting under the hood, near belts/fans, or under a raised vehicle.`;

function requireApiKey(): string {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) {
    throw new Error(
      "Hosted GEMINI_API_KEY is not configured on the server."
    );
  }
  return key;
}

export function sanitizeModel(model?: string | null): GeminiModelId {
  if (model && ALLOWED_MODELS.has(model as GeminiModelId)) {
    return model as GeminiModelId;
  }
  return "gemini-4-hydrogen";
}

function extractGoogleError(raw: string): string {
  if (!raw.trim()) return "Empty error response";
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string } };
    return parsed.error?.message || raw.slice(0, 240);
  } catch {
    return raw.slice(0, 240);
  }
}

export async function startResumableUpload(params: {
  displayName: string;
  mimeType: string;
  numBytes: number;
}): Promise<{ uploadUrl: string }> {
  const apiKey = requireApiKey();

  const res = await fetch(`${BASE_URL}/upload/v1beta/files`, {
    method: "POST",
    headers: {
      "x-goog-api-key": apiKey,
      "X-Goog-Upload-Protocol": "resumable",
      "X-Goog-Upload-Command": "start",
      "X-Goog-Upload-Header-Content-Length": String(params.numBytes),
      "X-Goog-Upload-Header-Content-Type": params.mimeType,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      file: { display_name: params.displayName },
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(
      `Failed to start Gemini upload (HTTP ${res.status}): ${extractGoogleError(text)}`
    );
  }

  const uploadUrl =
    res.headers.get("x-goog-upload-url") || res.headers.get("X-Goog-Upload-URL");
  if (!uploadUrl) {
    throw new Error("Missing x-goog-upload-url header from Gemini Files API.");
  }

  return { uploadUrl };
}

export function isAllowedGeminiUploadUrl(uploadUrl: string): boolean {
  try {
    const parsed = new URL(uploadUrl);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname === "generativelanguage.googleapis.com" &&
      parsed.pathname === "/upload/v1beta/files"
    );
  } catch {
    return false;
  }
}

export async function queryFinalizedUpload(uploadUrl: string): Promise<{
  name: string;
  uri: string;
  mimeType: string;
  state: string;
}> {
  if (!isAllowedGeminiUploadUrl(uploadUrl)) {
    throw new Error("Invalid Gemini upload URL.");
  }

  const res = await fetch(uploadUrl, {
    method: "POST",
    headers: {
      "X-Goog-Upload-Command": "query",
    },
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(
      `Failed querying Gemini upload status (HTTP ${res.status}): ${extractGoogleError(text)}`
    );
  }

  const status = res.headers.get("x-goog-upload-status");
  const received = res.headers.get("x-goog-upload-size-received");
  if (status !== "final") {
    throw new Error(
      `Upload did not complete (status: ${status ?? "unknown"}, received ${received ?? "0"} bytes). Please retry.`
    );
  }

  const parsed = JSON.parse(text) as {
    file?: {
      name?: string;
      uri?: string;
      mimeType?: string;
      state?: string;
    };
  };
  const file = parsed.file;
  if (!file?.name || !file?.uri) {
    throw new Error("Gemini finalize query response missing file metadata.");
  }

  return {
    name: file.name,
    uri: file.uri,
    mimeType: file.mimeType ?? "video/mp4",
    state: file.state ?? "PROCESSING",
  };
}

export async function getGeminiFileStatus(fileName: string): Promise<{
  name: string;
  uri: string;
  mimeType: string;
  state: string;
}> {
  const apiKey = requireApiKey();
  if (!/^files\/[a-zA-Z0-9_-]+$/.test(fileName)) {
    throw new Error("Invalid Gemini file name format.");
  }

  const res = await fetch(`${BASE_URL}/v1beta/${fileName}`, {
    method: "GET",
    headers: {
      "x-goog-api-key": apiKey,
    },
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(
      `Failed checking file status (HTTP ${res.status}): ${extractGoogleError(text)}`
    );
  }

  const data = JSON.parse(text) as {
    name?: string;
    uri?: string;
    mimeType?: string;
    state?: string;
  };
  return {
    name: data.name ?? fileName,
    uri: data.uri ?? "",
    mimeType: data.mimeType ?? "video/mp4",
    state: data.state ?? "PROCESSING",
  };
}

export async function diagnoseVideo(params: {
  fileUri: string;
  mimeType: string;
  filteredAudioUri?: string;
  filteredAudioMimeType?: string;
  vehicle: VehicleProfile;
  context: CaptureContext;
  telemetry: AcousticTelemetry;
  model?: string | null;
}): Promise<{
  interactionId: string;
  report: DiagnosticReport;
  modelUsed: GeminiModelId;
}> {
  const apiKey = requireApiKey();
  const model = sanitizeModel(params.model);

  const zoneLabel =
    RECORDING_ZONES.find((z) => z.id === params.context.zone)?.label ??
    params.context.zone;
  const conditionsText =
    params.context.conditions.length > 0
      ? params.context.conditions
          .map(
            (id) =>
              DRIVING_CONDITIONS.find((c) => c.id === id)?.label ?? id
          )
          .join(", ")
      : "Not specified";

  const peakEventsText =
    params.telemetry.peakEvents.length > 0
      ? params.telemetry.peakEvents
          .map(
            (e) =>
              `${e.timestamp_sec}s (~${Math.round(e.peak_freq_hz)} Hz, ${Math.round(e.relative_intensity * 100)}% rel)`
          )
          .join("; ")
      : "None isolated";

  const cadenceText =
    params.telemetry.isRhythmic && params.telemetry.estimatedPulseHz !== null
      ? `Rhythmic at ${params.telemetry.estimatedPulseHz} Hz (~${Math.round(params.telemetry.estimatedBpm ?? 0)} BPM)`
      : "Non-periodic / continuous";

  const isAudioOnly = params.mimeType.toLowerCase().startsWith("audio/");
  const hasFilteredAudio = Boolean(params.filteredAudioUri);
  const preProcessNote =
    params.telemetry.windFilterApplied || hasFilteredAudio
      ? isAudioOnly
        ? `\nAUDIO PRE-PROCESSING:\n- A 4th-order 160 Hz high-pass + spectral road-floor noise reduction filter was applied to isolate mechanical sounds from wind and tire roar.\n- Two audio inputs are provided: the raw audio recording first, followed by the isolated filtered \`audio/wav\` track. Prioritize the filtered track for mechanical rattles, squeals, whines, ticks, or knocks (use the raw track when checking for deep sub-160 Hz drone/thuds).`
        : `\nAUDIO PRE-PROCESSING:\n- A 4th-order 160 Hz high-pass + spectral road-floor noise reduction filter was applied to isolate mechanical sounds from wind and tire roar.\n- An isolated filtered \`audio/wav\` track is attached alongside the video: inspect the video visually and prioritize the attached filtered audio track when diagnosing mechanical rattles, squeals, whines, ticks, or knocks (only cross-check the raw video audio if checking for deep sub-160 Hz drone/thuds).`
      : "";
  const clippingNote = params.telemetry.windClippingDetected
    ? `\n- Microphone Warning: Heavy wind buffeting / clipping was detected in the raw recording; be candid about intervals where mechanical audio may be masked.`
    : "";

  const dossier = matchVehicleDossier(params.vehicle);
  const coilConverted = hasAbcCoilConversion(params.vehicle);
  const workshopKey = resolveDefaultWorkshopKey(params.vehicle);
  const suspensionHint =
    coilConverted &&
    (params.context.zone === "WHEEL_BRAKES" ||
      params.context.zone === "UNDERBODY_EXHAUST")
      ? "control arm ball joint steering pump shock"
      : "";
  const workshopQuery = [
    zoneLabel,
    conditionsText,
    params.telemetry.acousticCharacter,
    `${Math.round(params.telemetry.dominantFrequencyHz)} Hz`,
    params.context.notes.trim(),
    coilConverted ? "strutmasters abc delete" : "",
    suspensionHint,
  ]
    .filter(Boolean)
    .join(" ");

  const [recallsSettled, workshopSettled] = await Promise.allSettled([
    fetchRecallsForVehicle({
      vin: params.vehicle.vin,
      make: params.vehicle.make,
      model: params.vehicle.model,
      year: params.vehicle.year,
    }),
    workshopKey
      ? searchWorkshopLibraryChunks(workshopKey, workshopQuery, 6)
      : Promise.resolve({ configured: false, snippets: [] }),
  ]);

  const recalls =
    recallsSettled.status === "fulfilled" ? recallsSettled.value.slice(0, 6) : [];
  const workshopSnippets =
    workshopSettled.status === "fulfilled" ? workshopSettled.value.snippets : [];

  const modelKnowledgeBlock = dossier
    ? `\n\n${formatDossierForPrompt(dossier)}`
    : "";
  const recallsBlock =
    recalls.length > 0
      ? `\n\nOFFICIAL NHTSA RECALLS ON FILE FOR THIS VEHICLE:\n${recalls
          .map(
            (r) =>
              `- [${r.campaignNumber}] ${r.component}: ${r.summary.slice(0, 260)}`
          )
          .join("\n")}`
      : "";
  const workshopBlock =
    workshopSnippets.length > 0
      ? `\n\nFACTORY WORKSHOP MANUAL EXCERPTS ("${workshopKey}"):\n${workshopSnippets
          .map(
            (s) =>
              `- [Source: ${s.source_path}${s.url ? ` | ${s.url}` : ""}] ${s.content.slice(0, 700)}`
          )
          .join("\n")}`
      : "";
  const vehicleNotesLine = params.vehicle.notes?.trim()
    ? `\n- Vehicle History / Mod Notes: ${params.vehicle.notes.trim()}`
    : "";

  const introInstruction = isAudioOnly
    ? "Analyze the AUDIO TRACK of this audio-only automotive recording to pinpoint the car noise and its likely root cause (no video frames were provided)."
    : "Analyze BOTH the video frames AND the audio track of this automotive recording to pinpoint the car noise and its likely root cause.";

  const visualInstructionLine = isAudioOnly
    ? "2. Because this is an audio-only recording with no video frames, set `visual_summary` to 'Audio-only recording — no video frames were provided.', set `visual_observations` to ['Audio-only capture (no visual inspection available)'], set `visual_evidence` on probable causes to 'N/A (audio-only recording)', and set `timeline_moments[].modality` to 'audio'."
    : "2. Inspect the video frames carefully: identify what components are visible (serpentine belt, tensioner, pulleys, alternator, exhaust/heat shield, brake rotor/caliper, suspension/CV boot, dash warning lights, smoke/steam, fluid leaks, camera proximity changes).";

  const prompt = `${introInstruction}

VEHICLE CONTEXT:
- Vehicle: ${formatVehicleSummaryLine(params.vehicle)}${vehicleNotesLine}
- Camera / Mic Placement: ${zoneLabel}
- Driving Conditions: ${conditionsText}
- Owner Notes: ${params.context.notes.trim() || "None provided"}

ON-DEVICE MEASURED ACOUSTIC TELEMETRY (use as quantitative evidence alongside what you hear and see):
- Duration: ${(params.telemetry.durationMs / 1000).toFixed(1)}s @ ${params.telemetry.sampleRateHz} Hz
- RMS Level: ${Math.round(params.telemetry.rmsDbFs)} dBFS | Peak Level: ${Math.round(params.telemetry.peakDbFs)} dBFS
- Dominant Peak Frequency: ${params.telemetry.dominantFrequencyHz} Hz
- Secondary Peak Frequency: ${params.telemetry.secondaryPeakHz !== null ? `${params.telemetry.secondaryPeakHz} Hz` : "None"}
- Spectral Centroid: ${params.telemetry.spectralCentroidHz} Hz
- Energy Distribution: Low (20-250 Hz) ${Math.round(params.telemetry.lowBandRatio * 100)}%, Mid (250-2000 Hz) ${Math.round(params.telemetry.midBandRatio * 100)}%, High (2-10 kHz) ${Math.round(params.telemetry.highBandRatio * 100)}%
- Temporal Cadence: ${cadenceText}
- Acoustic Character: ${params.telemetry.acousticCharacter}
- Notable Peak Timestamps: ${peakEventsText}${preProcessNote}${clippingNote}${modelKnowledgeBlock}${recallsBlock}${workshopBlock}

INSTRUCTIONS:
1. Listen closely to the audio track: identify pitch, tonal vs broadband vs metallic impulse character, cadence, and whether the sound changes with RPM, camera movement, or steering/braking.
${visualInstructionLine}
3. Pinpoint the most likely physical source area and rank probable causes with honest likelihood percentages.
4. Reference specific timestamps in seconds (\`timestamp_sec\`) in \`timeline_moments\` where the noise spikes${isAudioOnly ? "" : " or where camera angle reveals the source"}.
5. Provide safe, practical step-by-step DIY verification checks (\`troubleshooting_steps\`) with explicit safety warnings (e.g., never touch moving belts/fans, use jack stands, let exhaust cool).
6. Set \`urgency_level\` conservatively if brake, steering, suspension, overheating, or severe internal engine knock (rod knock) symptoms are present.
7. When Factory Workshop Manual Excerpts or Model-Specific Reference notes are supplied, weave matching factory procedure codes/TSBs, fastener torque specs, or component checks directly into your \`explanation\` and \`troubleshooting_steps\`.
8. Strictly respect any aftermarket conversions, deletes, or modifications listed in Vehicle History / Mod Notes or the Model-Specific Reference (for example, if ABC hydraulic suspension was converted to coil springs/Strutmasters, NEVER suggest removed ABC hydraulic struts, accumulators, valve blocks, or pulsation dampers as causes).`;

  const res = await fetch(`${BASE_URL}/v1beta/interactions`, {
    method: "POST",
    headers: {
      "x-goog-api-key": apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      system_instruction: SYSTEM_INSTRUCTION,
      input: [
        {
          type: isAudioOnly ? "audio" : "video",
          uri: params.fileUri,
          mime_type: params.mimeType,
        },
        ...(params.filteredAudioUri
          ? [
              {
                type: "audio",
                uri: params.filteredAudioUri,
                mime_type: params.filteredAudioMimeType || "audio/wav",
              },
            ]
          : []),
        {
          type: "text",
          text: prompt,
        },
      ],
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: buildDiagnosticReportSchema(),
      },
    }),
  });

  const body = await res.text();
  if (!res.ok) {
    throw new Error(
      `Diagnosis failed (HTTP ${res.status}): ${extractGoogleError(body)}`
    );
  }

  const parsed = parseInteractionResponse(body);
  const report = parseDiagnosticReport(parsed.text);
  return {
    interactionId: parsed.interactionId,
    report,
    modelUsed: model,
  };
}

export interface UploadedMediaPart {
  uri: string;
  mimeType: string;
  fileName?: string;
  acousticSummary?: string;
}

export interface ReanalyzeExistingAttachmentSummary {
  fileName: string;
  mimeType: string;
  acousticSummary?: string;
}

export function buildReanalyzePrompt(params: {
  vehicle: VehicleProfile;
  context: CaptureContext;
  telemetry?: AcousticTelemetry | null;
  primaryFileName?: string;
  primaryIsAudio?: boolean;
  existingAttachments?: ReanalyzeExistingAttachmentSummary[];
  existingNotes?: string[];
  additionalMedia?: UploadedMediaPart[];
  additionalContext?: string;
  priorSummary?: string;
  includePriorSummary?: boolean;
  hasAnyVideo: boolean;
  dossierBlock?: string;
  recallsBlock?: string;
  workshopBlock?: string;
}): string {
  const zoneLabel =
    RECORDING_ZONES.find((z) => z.id === params.context.zone)?.label ??
    params.context.zone;
  const conditionsText =
    params.context.conditions.length > 0
      ? params.context.conditions
          .map(
            (id) =>
              DRIVING_CONDITIONS.find((c) => c.id === id)?.label ?? id
          )
          .join(", ")
      : "Not specified";

  const existingAttachments = params.existingAttachments ?? [];
  const additionalMedia = params.additionalMedia ?? [];
  const trimmedContext = (params.additionalContext ?? "").trim();
  const priorNotes = (params.existingNotes ?? [])
    .map((n) => n.trim())
    .filter(Boolean);

  const primaryTelemetrySuffix = params.telemetry
    ? ` | On-device FFT: ${formatTelemetrySummaryLine(params.telemetry)}`
    : "";
  const primaryKind = params.primaryIsAudio ? "Audio" : "Video";
  const inventoryLines: string[] = [
    `- Clip 0 (Original): ${params.primaryFileName?.trim() || "Original recording"} (${primaryKind})${primaryTelemetrySuffix}`,
  ];
  existingAttachments.forEach((att, idx) => {
    const kind = isAudioMimeType(att.mimeType, att.fileName) ? "Audio" : "Video";
    const ac = att.acousticSummary?.trim()
      ? ` | On-device FFT: ${att.acousticSummary.trim()}`
      : "";
    inventoryLines.push(
      `- Clip ${idx + 1} (Previously Added): ${att.fileName || `clip-${idx + 1}`} (${kind})${ac}`
    );
  });
  const newClipOffset = 1 + existingAttachments.length;
  additionalMedia.forEach((m, idx) => {
    const clipIdx = newClipOffset + idx;
    const kind = isAudioMimeType(m.mimeType, m.fileName) ? "Audio" : "Video";
    const ac = m.acousticSummary?.trim()
      ? ` | On-device FFT: ${m.acousticSummary.trim()}`
      : "";
    inventoryLines.push(
      `- Clip ${clipIdx} (NEWLY ATTACHED NOW): ${m.fileName || `clip-${clipIdx}`} (${kind}, ${m.mimeType})${ac}`
    );
  });

  const priorNotesBlock =
    priorNotes.length > 0
      ? `\n- Earlier Added Notes: ${priorNotes.join(" | ")}`
      : "";
  const priorSummaryBlock =
    params.includePriorSummary && params.priorSummary?.trim()
      ? `\n\nPRIOR DIAGNOSTIC SUMMARY (update/refine based on ALL evidence below):\n${params.priorSummary.trim()}`
      : "";

  const visualGuidanceBlock = params.hasAnyVideo
    ? `CRITICAL — VIDEO FRAMES ARE PRESENT IN THIS SESSION:
- One or more recordings in this session include VIDEO FRAMES. Completely override and discard any earlier "Audio-only recording" or "N/A" visual placeholders from prior turns.
- Inspect the video frames of every attached video carefully (visible belts, pulleys, tensioners, hoses, fluid leaks, vibration/wobble, suspension/brake/exhaust components, warning lights, camera angle and movement).
- Populate \`visual_summary\` with a thorough synthesis of what is visible in the video recording(s).
- Populate \`visual_observations\` with concrete bullet points observed in the video frames (never output "Audio-only capture" or "N/A").
- On EVERY item in \`probable_causes\`, populate \`visual_evidence\` with specific visual observations from the attached video supporting, narrowing, or noting what is/isn't visible for that cause (NEVER write "N/A (audio-only recording)").
- Set \`timeline_moments[].clip_index\` (0-based matching the Session Media Inventory above) and set \`timeline_moments[].modality\` accurately ("audio", "video", or "audio_and_video").`
    : `- Audio-only session (no video frames provided yet): keep audio-only placeholders in \`visual_summary\`, \`visual_observations\`, and \`probable_causes[].visual_evidence\`, and set \`timeline_moments[].clip_index\` (0-based matching the Session Media Inventory above).`;

  return `Re-evaluate and completely refresh the vehicle noise diagnosis by synthesizing EVERY recording and owner finding across the entire session.

VEHICLE CONTEXT:
- Vehicle: ${formatVehicleSummaryLine(params.vehicle)}${
    params.vehicle.notes?.trim()
      ? `\n- Vehicle History / Mod Notes: ${params.vehicle.notes.trim()}`
      : ""
  }
- Primary Placement: ${zoneLabel} | Conditions: ${conditionsText}
- Original Owner Notes: ${params.context.notes.trim() || "None provided"}${priorNotesBlock}${priorSummaryBlock}

SESSION MEDIA INVENTORY (0-indexed; set timeline_moments[].clip_index to match):
${inventoryLines.join("\n")}

NEW OWNER CONTEXT / TEST FINDINGS SUBMITTED NOW:
${trimmedContext || "None provided"}${params.dossierBlock || ""}${params.recallsBlock || ""}${params.workshopBlock || ""}

${visualGuidanceBlock}

INSTRUCTIONS:
1. Analyze EVERY newly attached audio/video recording above and correlate it with Clip 0 and earlier findings — synthesize all clips together rather than only repeating the initial clip.
2. Rewrite EVERY field of the diagnostic report (\`headline\`, \`urgency_level\`, \`driveability_verdict\`, \`pinpointed_source_area\`, \`audio_summary\`, \`audio_characteristics\`, \`visual_summary\`, \`visual_observations\`, \`timeline_moments\`, \`probable_causes\`, \`troubleshooting_steps\`, \`follow_up_recording_tips\`) so every tab reflects the complete updated evidence.
3. Re-rank \`probable_causes\` likelihood percentages honestly and cite multi-clip evidence in \`audio_evidence\` (referencing Clip numbers/names when comparing recordings) and \`visual_evidence\`.
4. Refresh \`troubleshooting_steps\` to reflect what new clips or owner test results already confirmed or ruled out, and refresh \`follow_up_recording_tips\` so you do not re-request angles already provided.
5. Strictly respect any aftermarket conversions, deletes, or modifications noted on the vehicle (e.g., if ABC hydraulics were converted to Strutmasters coil springs, NEVER suggest deleted ABC struts/accumulators/valve blocks), and cite matching factory workshop manual codes or TSBs.`;
}

export async function reanalyzeDiagnosis(params: {
  previousInteractionId?: string | null;
  primaryMedia?: UploadedMediaPart | null;
  primaryFileName?: string;
  primaryIsAudio?: boolean;
  existingAttachments?: ReanalyzeExistingAttachmentSummary[];
  existingNotes?: string[];
  additionalMedia?: UploadedMediaPart[];
  additionalContext?: string;
  priorSummary?: string;
  vehicle: VehicleProfile;
  context: CaptureContext;
  telemetry?: AcousticTelemetry | null;
  model?: string | null;
}): Promise<{
  interactionId: string;
  report: DiagnosticReport;
  modelUsed: GeminiModelId;
}> {
  const apiKey = requireApiKey();
  const model = sanitizeModel(params.model);
  const additionalMedia = params.additionalMedia ?? [];
  const trimmedContext = (params.additionalContext ?? "").trim();

  const zoneLabel =
    RECORDING_ZONES.find((z) => z.id === params.context.zone)?.label ??
    params.context.zone;
  const existingAttachments = params.existingAttachments ?? [];
  const existingNotes = params.existingNotes ?? [];

  const hasNewVideo = additionalMedia.some(
    (m) => !isAudioMimeType(m.mimeType, m.fileName)
  );
  const hasAnyVideo =
    hasNewVideo ||
    params.primaryIsAudio === false ||
    existingAttachments.some((a) => !isAudioMimeType(a.mimeType, a.fileName));

  const dossier = matchVehicleDossier(params.vehicle);
  const coilConverted = hasAbcCoilConversion(params.vehicle);
  const workshopKey = resolveDefaultWorkshopKey(params.vehicle);
  const workshopQuery = [
    zoneLabel,
    trimmedContext,
    existingNotes.join(" "),
    additionalMedia.map((m) => m.acousticSummary || "").join(" "),
    coilConverted ? "strutmasters abc delete control arm steering pump" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const [recallsSettled, workshopSettled] = await Promise.allSettled([
    !params.previousInteractionId
      ? fetchRecallsForVehicle({
          vin: params.vehicle.vin,
          make: params.vehicle.make,
          model: params.vehicle.model,
          year: params.vehicle.year,
        })
      : Promise.resolve([]),
    workshopKey
      ? searchWorkshopLibraryChunks(workshopKey, workshopQuery || zoneLabel, 6)
      : Promise.resolve({ configured: false, snippets: [] }),
  ]);

  const recalls =
    recallsSettled.status === "fulfilled" ? recallsSettled.value.slice(0, 5) : [];
  const workshopSnippets =
    workshopSettled.status === "fulfilled" ? workshopSettled.value.snippets : [];

  const modelKnowledgeBlock = dossier
    ? `\n\n${formatDossierForPrompt(dossier)}`
    : "";
  const recallsBlock =
    recalls.length > 0
      ? `\n\nOFFICIAL NHTSA RECALLS ON FILE:\n${recalls
          .map((r) => `- [${r.campaignNumber}] ${r.component}: ${r.summary.slice(0, 220)}`)
          .join("\n")}`
      : "";
  const workshopBlock =
    workshopSnippets.length > 0
      ? `\n\nFACTORY WORKSHOP MANUAL EXCERPTS ("${workshopKey}"):\n${workshopSnippets
          .map(
            (s) =>
              `- [Source: ${s.source_path}${s.url ? ` | ${s.url}` : ""}] ${s.content.slice(0, 680)}`
          )
          .join("\n")}`
      : "";

  const buildInputParts = (includePrimaryAndPrior: boolean) => {
    const parts: Array<Record<string, unknown>> = [];
    if (includePrimaryAndPrior && params.primaryMedia) {
      parts.push({
        type: params.primaryMedia.mimeType.toLowerCase().startsWith("audio/")
          ? "audio"
          : "video",
        uri: params.primaryMedia.uri,
        mime_type: params.primaryMedia.mimeType,
      });
    }
    for (const m of additionalMedia) {
      parts.push({
        type: m.mimeType.toLowerCase().startsWith("audio/") ? "audio" : "video",
        uri: m.uri,
        mime_type: m.mimeType,
      });
    }
    const prompt = buildReanalyzePrompt({
      vehicle: params.vehicle,
      context: params.context,
      telemetry: params.telemetry,
      primaryFileName: params.primaryFileName,
      primaryIsAudio: params.primaryIsAudio,
      existingAttachments,
      existingNotes,
      additionalMedia,
      additionalContext: trimmedContext,
      priorSummary: params.priorSummary,
      includePriorSummary: includePrimaryAndPrior,
      hasAnyVideo,
      dossierBlock: modelKnowledgeBlock,
      recallsBlock,
      workshopBlock,
    });

    parts.push({ type: "text", text: prompt });
    return parts;
  };

  const callInteractions = async (useChain: boolean) => {
    const payload: Record<string, unknown> = {
      model,
      system_instruction: SYSTEM_INSTRUCTION,
      input: buildInputParts(!useChain),
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: buildDiagnosticReportSchema(),
      },
    };
    if (useChain && params.previousInteractionId) {
      payload.previous_interaction_id = params.previousInteractionId;
    }
    const res = await fetch(`${BASE_URL}/v1beta/interactions`, {
      method: "POST",
      headers: {
        "x-goog-api-key": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    const text = await res.text();
    return { ok: res.ok, status: res.status, text };
  };

  let response = await callInteractions(Boolean(params.previousInteractionId));
  if (
    !response.ok &&
    params.previousInteractionId &&
    (params.primaryMedia || params.priorSummary)
  ) {
    // Fallback if previous interaction expired or cannot chain with schema
    response = await callInteractions(false);
  }

  if (!response.ok) {
    throw new Error(
      `Re-analysis failed (HTTP ${response.status}): ${extractGoogleError(response.text)}`
    );
  }

  const parsed = parseInteractionResponse(response.text);
  const report = parseDiagnosticReport(parsed.text);
  return {
    interactionId: parsed.interactionId || params.previousInteractionId || "",
    report,
    modelUsed: model,
  };
}

export async function askFollowUp(params: {
  previousInteractionId: string;
  question: string;
  media?: UploadedMediaPart[];
  workshopLibraryKey?: string | null;
  coilConverted?: boolean;
  model?: string | null;
}): Promise<{ interactionId: string; replyText: string }> {
  const apiKey = requireApiKey();
  const model = sanitizeModel(params.model);
  const media = params.media ?? [];

  const baseQuestion =
    params.question.trim() ||
    "Please analyze the attached recording(s) in the context of our diagnosis.";
  const attachmentNotes =
    media.length > 0
      ? `\n\nATTACHED FOLLOW-UP RECORDINGS:\n${media
          .map((m, idx) => {
            const kind = m.mimeType.toLowerCase().startsWith("audio/")
              ? "Audio"
              : "Video";
            const ac = m.acousticSummary
              ? ` | On-device FFT: ${m.acousticSummary}`
              : "";
            return `- Attachment ${idx + 1}: ${m.fileName || `clip-${idx + 1}`} (${kind}, ${m.mimeType})${ac}`;
          })
          .join("\n")}`
      : "";

  const key = params.workshopLibraryKey?.trim() || "";
  let enrichedQuestion = `${baseQuestion}${attachmentNotes}`;
  if (key) {
    const ragQuery = params.coilConverted
      ? `${baseQuestion} strutmasters abc delete`
      : baseQuestion;
    const rag = await searchWorkshopLibraryChunks(key, ragQuery, 5);
    if (rag.snippets.length > 0) {
      const ctxLines = rag.snippets
        .map(
          (s) =>
            `- [${s.source_path}${s.url ? ` | ${s.url}` : ""}] ${s.content.slice(0, 650)}`
        )
        .join("\n");
      enrichedQuestion = `RELEVANT FACTORY WORKSHOP MANUAL EXCERPTS ("${key}"):\n${ctxLines}\n\nOWNER FOLLOW-UP QUESTION:\n${enrichedQuestion}`;
    }
  }

  const inputPayload: unknown =
    media.length > 0
      ? [
          ...media.map((m) => ({
            type: m.mimeType.toLowerCase().startsWith("audio/")
              ? "audio"
              : "video",
            uri: m.uri,
            mime_type: m.mimeType,
          })),
          {
            type: "text",
            text: enrichedQuestion,
          },
        ]
      : enrichedQuestion;

  const res = await fetch(`${BASE_URL}/v1beta/interactions`, {
    method: "POST",
    headers: {
      "x-goog-api-key": apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      previous_interaction_id: params.previousInteractionId,
      system_instruction: FOLLOW_UP_SYSTEM_INSTRUCTION,
      input: inputPayload,
    }),
  });

  const body = await res.text();
  if (!res.ok) {
    throw new Error(
      `Follow-up failed (HTTP ${res.status}): ${extractGoogleError(body)}`
    );
  }

  const parsed = parseInteractionResponse(body);
  return {
    interactionId: parsed.interactionId || params.previousInteractionId,
    replyText: parsed.text,
  };
}

function buildDiagnosticReportSchema() {
  return {
    type: "object",
    properties: {
      headline: {
        type: "string",
        description: "Short 5-10 word diagnostic summary headline",
      },
      urgency_level: {
        type: "string",
        enum: [
          "SAFE_TO_DRIVE",
          "SERVICE_SOON",
          "DRIVE_WITH_CAUTION",
          "DO_NOT_DRIVE",
        ],
      },
      driveability_verdict: {
        type: "string",
        description: "Clear 1-2 sentence safety & driveability recommendation",
      },
      pinpointed_source_area: {
        type: "string",
        description:
          "Specific physical component/area pinpointed from audio + video cues",
      },
      audio_summary: {
        type: "string",
        description:
          "Detailed analysis of the audio track (pitch, cadence, harmonics, changes over time)",
      },
      audio_characteristics: {
        type: "array",
        items: { type: "string" },
      },
      visual_summary: {
        type: "string",
        description:
          "Detailed observations from the video frames (components visible, wear, vibration, leaks, lighting)",
      },
      visual_observations: {
        type: "array",
        items: { type: "string" },
      },
      timeline_moments: {
        type: "array",
        items: {
          type: "object",
          properties: {
            timestamp_sec: { type: "number" },
            clip_index: {
              type: "integer",
              description: "0-based clip index (0 = original recording, 1 = first added clip, etc.)",
            },
            label: { type: "string" },
            modality: {
              type: "string",
              enum: ["audio", "video", "audio_and_video"],
            },
            detail: { type: "string" },
          },
          required: ["timestamp_sec", "label", "modality", "detail"],
        },
      },
      probable_causes: {
        type: "array",
        items: {
          type: "object",
          properties: {
            name: { type: "string" },
            system: { type: "string" },
            likelihood_percent: { type: "integer" },
            explanation: { type: "string" },
            audio_evidence: { type: "string" },
            visual_evidence: { type: "string" },
            diy_cost_range: { type: "string" },
            shop_cost_range: { type: "string" },
            difficulty: { type: "string" },
          },
          required: [
            "name",
            "system",
            "likelihood_percent",
            "explanation",
            "audio_evidence",
            "visual_evidence",
            "diy_cost_range",
            "shop_cost_range",
            "difficulty",
          ],
        },
      },
      troubleshooting_steps: {
        type: "array",
        items: {
          type: "object",
          properties: {
            step_number: { type: "integer" },
            title: { type: "string" },
            instructions: { type: "string" },
            if_confirmed: { type: "string" },
            if_ruled_out: { type: "string" },
            safety_note: { type: "string" },
          },
          required: [
            "step_number",
            "title",
            "instructions",
            "if_confirmed",
            "if_ruled_out",
            "safety_note",
          ],
        },
      },
      follow_up_recording_tips: {
        type: "array",
        items: { type: "string" },
      },
    },
    required: [
      "headline",
      "urgency_level",
      "driveability_verdict",
      "pinpointed_source_area",
      "audio_summary",
      "audio_characteristics",
      "visual_summary",
      "visual_observations",
      "timeline_moments",
      "probable_causes",
      "troubleshooting_steps",
      "follow_up_recording_tips",
    ],
  };
}
