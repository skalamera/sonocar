"use client";

import { useEffect, useRef, useState } from "react";
import {
  EMPTY_VEHICLE,
  formatVehicleDisplayName,
  inferMediaMimeType,
  isAudioMimeType,
} from "@/lib/models";
import type {
  CaptureContext,
  DiagnosticReport,
  DiagnosticSession,
  GeminiModelId,
  MediaAttachment,
  RecordingZone,
  VehicleProfile,
} from "@/lib/models";
import {
  hasAbcCoilConversion,
  resolveDefaultWorkshopKey,
} from "@/lib/vehicleKnowledge";
import {
  analyzeAttachmentBlob,
  extractMonoPcmInBrowser,
  extractVideoMetadataAndThumbnail,
} from "@/lib/audio/videoAnalyzer";
import { analyzePcm } from "@/lib/audio/fft";
import {
  applyRoadWindFilter,
  assessAudioQuality,
  encodeMonoWav16,
} from "@/lib/audio/windFilter";
import {
  deleteAttachmentBlob,
  deleteSession,
  deleteGarageVehicle,
  getActiveVehicle,
  getSessionAttachmentBlobs,
  getVideoBlob,
  loadActiveVehicleId,
  loadGarageVehicles,
  loadSelectedModel,
  loadSessions,
  saveAttachmentBlobs,
  saveSelectedModel,
  saveSession,
  selectActiveGarageVehicle,
  upsertGarageVehicle,
} from "@/lib/storage";
import { HomeView } from "@/components/HomeView";
import { GarageView } from "@/components/GarageView";
import { ContextSetupView } from "@/components/ContextSetupView";
import {
  ReportView,
  type AnalysisMode,
  type AnalysisProgress,
} from "@/components/ReportView";
import { SettingsView } from "@/components/SettingsView";
import { LiveCameraModal } from "@/components/LiveCameraModal";
import { LandingRevealView } from "@/components/LandingRevealView";
import {
  checkShouldShowIntroOnBoot,
  markIntroCompleted,
  touchLastActive,
} from "@/lib/introSession";

type ViewRoute =
  | { name: "landing" }
  | { name: "home" }
  | { name: "garage" }
  | { name: "context"; sessionId: string; durationMs: number }
  | { name: "report"; sessionId: string }
  | { name: "settings" };

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function uploadBlobWithProgress(
  uploadUrl: string,
  blob: Blob,
  onPercent: (pct: number) => void
): Promise<{ name: string; uri: string; mimeType: string; state: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", uploadUrl);
    xhr.setRequestHeader("X-Goog-Upload-Offset", "0");
    xhr.setRequestHeader("X-Goog-Upload-Command", "upload, finalize");

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        onPercent(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
      }
    };

    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(new Error(`Direct upload failed (HTTP ${xhr.status}).`));
        return;
      }
      try {
        const parsed = JSON.parse(xhr.responseText) as {
          file?: {
            name?: string;
            uri?: string;
            mimeType?: string;
            state?: string;
          };
        };
        const file = parsed.file;
        if (!file?.name || !file?.uri) {
          reject(new Error("Upload response missing file metadata."));
          return;
        }
        onPercent(100);
        resolve({
          name: file.name,
          uri: file.uri,
          mimeType: file.mimeType || blob.type || "video/mp4",
          state: file.state || "PROCESSING",
        });
      } catch {
        reject(new Error("Invalid JSON returned from Gemini upload endpoint."));
      }
    };

    xhr.onerror = async () => {
      try {
        // Google UploadServer omits Access-Control-Allow-Origin on the finalized POST response,
        // so browsers fire xhr.onerror even after receiving HTTP 200. Query the upload URL
        // server-side via /api/upload/finalize to retrieve the finalized file metadata.
        const finRes = await fetch("/api/upload/finalize", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ uploadUrl }),
        });
        const data = (await finRes.json()) as {
          name?: string;
          uri?: string;
          mimeType?: string;
          state?: string;
          error?: string;
        };
        if (finRes.ok && data.name && data.uri) {
          onPercent(100);
          resolve({
            name: data.name,
            uri: data.uri,
            mimeType: data.mimeType || blob.type || "video/mp4",
            state: data.state || "PROCESSING",
          });
          return;
        }
        reject(
          new Error(
            data.error ||
              "Network error uploading video. Please check your connection and try again."
          )
        );
      } catch {
        reject(
          new Error(
            "Network error uploading video. Please check your connection and try again."
          )
        );
      }
    };
    xhr.send(blob);
  });
}

async function snapshotBlob(file: Blob, mimeType: string): Promise<Blob> {
  const buf = await file.arrayBuffer();
  return new Blob([buf], { type: mimeType || file.type || "video/mp4" });
}

