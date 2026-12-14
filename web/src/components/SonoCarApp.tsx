"use client";

import { useEffect, useState } from "react";
import { EMPTY_VEHICLE, formatVehicleDisplayName, inferMediaMimeType } from "@/lib/models";
import type {
  CaptureContext,
  DiagnosticReport,
  DiagnosticSession,
  GeminiModelId,
  RecordingZone,
  VehicleProfile,
} from "@/lib/models";
import {
  hasAbcCoilConversion,
  resolveDefaultWorkshopKey,
} from "@/lib/vehicleKnowledge";
import {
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
  deleteSession,
  deleteGarageVehicle,
  getActiveVehicle,
  getVideoBlob,
  loadActiveVehicleId,
  loadGarageVehicles,
  loadSelectedModel,
  loadSessions,
  saveSelectedModel,
  saveSession,
  selectActiveGarageVehicle,
  upsertGarageVehicle,
} from "@/lib/storage";
import { HomeView } from "@/components/HomeView";
import { GarageView } from "@/components/GarageView";
import { ContextSetupView } from "@/components/ContextSetupView";
import { ReportView, type AnalysisProgress } from "@/components/ReportView";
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
  const [activeBlob, setActiveBlob] = useState<Blob | null>(null);
  const [analysis, setAnalysis] = useState<AnalysisProgress>({ kind: "idle" });
  const [chatBusy, setChatBusy] = useState(false);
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
      setRoute({
        name: "context",
        sessionId: id,
        durationMs: meta.durationMs,
      });
    } finally {
      setIsImporting(false);
    }
  };

  const openSession = async (session: DiagnosticSession) => {
    const blob = await getVideoBlob(session.id);
    setActiveBlob(blob);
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
      setAnalysis({
        kind: "running",
        sessionId,
        stepIndex: 1,
        message: context.windFilterEnabled
          ? "Isolating mechanical audio & removing road/wind noise..."
          : "Extracting audio waveform & FFT spectrum on-device...",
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

      const uploadAndAwaitFile = async (
        targetBlob: Blob,
        displayName: string,
        mimeType: string,
        labelPrefix: string
      ) => {
        setAnalysis({
          kind: "running",
          sessionId,
          stepIndex: 2,
          message: `Starting upload for ${labelPrefix}...`,
          uploadPercent: 0,
        });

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
        setAnalysis({
          kind: "running",
          sessionId,
          stepIndex: 2,
          message: `Uploading ${labelPrefix} (${sizeMbStr} MB)...`,
          uploadPercent: 0,
        });

        const uploaded = await uploadBlobWithProgress(
          initJson.uploadUrl,
          targetBlob,
          (pct) => {
            setAnalysis({
              kind: "running",
              sessionId,
              stepIndex: 2,
              message: `Uploading ${labelPrefix} (${sizeMbStr} MB)...`,
              uploadPercent: pct,
            });
          }
        );

        setAnalysis({
          kind: "running",
          sessionId,
          stepIndex: 3,
          message: `Processing ${labelPrefix}...`,
        });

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

      const resolvedPrimaryMime = inferMediaMimeType(
        existing.fileName,
        existing.mimeType || blob.type
      );
      const isPrimaryAudio = resolvedPrimaryMime.startsWith("audio/");
      const uploadedVideo = await uploadAndAwaitFile(
        blob,
        existing.fileName,
        resolvedPrimaryMime,
        isPrimaryAudio ? "audio clip" : "video clip"
      );

      let uploadedFilteredAudio: { fileUri: string; fileMime: string } | null =
        null;
      if (filteredWavBlob) {
        uploadedFilteredAudio = await uploadAndAwaitFile(
          filteredWavBlob,
          `${existing.fileName.replace(/\.[^.]+$/, "")}-filtered.wav`,
          "audio/wav",
          "filtered audio track"
        );
      }

      setAnalysis({
        kind: "running",
        sessionId,
        stepIndex: 4,
        message: `Pinpointing car noise with ${selectedModel}...`,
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

  const handleSendChat = async (sessionId: string, question: string) => {
    const session = sessions.find((s) => s.id === sessionId);
    if (!session?.interactionId) return;
    setChatError(null);
    setChatBusy(true);

    const userMsg = {
      id: crypto.randomUUID(),
      role: "user" as const,
      text: question,
      timestampMs: Date.now(),
    };
    const withUser: DiagnosticSession = {
      ...session,
      chatMessages: [...session.chatMessages, userMsg],
    };
    setSessions(await saveSession(withUser));

    try {
      const res = await fetch("/api/followup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          previousInteractionId: session.interactionId,
          question,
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
            setLiveRecorderMode("video");
            setLiveCameraOpen(true);
          }}
          onOpenLiveAudio={() => {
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
          aiConfigured={aiConfigured}
          analysis={analysis}
          chatBusy={chatBusy}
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
          onToggleStep={(stepNum) =>
            handleToggleStep(activeSession.id, stepNum)
          }
          onSendChat={(q) => handleSendChat(activeSession.id, q)}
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
        onClose={() => setLiveCameraOpen(false)}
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
          ingestVideoBlob(blob, `${prefix}.${ext}`, mimeType, zone);
        }}
      />
    </>
  );
}