export function SonoCarApp({
  initialAiConfigured,
}: {
  initialAiConfigured: boolean;
}) {
  const [route, setRoute] = useState<ViewRoute | null>(null);
  const [sessions, setSessions] = useState<DiagnosticSession[]>([]);
  const [garageVehicles, setGarageVehicles] = useState<VehicleProfile[]>([]);
  const [activeVehicleId, setActiveVehicleId] = useState<string | null>(null);
  const [defaultVehicle, setDefaultVehicle] =
    useState<VehicleProfile>(EMPTY_VEHICLE);
  const [selectedModel, setSelectedModel] =
    useState<GeminiModelId>("gemini-4-hydrogen");
  const [aiConfigured, setAiConfigured] = useState(initialAiConfigured);

  const [isImporting, setIsImporting] = useState(false);
  const [liveCameraOpen, setLiveCameraOpen] = useState(false);
  const [liveRecorderMode, setLiveRecorderMode] = useState<"video" | "audio">(
    "video"
  );
  const liveCaptureCallbackRef = useRef<((file: File) => void) | null>(null);
  const [activeBlob, setActiveBlob] = useState<Blob | null>(null);
  const [attachmentBlobs, setAttachmentBlobs] = useState<Record<string, Blob>>({});
  const [analysis, setAnalysis] = useState<AnalysisProgress>({ kind: "idle" });
  const [chatBusy, setChatBusy] = useState(false);
  const [chatStatusText, setChatStatusText] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [deferredInstallPrompt, setDeferredInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    setRoute(
      checkShouldShowIntroOnBoot() ? { name: "landing" } : { name: "home" }
    );
    const vehicles = loadGarageVehicles();
    setGarageVehicles(vehicles);
    setActiveVehicleId(loadActiveVehicleId() ?? vehicles[0]?.id ?? null);
    setDefaultVehicle(getActiveVehicle());
    setSelectedModel(loadSelectedModel());
    loadSessions().then(setSessions);

    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as { standalone?: boolean }).standalone === true;
    setIsStandalone(standalone);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setIsStandalone(true);
      setDeferredInstallPrompt(null);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onAppInstalled);

    fetch("/api/health")
      .then((r) => r.json())
      .then((data: { aiConfigured?: boolean }) => {
        if (typeof data.aiConfigured === "boolean") {
          setAiConfigured(data.aiConfigured);
        }
      })
      .catch(() => {});

    const onVisibilityOrPageHide = () => touchLastActive();
    window.addEventListener("pagehide", onVisibilityOrPageHide);
    document.addEventListener("visibilitychange", onVisibilityOrPageHide);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onAppInstalled);
      window.removeEventListener("pagehide", onVisibilityOrPageHide);
      document.removeEventListener("visibilitychange", onVisibilityOrPageHide);
    };
  }, []);

  const ingestVideoBlob = async (
    blob: Blob,
    fileName: string,
    mimeType: string,
    zone: RecordingZone = "ENGINE_BAY"
  ) => {
    setIsImporting(true);
    try {
      const id = crypto.randomUUID();
      const resolvedMime = inferMediaMimeType(fileName, mimeType || blob.type);
      const meta = await extractVideoMetadataAndThumbnail(blob, resolvedMime);
      const session: DiagnosticSession = {
        id,
        createdAtMs: Date.now(),
        fileName,
        mimeType: resolvedMime,
        fileSizeBytes: blob.size,
        thumbnailDataUrl: meta.thumbnailDataUrl,
        vehicle: defaultVehicle,
        context: { zone, conditions: [], notes: "" },
        telemetry: null,
        report: null,
        interactionId: null,
        modelUsed: null,
        checkedSteps: [],
        chatMessages: [],
      };
      const updated = await saveSession(session, blob);
      setSessions(updated);
      setActiveBlob(blob);
      setAttachmentBlobs({});
      setRoute({
        name: "context",
        sessionId: id,
        durationMs: meta.durationMs,
      });
    } finally {
      setIsImporting(false);
    }
  };

  const collectAttachmentIds = (s: DiagnosticSession): string[] => [
    ...(s.extraAttachments ?? []).map((a) => a.id),
    ...s.chatMessages.flatMap((m) => (m.attachments ?? []).map((a) => a.id)),
  ];

  const openSession = async (session: DiagnosticSession) => {
    const [blob, extras] = await Promise.all([
      getVideoBlob(session.id),
      getSessionAttachmentBlobs(session.id, collectAttachmentIds(session)),
    ]);
    setActiveBlob(blob);
    setAttachmentBlobs(extras);
    setChatError(null);
    if (!session.telemetry && !session.report) {
      const meta = blob
        ? await extractVideoMetadataAndThumbnail(blob)
        : { durationMs: 0 };
      setRoute({
        name: "context",
        sessionId: session.id,
        durationMs: meta.durationMs,
      });
    } else {
      setRoute({ name: "report", sessionId: session.id });
    }
  };

  const uploadFileToGemini = async (
    targetBlob: Blob,
    displayName: string,
    mimeType: string,
    labelPrefix: string,
    onStage: (stage: "init" | "uploading" | "processing", msg: string, pct?: number) => void
  ): Promise<{ fileUri: string; fileMime: string }> => {
    onStage("init", `Starting upload for ${labelPrefix}...`, 0);

    const initRes = await fetch("/api/upload/init", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        displayName,
        mimeType,
        numBytes: targetBlob.size,
      }),
    });
    const initJson = (await initRes.json()) as {
      uploadUrl?: string;
      error?: string;
    };
    if (!initRes.ok || !initJson.uploadUrl) {
      throw new Error(initJson.error || "Failed to initialize upload.");
    }

    const sizeMbStr = (targetBlob.size / (1024 * 1024)).toFixed(1);
    onStage("uploading", `Uploading ${labelPrefix} (${sizeMbStr} MB)...`, 0);

    const uploaded = await uploadBlobWithProgress(
      initJson.uploadUrl,
      targetBlob,
      (pct) => {
        onStage("uploading", `Uploading ${labelPrefix} (${sizeMbStr} MB)...`, pct);
      }
    );

    onStage("processing", `Processing ${labelPrefix}...`);

    let fileState = uploaded.state;
    let fileUri = uploaded.uri;
    let fileMime = uploaded.mimeType;
    let attempts = 0;

    while (fileState !== "ACTIVE") {
      if (fileState === "FAILED") {
        throw new Error(`Gemini failed to process ${labelPrefix}.`);
      }
      if (attempts >= 48) {
        throw new Error(`Timed out waiting for Gemini processing.`);
      }
      await new Promise((r) => setTimeout(r, 2500));
      attempts++;

      const statusRes = await fetch(
        `/api/files/status?name=${encodeURIComponent(uploaded.name)}`
      );
      const statusJson = (await statusRes.json()) as {
        state?: string;
        uri?: string;
        mimeType?: string;
        error?: string;
      };
      if (!statusRes.ok) {
        throw new Error(statusJson.error || "Failed checking file status.");
      }
      fileState = statusJson.state || fileState;
      fileUri = statusJson.uri || fileUri;
      fileMime = statusJson.mimeType || fileMime;
    }

    return { fileUri, fileMime };
  };

  const handleRemoveAttachment = async (
    sessionId: string,
    attachmentId: string
  ) => {
    const session = sessions.find((s) => s.id === sessionId);
    if (!session) return;
    await deleteAttachmentBlob(sessionId, attachmentId);
    setAttachmentBlobs((prev) => {
      if (!(attachmentId in prev)) return prev;
      const next = { ...prev };
      delete next[attachmentId];
      return next;
    });
    const nextExtras = (session.extraAttachments ?? []).filter(
      (a) => a.id !== attachmentId
    );
    const nextMessages = session.chatMessages.map((msg) => ({
      ...msg,
      attachments: msg.attachments?.filter((a) => a.id !== attachmentId),
    }));
    const updated: DiagnosticSession = {
      ...session,
      extraAttachments: nextExtras,
      chatMessages: nextMessages,
      needsReanalyze: true,
    };
    setSessions(await saveSession(updated));
  };

  const handleRemoveNote = async (sessionId: string, noteIndex: number) => {
    const session = sessions.find((s) => s.id === sessionId);
    if (!session) return;
    const nextNotes = (session.additionalNotes ?? []).filter(
      (_, i) => i !== noteIndex
    );
    const updated: DiagnosticSession = {
      ...session,
      additionalNotes: nextNotes,
      needsReanalyze: true,
    };
    setSessions(await saveSession(updated));
  };

  const handleReanalyze = async (
    sessionId: string,
    additionalContext: string,
    files: File[]
  ) => {
    const existing = sessions.find((s) => s.id === sessionId);
    if (!existing || !aiConfigured) return;

    const trimmedContext = additionalContext.trim();
    const rebuildFresh = Boolean(existing.needsReanalyze);
    if (!trimmedContext && files.length === 0 && !rebuildFresh) return;

    const remainingExtras = existing.extraAttachments ?? [];
    const remainingNotes = (existing.additionalNotes ?? []).filter(
      (n) => n.trim().length > 0
    );
    const combinedNotes = trimmedContext
      ? [...remainingNotes, trimmedContext]
      : remainingNotes;

    if (
      rebuildFresh &&
      remainingExtras.length === 0 &&
      files.length === 0 &&
      combinedNotes.length === 0
    ) {
      setSessions(
        await saveSession({
          ...existing,
          needsReanalyze: false,
          checkedSteps: [],
        })
      );
      await runDiagnosis(sessionId, existing.vehicle, existing.context, true);
      return;
    }

    try {
      const hasVideoInput =
        files.some(
          (f) => !isAudioMimeType(inferMediaMimeType(f.name, f.type), f.name)
        ) ||
        (rebuildFresh &&
          (!isAudioMimeType(existing.mimeType, existing.fileName) ||
            remainingExtras.some(
              (a) => !isAudioMimeType(a.mimeType, a.fileName)
            )));
      const reanalyzeMode: AnalysisMode = hasVideoInput
        ? "reanalyze_video"
        : files.length > 0 || rebuildFresh
          ? "reanalyze_audio"
          : "reanalyze_context";

      const uploadedAttachments: Array<{
        meta: MediaAttachment;
        uri: string;
        mimeType: string;
      }> = [];
      const newBlobEntries: Array<{ id: string; blob: Blob }> = [];

      if (files.length > 0) {
        setAnalysis({
          kind: "running",
          sessionId,
          stepIndex: 1,
          message: `Analyzing ${files.length} new recording(s) on-device...`,
          mode: reanalyzeMode,
        });

        for (let idx = 0; idx < files.length; idx++) {
          const f = files[idx];
          const attId = crypto.randomUUID();
          const resolvedMime = inferMediaMimeType(f.name, f.type);
          const { telemetry: clipTelemetry, summary: acousticSummary } =
            await analyzeAttachmentBlob(f);
          const uploaded = await uploadFileToGemini(
            f,
            f.name,
            resolvedMime,
            files.length > 1 ? `clip ${idx + 1}/${files.length}` : f.name,
            (stage, msg, pct) => {
              setAnalysis({
                kind: "running",
                sessionId,
                stepIndex: stage === "processing" ? 3 : 2,
                message: msg,
                uploadPercent: pct,
                mode: reanalyzeMode,
              });
            }
          );
          const storedBlob = await snapshotBlob(f, resolvedMime);
          newBlobEntries.push({ id: attId, blob: storedBlob });
          uploadedAttachments.push({
            uri: uploaded.fileUri,
            mimeType: uploaded.fileMime || resolvedMime,
            meta: {
              id: attId,
              fileName: f.name,
              mimeType: resolvedMime,
              fileSizeBytes: f.size,
              addedAtMs: Date.now(),
              acousticSummary: acousticSummary || undefined,
              telemetry: clipTelemetry ?? undefined,
            },
          });
        }
      }

      // Re-upload primary media when rebuilding fresh after removals or when no prior interaction ID exists
      let primaryMedia: { uri: string; mimeType: string; fileName: string } | null =
        null;
      if (rebuildFresh || !existing.interactionId) {
        const blob = activeBlob ?? (await getVideoBlob(sessionId));
        if (blob) {
          const pMime = inferMediaMimeType(
            existing.fileName,
            existing.mimeType || blob.type
          );
          const up = await uploadFileToGemini(
            blob,
            existing.fileName,
            pMime,
            "original recording",
            (stage, msg, pct) => {
              setAnalysis({
                kind: "running",
                sessionId,
                stepIndex: stage === "processing" ? 3 : 2,
                message: msg,
                uploadPercent: pct,
                mode: reanalyzeMode,
              });
            }
          );
          primaryMedia = {
            uri: up.fileUri,
            mimeType: up.fileMime || pMime,
            fileName: existing.fileName,
          };
        }
      }

      const rebuiltExistingMediaParts: Array<{
        uri: string;
        mimeType: string;
        fileName: string;
        acousticSummary?: string;
      }> = [];
      const uncachedExistingMetas: Array<{
        fileName: string;
        mimeType: string;
        acousticSummary?: string;
      }> = [];

      if (rebuildFresh && remainingExtras.length > 0) {
        const missingIds = remainingExtras
          .filter((a) => !attachmentBlobs[a.id])
          .map((a) => a.id);
        const diskBlobs =
          missingIds.length > 0
            ? await getSessionAttachmentBlobs(sessionId, missingIds)
            : {};

        for (let i = 0; i < remainingExtras.length; i++) {
          const att = remainingExtras[i];
          const blob = attachmentBlobs[att.id] ?? diskBlobs[att.id];
          if (!blob) {
            uncachedExistingMetas.push({
              fileName: att.fileName,
              mimeType: att.mimeType,
              acousticSummary: att.acousticSummary,
            });
            continue;
          }
          const mime = inferMediaMimeType(att.fileName, att.mimeType || blob.type);
          const up = await uploadFileToGemini(
            blob,
            att.fileName,
            mime,
            att.fileName,
            (stage, msg, pct) => {
              setAnalysis({
                kind: "running",
                sessionId,
                stepIndex: stage === "processing" ? 3 : 2,
                message: msg,
                uploadPercent: pct,
                mode: reanalyzeMode,
              });
            }
          );
          rebuiltExistingMediaParts.push({
            uri: up.fileUri,
            mimeType: up.fileMime || mime,
            fileName: att.fileName,
            acousticSummary: att.acousticSummary,
          });
        }
      }

      if (
        rebuildFresh &&
        !primaryMedia &&
        rebuiltExistingMediaParts.length === 0 &&
        uploadedAttachments.length === 0
      ) {
        throw new Error(
          "Original recording unavailable in browser storage — re-attach it first to re-analyze."
        );
      }

      const model = existing.modelUsed || selectedModel;
      setAnalysis({
        kind: "running",
        sessionId,
        stepIndex: 4,
        message: `Refining diagnosis with ${model}...`,
        mode: reanalyzeMode,
      });

      const priorSummary = existing.report
        ? `${existing.report.headline} (${existing.report.pinpointed_source_area}): ${existing.report.driveability_verdict}`
        : "";

      const res = await fetch("/api/reanalyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          previousInteractionId: rebuildFresh ? null : existing.interactionId,
          primaryMedia,
          primaryFileName: existing.fileName,
          primaryIsAudio: isAudioMimeType(existing.mimeType, existing.fileName),
          existingAttachments: rebuildFresh
            ? uncachedExistingMetas
            : remainingExtras.map((a) => ({
                fileName: a.fileName,
                mimeType: a.mimeType,
                acousticSummary: a.acousticSummary,
              })),
          existingNotes: rebuildFresh ? [] : existing.additionalNotes ?? [],
          additionalMedia: [
            ...rebuiltExistingMediaParts,
            ...uploadedAttachments.map((u) => ({
              uri: u.uri,
              mimeType: u.mimeType,
              fileName: u.meta.fileName,
              acousticSummary: u.meta.acousticSummary,
            })),
          ],
          additionalContext: rebuildFresh
            ? combinedNotes.join("\n")
            : trimmedContext,
          priorSummary: rebuildFresh ? "" : priorSummary,
          vehicle: existing.vehicle,
          context: existing.context,
          telemetry: existing.telemetry,
          model,
        }),
      });
      const json = (await res.json()) as {
        interactionId?: string;
        report?: DiagnosticReport;
        modelUsed?: string;
        error?: string;
      };
      if (!res.ok || !json.report) {
        throw new Error(json.error || "Re-analysis failed.");
      }

      const nextNotes = trimmedContext
        ? [...(existing.additionalNotes ?? []), trimmedContext]
        : existing.additionalNotes ?? [];
      const nextExtras = [
        ...(existing.extraAttachments ?? []),
        ...uploadedAttachments.map((u) => u.meta),
      ];

      await saveAttachmentBlobs(sessionId, newBlobEntries);
      if (newBlobEntries.length > 0) {
        setAttachmentBlobs((prev) => {
          const next = { ...prev };
          for (const entry of newBlobEntries) {
            next[entry.id] = entry.blob;
          }
          return next;
        });
      }

      const updatedSession: DiagnosticSession = {
        ...existing,
        report: json.report,
        interactionId: json.interactionId ?? existing.interactionId,
        modelUsed: json.modelUsed ?? model,
        extraAttachments: nextExtras,
        additionalNotes: nextNotes,
        checkedSteps: [],
        needsReanalyze: false,
      };
      setSessions(await saveSession(updatedSession));
      setAnalysis({ kind: "idle" });
    } catch (e) {
      setAnalysis({
        kind: "error",
        sessionId,
        message: e instanceof Error ? e.message : "Re-analysis failed.",
      });
    }
  };

  const runDiagnosis = async (
    sessionId: string,
    vehicle: VehicleProfile,
    context: CaptureContext,
    useAi: boolean
  ) => {
    const existing = sessions.find((s) => s.id === sessionId);
    if (!existing) return;

    const blob = activeBlob ?? (await getVideoBlob(sessionId));
    const baseSession: DiagnosticSession = { ...existing, vehicle, context };
    setSessions(await saveSession(baseSession));

    if (
      garageVehicles.length === 0 &&
      formatVehicleDisplayName(vehicle) !== "Unspecified Vehicle"
    ) {
      const next = upsertGarageVehicle(vehicle, true);
      setGarageVehicles(next);
      setActiveVehicleId(loadActiveVehicleId());
      setDefaultVehicle(getActiveVehicle());
    }

    setRoute({ name: "report", sessionId });

    try {
      const resolvedPrimaryMime = inferMediaMimeType(
        existing.fileName,
        existing.mimeType || blob?.type
      );
      const isPrimaryAudio = isAudioMimeType(
        resolvedPrimaryMime,
        existing.fileName
      );
      const runMode: AnalysisMode = isPrimaryAudio ? "audio" : "video";

      setAnalysis({
        kind: "running",
        sessionId,
        stepIndex: 1,
        message: context.windFilterEnabled
          ? "Isolating mechanical audio & removing road/wind noise..."
          : "Extracting audio waveform & FFT spectrum on-device...",
        mode: runMode,
      });

      const pcm = blob
        ? await extractMonoPcmInBrowser(blob)
        : { samples: new Float32Array(0), sampleRateHz: 44100 };
      const quality = assessAudioQuality(pcm.samples, pcm.sampleRateHz);
      const windClipped = quality.severity === "SEVERE";

      let filteredWavBlob: Blob | null = null;
      let telemetry = analyzePcm(pcm.samples, pcm.sampleRateHz);

      if (context.windFilterEnabled && pcm.samples.length > 0) {
        const filteredSamples = applyRoadWindFilter(
          pcm.samples,
          pcm.sampleRateHz
        );
        const wavBytes = encodeMonoWav16(filteredSamples, pcm.sampleRateHz);
        filteredWavBlob = new Blob([wavBytes.buffer as ArrayBuffer], {
          type: "audio/wav",
        });
        telemetry = {
          ...analyzePcm(filteredSamples, pcm.sampleRateHz),
          windFilterApplied: true,
          windClippingDetected: windClipped,
        };
      } else if (pcm.samples.length > 0) {
        telemetry = {
          ...telemetry,
          windFilterApplied: false,
          windClippingDetected: windClipped,
        };
      }

      const withTelemetry: DiagnosticSession = { ...baseSession, telemetry };
      setSessions(await saveSession(withTelemetry));

      if (!useAi || !aiConfigured) {
        setAnalysis({ kind: "idle" });
        return;
      }

      if (!blob) {
        throw new Error("Video clip is no longer in browser storage.");
      }

      const onUploadStage = (
        stage: "init" | "uploading" | "processing",
        msg: string,
        pct?: number
      ) => {
        setAnalysis({
          kind: "running",
          sessionId,
          stepIndex: stage === "processing" ? 3 : 2,
          message: msg,
          uploadPercent: pct,
          mode: runMode,
        });
      };

      const uploadedVideo = await uploadFileToGemini(
        blob,
        existing.fileName,
        resolvedPrimaryMime,
        isPrimaryAudio ? "audio clip" : "video clip",
        onUploadStage
      );

      let uploadedFilteredAudio: { fileUri: string; fileMime: string } | null =
        null;
      if (filteredWavBlob) {
        uploadedFilteredAudio = await uploadFileToGemini(
          filteredWavBlob,
          `${existing.fileName.replace(/\.[^.]+$/, "")}-filtered.wav`,
          "audio/wav",
          "filtered audio track",
          onUploadStage
        );
      }

      setAnalysis({
        kind: "running",
        sessionId,
        stepIndex: 4,
        message: `Pinpointing car noise with ${selectedModel}...`,
        mode: runMode,
      });

      const diagRes = await fetch("/api/diagnose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileUri: uploadedVideo.fileUri,
          mimeType: uploadedVideo.fileMime,
          filteredAudioUri: uploadedFilteredAudio?.fileUri,
          filteredAudioMimeType: uploadedFilteredAudio?.fileMime,
          vehicle,
          context,
          telemetry,
          model: selectedModel,
        }),
      });
      const diagJson = (await diagRes.json()) as {
        interactionId?: string;
        report?: DiagnosticReport;
        modelUsed?: string;
        error?: string;
      };
      if (!diagRes.ok || !diagJson.report) {
        throw new Error(diagJson.error || "Diagnosis request failed.");
      }

      const finalSession: DiagnosticSession = {
        ...withTelemetry,
        report: diagJson.report,
        interactionId: diagJson.interactionId ?? null,
        modelUsed: diagJson.modelUsed ?? selectedModel,
        checkedSteps: [],
        needsReanalyze: false,
      };
      setSessions(await saveSession(finalSession));
      setAnalysis({ kind: "idle" });
    } catch (e) {
      setAnalysis({
        kind: "error",
        sessionId,
        message:
          e instanceof Error ? e.message : "Diagnosis failed unexpectedly.",
      });
    }
  };

  const handleToggleStep = async (sessionId: string, stepNumber: number) => {
    const session = sessions.find((s) => s.id === sessionId);
    if (!session) return;
    const exists = session.checkedSteps.includes(stepNumber);
    const updatedSteps = exists
      ? session.checkedSteps.filter((n) => n !== stepNumber)
      : [...session.checkedSteps, stepNumber];
    setSessions(
      await saveSession({ ...session, checkedSteps: updatedSteps })
    );
  };

  const handleSendChat = async (
    sessionId: string,
    question: string,
    files: File[] = []
  ) => {
    const session = sessions.find((s) => s.id === sessionId);
    if (!session?.interactionId) return;
    if (!question.trim() && files.length === 0) return;

    setChatError(null);
    setChatBusy(true);
    setChatStatusText(
      files.length > 0
        ? "Analyzing attached audio/video..."
        : "SonoCar Mechanic is thinking..."
    );

    const attachmentMetas: MediaAttachment[] = files.map((f) => ({
      id: crypto.randomUUID(),
      fileName: f.name,
      mimeType: inferMediaMimeType(f.name, f.type),
      fileSizeBytes: f.size,
      addedAtMs: Date.now(),
    }));

    const userMsg = {
      id: crypto.randomUUID(),
      role: "user" as const,
      text:
        question.trim() ||
        `Shared ${files.length === 1 ? "an attached recording" : `${files.length} attached recordings`}`,
      timestampMs: Date.now(),
      attachments: attachmentMetas.length > 0 ? attachmentMetas : undefined,
    };
    const withUser: DiagnosticSession = {
      ...session,
      chatMessages: [...session.chatMessages, userMsg],
    };
    if (files.length > 0) {
      const chatBlobEntries = await Promise.all(
        files.map(async (f, i) => ({
          id: attachmentMetas[i].id,
          blob: await snapshotBlob(f, attachmentMetas[i].mimeType),
        }))
      );
      await saveAttachmentBlobs(sessionId, chatBlobEntries);
      setAttachmentBlobs((prev) => {
        const next = { ...prev };
        for (const entry of chatBlobEntries) {
          next[entry.id] = entry.blob;
        }
        return next;
      });
    }
    setSessions(await saveSession(withUser));

    try {
      const uploadedParts: Array<{
        uri: string;
        mimeType: string;
        fileName: string;
        acousticSummary?: string;
      }> = [];

      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const meta = attachmentMetas[i];
        setChatStatusText(`Extracting audio FFT for ${f.name}...`);
        const { telemetry: clipTelemetry, summary: acousticSummary } =
          await analyzeAttachmentBlob(f);
        meta.acousticSummary = acousticSummary || undefined;
        meta.telemetry = clipTelemetry ?? undefined;

        const up = await uploadFileToGemini(
          f,
          f.name,
          meta.mimeType,
          f.name,
          (_stage, msg) => {
            setChatStatusText(msg);
          }
        );
        uploadedParts.push({
          uri: up.fileUri,
          mimeType: up.fileMime || meta.mimeType,
          fileName: f.name,
          acousticSummary: acousticSummary || undefined,
        });
      }

      setChatStatusText("SonoCar Mechanic is thinking...");
      const res = await fetch("/api/followup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          previousInteractionId: session.interactionId,
          question: question.trim(),
          media: uploadedParts,
          workshopLibraryKey: resolveDefaultWorkshopKey(session.vehicle),
          coilConverted: hasAbcCoilConversion(session.vehicle),
          model: session.modelUsed || selectedModel,
        }),
      });
      const data = (await res.json()) as {
        interactionId?: string;
        replyText?: string;
        error?: string;
      };
      if (!res.ok || !data.replyText) {
        throw new Error(data.error || "Unable to reach Gemini right now.");
      }

      const modelMsg = {
        id: crypto.randomUUID(),
        role: "model" as const,
        text: data.replyText,
        timestampMs: Date.now(),
      };
      setSessions(
        await saveSession({
          ...withUser,
          interactionId: data.interactionId || withUser.interactionId,
          chatMessages: [...withUser.chatMessages, modelMsg],
        })
      );
    } catch (e) {
      setChatError(
        e instanceof Error ? e.message : "Failed sending follow-up question."
      );
    } finally {
      setChatBusy(false);
      setChatStatusText(null);
    }
  };

  const handleRelinkClipBlob = async (
    sessionId: string,
    clipId: string,
    file: File
  ) => {
    const session = sessions.find((s) => s.id === sessionId);
    if (!session) return;
    const mime = inferMediaMimeType(file.name, file.type);
    const storedBlob = await snapshotBlob(file, mime);

    if (clipId === session.id) {
      setSessions(await saveSession(session, storedBlob));
      setActiveBlob(storedBlob);
      return;
    }

    await saveAttachmentBlobs(sessionId, [{ id: clipId, blob: storedBlob }]);
    setAttachmentBlobs((prev) => ({ ...prev, [clipId]: storedBlob }));

    const { telemetry: clipTelemetry, summary: acousticSummary } =
      await analyzeAttachmentBlob(storedBlob);
    if (!clipTelemetry) return;

    let changed = false;
    const nextExtras = (session.extraAttachments ?? []).map((att) => {
      if (att.id === clipId && !att.telemetry) {
        changed = true;
        return {
          ...att,
          telemetry: clipTelemetry,
          acousticSummary: att.acousticSummary || acousticSummary || undefined,
        };
      }
      return att;
    });
    const nextMsgs = session.chatMessages.map((msg) => ({
      ...msg,
      attachments: msg.attachments?.map((att) => {
        if (att.id === clipId && !att.telemetry) {
          changed = true;
          return {
            ...att,
            telemetry: clipTelemetry,
            acousticSummary: att.acousticSummary || acousticSummary || undefined,
          };
        }
        return att;
      }),
    }));

    if (changed) {
      setSessions(
        await saveSession({
          ...session,
          extraAttachments: nextExtras,
          chatMessages: nextMsgs,
        })
      );
    }
  };

  if (!route) {
    return <div className="min-h-[100dvh] bg-[#030A10]" />;
  }

  const activeSession =
    route.name === "context" || route.name === "report"
      ? sessions.find((s) => s.id === route.sessionId) ?? null
      : null;

  return (
    <>
      {route.name === "landing" && (
        <LandingRevealView
          isStandalone={isStandalone}
          canNativeInstall={deferredInstallPrompt !== null}
          onTriggerNativeInstall={async () => {
            if (!deferredInstallPrompt) return false;
            await deferredInstallPrompt.prompt();
            const choice = await deferredInstallPrompt.userChoice;
            setDeferredInstallPrompt(null);
            if (choice.outcome === "accepted") {
              setIsStandalone(true);
              return true;
            }
            return false;
          }}
          onEnter={() => {
            markIntroCompleted();
            setRoute({ name: "home" });
          }}
        />
      )}

      {route.name === "home" && (
        <HomeView
          sessions={sessions}
          aiConfigured={aiConfigured}
          defaultVehicle={defaultVehicle}
          garageCount={garageVehicles.length}
          isImporting={isImporting}
          onSelectVideoFile={(file, zone) =>
            ingestVideoBlob(
              file,
              file.name,
              inferMediaMimeType(file.name, file.type),
              zone
            )
          }
          onOpenLiveCamera={() => {
            liveCaptureCallbackRef.current = null;
            setLiveRecorderMode("video");
            setLiveCameraOpen(true);
          }}
          onOpenLiveAudio={() => {
            liveCaptureCallbackRef.current = null;
            setLiveRecorderMode("audio");
            setLiveCameraOpen(true);
          }}
          onOpenSession={openSession}
          onDeleteSession={async (id) => {
            setSessions(await deleteSession(id));
          }}
          onOpenGarage={() => setRoute({ name: "garage" })}
          onOpenSettings={() => setRoute({ name: "settings" })}
        />
      )}

      {route.name === "garage" && (
        <GarageView
          vehicles={garageVehicles}
          activeVehicleId={activeVehicleId}
          onBack={() => setRoute({ name: "home" })}
          onSelectActive={(id) => {
            selectActiveGarageVehicle(id);
            setActiveVehicleId(loadActiveVehicleId());
            setDefaultVehicle(getActiveVehicle());
          }}
          onSaveVehicle={(vehicle, setActive) => {
            const next = upsertGarageVehicle(vehicle, setActive);
            setGarageVehicles(next);
            setActiveVehicleId(loadActiveVehicleId());
            setDefaultVehicle(getActiveVehicle());
          }}
          onDeleteVehicle={(id) => {
            const next = deleteGarageVehicle(id);
            setGarageVehicles(next);
            setActiveVehicleId(loadActiveVehicleId());
            setDefaultVehicle(getActiveVehicle());
          }}
        />
      )}

      {route.name === "context" && activeSession && (
        <ContextSetupView
          session={activeSession}
          garageVehicles={garageVehicles}
          videoBlob={activeBlob}
          durationMs={route.durationMs}
          aiConfigured={aiConfigured}
          onBack={() => setRoute({ name: "home" })}
          onOpenGarage={() => setRoute({ name: "garage" })}
          onStartAnalysis={(vehicle, context, useAi) =>
            runDiagnosis(activeSession.id, vehicle, context, useAi)
          }
        />
      )}

      {route.name === "report" && activeSession && (
        <ReportView
          session={activeSession}
          videoBlob={activeBlob}
          attachmentBlobs={attachmentBlobs}
          aiConfigured={aiConfigured}
          analysis={analysis}
          chatBusy={chatBusy}
          chatStatusText={chatStatusText}
          chatError={chatError}
          onBack={() => {
            if (analysis.kind === "error") setAnalysis({ kind: "idle" });
            setRoute({ name: "home" });
          }}
          onRetryAi={() =>
            runDiagnosis(
              activeSession.id,
              activeSession.vehicle,
              activeSession.context,
              true
            )
          }
          onReanalyze={(additionalContext, files) =>
            handleReanalyze(activeSession.id, additionalContext, files)
          }
          onRequestLiveCapture={(mode, onCapturedFile) => {
            liveCaptureCallbackRef.current = onCapturedFile;
            setLiveRecorderMode(mode);
            setLiveCameraOpen(true);
          }}
          onToggleStep={(stepNum) =>
            handleToggleStep(activeSession.id, stepNum)
          }
          onSendChat={(q, files) => handleSendChat(activeSession.id, q, files)}
          onRelinkClipBlob={(clipId, file) =>
            handleRelinkClipBlob(activeSession.id, clipId, file)
          }
          onRemoveAttachment={(attachmentId) =>
            handleRemoveAttachment(activeSession.id, attachmentId)
          }
          onRemoveNote={(noteIdx) => handleRemoveNote(activeSession.id, noteIdx)}
        />
      )}

      {route.name === "settings" && (
        <SettingsView
          aiConfigured={aiConfigured}
          initialModel={selectedModel}
          onBack={() => setRoute({ name: "home" })}
          onReplayIntro={() => setRoute({ name: "landing" })}
          onSave={(model) => {
            saveSelectedModel(model);
            setSelectedModel(model);
          }}
        />
      )}

      <LiveCameraModal
        open={liveCameraOpen}
        initialMode={liveRecorderMode}
        onClose={() => {
          liveCaptureCallbackRef.current = null;
          setLiveCameraOpen(false);
        }}
        onCaptured={(blob, mimeType, zone) => {
          setLiveCameraOpen(false);
          const isAudio = mimeType.startsWith("audio/");
          const ext = mimeType.includes("webm")
            ? "webm"
            : mimeType.includes("ogg")
              ? "ogg"
              : isAudio
                ? "m4a"
                : "mp4";
          const prefix = isAudio ? "sonocar-audio" : "sonocar-live";
          const fileName = `${prefix}-${Date.now()}.${ext}`;
          const cb = liveCaptureCallbackRef.current;
          liveCaptureCallbackRef.current = null;
          if (cb) {
            cb(new File([blob], fileName, { type: mimeType }));
          } else {
            ingestVideoBlob(blob, fileName, mimeType, zone);
          }
        }}
      />
    </>
  );
}
