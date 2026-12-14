"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  AudioWaveform,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Circle,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Mic,
  Paperclip,
  Play,
  Plus,
  RefreshCw,
  Send,
  Share2,
  Sparkles,
  Trash2,
  Video,
  Wrench,
  X,
} from "lucide-react";
import {
  RECORDING_ZONES,
  URGENCY_LABELS,
  formatSupplementalSummary,
  formatVehicleDisplayName,
  isAudioMimeType,
  resolveMomentClipIndex,
  type AcousticTelemetry,
  type DiagnosticReport,
  type DiagnosticSession,
} from "@/lib/models";
import {
  SpectrumChart,
  WaveformTimeline,
  formatSeconds,
} from "@/components/AcousticVisualizers";
import { urgencyBadgeClasses, urgencyDotClass } from "@/components/HomeView";
import { ChatMessageRenderer } from "@/components/ChatMessageRenderer";

export type AnalysisMode =
  | "video"
  | "audio"
  | "reanalyze_video"
  | "reanalyze_audio"
  | "reanalyze_context";

export type AnalysisProgress =
  | { kind: "idle" }
  | {
      kind: "running";
      sessionId: string;
      stepIndex: number;
      message: string;
      uploadPercent?: number;
      mode?: AnalysisMode;
    }
  | { kind: "error"; sessionId: string; message: string };

export interface ReportMediaClip {
  id: string;
  index: number;
  label: string;
  source: "original" | "extra" | "chat";
  sourceBadge: string;
  fileName: string;
  isAudio: boolean;
  blob: Blob | null;
  telemetry: AcousticTelemetry | null;
  acousticSummary?: string;
}

export function ReportView({
  session,
  videoBlob,
  attachmentBlobs,
  aiConfigured,
  analysis,
  chatBusy,
  chatStatusText,
  chatError,
  onBack,
  onRetryAi,
  onReanalyze,
  onRequestLiveCapture,
  onToggleStep,
  onSendChat,
  onRelinkClipBlob,
  onRemoveAttachment,
  onRemoveNote,
}: {
  session: DiagnosticSession;
  videoBlob: Blob | null;
  attachmentBlobs: Record<string, Blob>;
  aiConfigured: boolean;
  analysis: AnalysisProgress;
  chatBusy: boolean;
  chatStatusText: string | null;
  chatError: string | null;
  onBack: () => void;
  onRetryAi: () => void;
  onReanalyze: (additionalContext: string, files: File[]) => void;
  onRequestLiveCapture: (
    mode: "video" | "audio",
    onFile: (file: File) => void
  ) => void;
  onToggleStep: (stepNumber: number) => void;
  onSendChat: (question: string, files: File[]) => void;
  onRelinkClipBlob?: (clipId: string, file: File) => void;
  onRemoveAttachment?: (attachmentId: string) => void;
  onRemoveNote?: (noteIndex: number) => void;
}) {
  const carouselRef = useRef<HTMLDivElement | null>(null);
  const mediaRefs = useRef<Record<number, HTMLMediaElement | null>>({});
  const [clipUrls, setClipUrls] = useState<Record<string, string>>({});
  const [selectedClipIdx, setSelectedClipIdx] = useState(0);
  const [currentPosMs, setCurrentPosMs] = useState(0);
  const [activeTab, setActiveTab] = useState<number>(0);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfPreview, setPdfPreview] = useState<{
    url: string;
    blob: Blob;
    fileName: string;
  } | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [pdfDownloadedToast, setPdfDownloadedToast] = useState(false);

  const audioOnly = isAudioMimeType(session.mimeType, session.fileName);

  const mediaClips = useMemo<ReportMediaClip[]>(() => {
    const clips: ReportMediaClip[] = [
      {
        id: session.id,
        index: 0,
        label: "Original",
        source: "original",
        sourceBadge: audioOnly ? "ORIGINAL · AUDIO" : "ORIGINAL · VIDEO",
        fileName: session.fileName,
        isAudio: audioOnly,
        blob: videoBlob,
        telemetry: session.telemetry,
      },
    ];
    const seenIds = new Set<string>([session.id]);
    (session.extraAttachments ?? []).forEach((att, idx) => {
      seenIds.add(att.id);
      const isAttAudio = isAudioMimeType(att.mimeType, att.fileName);
      clips.push({
        id: att.id,
        index: clips.length,
        label: `Clip ${idx + 2}`,
        source: "extra",
        sourceBadge: isAttAudio ? "ADDED · AUDIO" : "ADDED · VIDEO",
        fileName: att.fileName,
        isAudio: isAttAudio,
        blob: attachmentBlobs[att.id] ?? null,
        telemetry: att.telemetry ?? null,
        acousticSummary: att.acousticSummary,
      });
    });
    let chatClipNum = 0;
    for (const msg of session.chatMessages) {
      for (const att of msg.attachments ?? []) {
        if (seenIds.has(att.id)) continue;
        seenIds.add(att.id);
        chatClipNum++;
        const isAttAudio = isAudioMimeType(att.mimeType, att.fileName);
        clips.push({
          id: att.id,
          index: clips.length,
          label: `Chat ${chatClipNum}`,
          source: "chat",
          sourceBadge: isAttAudio ? "CHAT · AUDIO" : "CHAT · VIDEO",
          fileName: att.fileName,
          isAudio: isAttAudio,
          blob: attachmentBlobs[att.id] ?? null,
          telemetry: att.telemetry ?? null,
          acousticSummary: att.acousticSummary,
        });
      }
    }
    return clips;
  }, [session, videoBlob, attachmentBlobs, audioOnly]);

  const hasVideoEvidence = mediaClips.some((c) => !c.isAudio);
  const supplementalSummary = formatSupplementalSummary(
    session.extraAttachments,
    session.additionalNotes
  );

  useEffect(() => {
    const urls: Record<string, string> = {};
    for (const clip of mediaClips) {
      if (clip.blob) {
        urls[clip.id] = URL.createObjectURL(clip.blob);
      }
    }
    setClipUrls(urls);
    return () => {
      Object.values(urls).forEach((u) => URL.revokeObjectURL(u));
    };
  }, [mediaClips]);

  useEffect(() => {
    setSelectedClipIdx(0);
    setCurrentPosMs(0);
    if (carouselRef.current) {
      carouselRef.current.scrollTo({ left: 0 });
    }
  }, [session.id]);

  useEffect(() => {
    const maxIdx = Math.max(0, mediaClips.length - 1);
    if (selectedClipIdx > maxIdx) {
      setSelectedClipIdx(maxIdx);
      const container = carouselRef.current;
      if (container) {
        container.scrollTo({
          left: maxIdx * container.clientWidth,
          behavior: "smooth",
        });
      }
    }
  }, [mediaClips.length, selectedClipIdx]);

  useEffect(() => {
    const url = pdfPreview?.url;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [pdfPreview?.url]);

  const safeClipIdx = Math.min(selectedClipIdx, Math.max(0, mediaClips.length - 1));
  const activeClip = mediaClips[safeClipIdx] ?? mediaClips[0];

  const pauseOtherClips = (keepIdx: number) => {
    Object.entries(mediaRefs.current).forEach(([k, el]) => {
      if (Number(k) !== keepIdx && el && !el.paused) {
        el.pause();
      }
    });
  };

  const scrollToClip = (idx: number) => {
    const clamped = Math.max(0, Math.min(idx, mediaClips.length - 1));
    setSelectedClipIdx(clamped);
    pauseOtherClips(clamped);
    const activeEl = mediaRefs.current[clamped];
    setCurrentPosMs(activeEl ? Math.round(activeEl.currentTime * 1000) : 0);
    const container = carouselRef.current;
    if (container) {
      container.scrollTo({
        left: clamped * container.clientWidth,
        behavior: "smooth",
      });
    }
  };

  const seekSeconds = (sec: number, clipIdx = 0) => {
    const clamped = Math.max(0, Math.min(clipIdx, mediaClips.length - 1));
    if (clamped !== safeClipIdx) {
      scrollToClip(clamped);
    }
    const media = mediaRefs.current[clamped];
    if (!media) return;
    media.currentTime = Math.max(0, sec);
    media.play().catch(() => {});
  };

  const activeRun =
    analysis.kind === "running" && analysis.sessionId === session.id
      ? analysis
      : null;
  const activeError =
    analysis.kind === "error" && analysis.sessionId === session.id
      ? analysis
      : null;

  const zoneLabel =
    RECORDING_ZONES.find((z) => z.id === session.context.zone)?.label ??
    session.context.zone;

  const handleOpenPdfPreview = async () => {
    if (exportingPdf) return;
    setPdfError(null);
    setExportingPdf(true);
    try {
      const { generateReportPdfBlob } = await import("@/lib/pdf/reportPdf");
      const { blob, fileName } = generateReportPdfBlob(session);
      const url = URL.createObjectURL(blob);
      setPdfDownloadedToast(false);
      setPdfPreview({ url, blob, fileName });
    } catch (err) {
      setPdfError(
        err instanceof Error ? err.message : "Could not generate PDF report."
      );
    } finally {
      setExportingPdf(false);
    }
  };

  const handleDownloadPdf = () => {
    if (!pdfPreview) return;
    const link = document.createElement("a");
    link.href = pdfPreview.url;
    link.download = pdfPreview.fileName;
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setPdfDownloadedToast(true);
    window.setTimeout(() => setPdfDownloadedToast(false), 2400);
  };

  const canNativeSharePdf = (() => {
    if (!pdfPreview || typeof navigator === "undefined" || !navigator.canShare) {
      return false;
    }
    try {
      const f = new File([pdfPreview.blob], pdfPreview.fileName, {
        type: "application/pdf",
      });
      return navigator.canShare({ files: [f] });
    } catch {
      return false;
    }
  })();

  const handleNativeSharePdf = async () => {
    if (!pdfPreview || typeof navigator === "undefined" || !navigator.share) {
      return;
    }
    try {
      const pdfFile = new File([pdfPreview.blob], pdfPreview.fileName, {
        type: "application/pdf",
      });
      await navigator.share({
        files: [pdfFile],
        title: `SonoCar Report: ${
          session.report?.headline || formatVehicleDisplayName(session.vehicle)
        }`,
        text: `SonoCar diagnostic report PDF for ${formatVehicleDisplayName(
          session.vehicle
        )}.`,
      });
    } catch (err) {
      if (err instanceof Error && err.name !== "AbortError") {
        handleDownloadPdf();
      }
    }
  };

  const handleOpenPdfTab = () => {
    if (!pdfPreview) return;
    window.open(pdfPreview.url, "_blank", "noopener,noreferrer");
  };

  const tabs = session.report
    ? [
        "Diagnosis",
        hasVideoEvidence ? "Audio & Video" : "Audio Analysis",
        "Troubleshoot",
        "Ask AI",
      ]
    : ["Acoustic Telemetry"];
  const safeTab = Math.min(activeTab, tabs.length - 1);

  return (
    <div className="min-h-[100dvh] bg-[#06090F] pb-12">
      <div className="mx-auto max-w-lg px-4 pt-3">
        <header className="mb-4 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#1E2B3E] bg-[#0E141F] text-[#F8FAFC]"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold text-[#F8FAFC]">
                {formatVehicleDisplayName(session.vehicle)}
              </h1>
              <p className="truncate text-xs text-[#00E5FF]">{zoneLabel}</p>
            </div>
          </div>

          {(session.report || session.telemetry) && (
            <button
              type="button"
              disabled={exportingPdf}
              onClick={handleOpenPdfPreview}
              aria-label="Preview and share diagnostic report PDF"
              className="flex h-9 items-center gap-1.5 rounded-full border border-[#1E2B3E] bg-[#151E2E]/80 px-3 text-xs font-semibold text-[#00E5FF] hover:border-[#00E5FF]/50 disabled:opacity-60"
            >
              {exportingPdf ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>PDF...</span>
                </>
              ) : (
                <>
                  <Share2 className="h-3.5 w-3.5" />
                  <span>Share PDF</span>
                </>
              )}
            </button>
          )}
        </header>

        {pdfError && (
          <div className="mb-3 flex items-center justify-between gap-2 rounded-2xl border border-[#F43F5E]/50 bg-[#F43F5E]/15 px-3.5 py-2.5 text-xs text-[#FDA4AF]">
            <span>{pdfError}</span>
            <button
              type="button"
              aria-label="Dismiss PDF error"
              onClick={() => setPdfError(null)}
              className="shrink-0 text-[#FDA4AF] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {activeRun ? (
          <AnalysisPipelineCard run={activeRun} audioOnly={audioOnly} />
        ) : (
          <div className="space-y-3.5">
            {activeError && (
              <div className="rounded-2xl border border-[#F43F5E]/50 bg-[#F43F5E]/15 p-4">
                <div className="flex items-center gap-2 text-sm font-bold text-[#FDA4AF]">
                  <AlertTriangle className="h-4 w-4 text-[#F43F5E]" />
                  AI Diagnosis Interrupted
                </div>
                <p className="mt-1.5 text-xs text-[#F8FAFC]">
                  {activeError.message}
                </p>
                <button
                  type="button"
                  onClick={onRetryAi}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-[#F43F5E] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#F43F5E]/20"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Retry AI Diagnosis
                </button>
              </div>
            )}

            {/* Urgency Header Banner */}
            {session.report && (
              <div className="glass-card rounded-[20px] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold ${urgencyBadgeClasses(
                      session.report.urgency_level
                    )}`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${urgencyDotClass(
                        session.report.urgency_level
                      )}`}
                    />
                    {URGENCY_LABELS[session.report.urgency_level]}
                  </span>
                  {session.report.pinpointed_source_area && (
                    <span className="text-xs font-semibold text-[#00E5FF]">
                      {session.report.pinpointed_source_area}
                    </span>
                  )}
                </div>
                <h2 className="mt-2.5 text-xl font-bold text-[#F8FAFC]">
                  {session.report.headline}
                </h2>
                {session.report.driveability_verdict && (
                  <p className="mt-1.5 text-sm leading-relaxed text-[#94A3B8]">
                    {session.report.driveability_verdict}
                  </p>
                )}
              </div>
            )}

            {/* Refine / Add More Evidence */}
            {session.report && aiConfigured && (
              <RefineDiagnosisCard
                session={session}
                onReanalyze={onReanalyze}
                onRequestLiveCapture={onRequestLiveCapture}
                onRemoveAttachment={onRemoveAttachment}
                onRemoveNote={onRemoveNote}
              />
            )}

            {/* Prompt to re-analyze cleanly after removing clips or notes */}
            {session.needsReanalyze && session.report && aiConfigured && (
              <div className="glass-card-accent flex flex-wrap items-center justify-between gap-3 rounded-[18px] p-3.5">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-[#00E5FF]">
                    Evidence removed — Re-Analyze Now
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#94A3B8]">
                    Re-analyze to refresh all tabs without the removed item(s).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onReanalyze("", [])}
                  className="cyan-gradient-btn inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Re-Analyze Now
                </button>
              </div>
            )}

            {/* Segmented Pill Tabs */}
            {tabs.length > 1 && (
              <div className="grid grid-cols-4 gap-1 rounded-2xl border border-[#1E2B3E] bg-[#0E141F] p-1">
                {tabs.map((title, idx) => {
                  const selected = safeTab === idx;
                  return (
                    <button
                      key={title}
                      type="button"
                      onClick={() => setActiveTab(idx)}
                      className={`truncate rounded-xl px-1.5 py-2 text-xs transition ${
                        selected
                          ? "cyan-gradient-btn font-bold"
                          : "font-medium text-[#94A3B8] hover:text-white"
                      }`}
                    >
                      {title}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Scrollable Media Clips Carousel at the top of each tab */}
            <MediaClipsCarousel
              mediaClips={mediaClips}
              clipUrls={clipUrls}
              selectedClipIdx={safeClipIdx}
              carouselRef={carouselRef}
              onRegisterMediaRef={(idx, el) => {
                mediaRefs.current[idx] = el;
              }}
              onSelectClip={scrollToClip}
              onScrollSettled={(idx) => {
                if (idx !== safeClipIdx) {
                  setSelectedClipIdx(idx);
                  pauseOtherClips(idx);
                  const activeEl = mediaRefs.current[idx];
                  setCurrentPosMs(
                    activeEl ? Math.round(activeEl.currentTime * 1000) : 0
                  );
                }
              }}
              onTimeUpdateMs={(idx, ms) => {
                if (idx === safeClipIdx) {
                  setCurrentPosMs(ms);
                }
              }}
              onRelinkClipBlob={onRelinkClipBlob}
              onRemoveAttachment={onRemoveAttachment}
            />

            {/* AI Timeline Chips */}
            {session.report && session.report.timeline_moments.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <span className="h-3 w-[3px] rounded-full bg-[#00E5FF]" />
                  <span className="text-[10.5px] font-bold tracking-[0.1em] text-[#94A3B8]">
                    KEY MOMENTS · TAP TO JUMP
                  </span>
                </div>
                <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
                  {session.report.timeline_moments.map((m, idx) => {
                    const targetClip = resolveMomentClipIndex(m, mediaClips);
                    const clipPrefix =
                      mediaClips.length > 1
                        ? `C${targetClip + 1} · `
                        : "";
                    return (
                      <button
                        key={`${m.timestamp_sec}-${targetClip}-${idx}`}
                        type="button"
                        onClick={() => seekSeconds(m.timestamp_sec, targetClip)}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#00E5FF]/45 bg-[#151E2E] px-3 py-1.5 text-xs font-semibold text-[#F8FAFC] hover:border-[#00E5FF]"
                      >
                        <Play className="h-3 w-3 fill-[#00E5FF] text-[#00E5FF]" />
                        {clipPrefix}
                        {formatSeconds(m.timestamp_sec)} · {m.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Tab Content */}
            {!session.report ? (
              <>
                <div className="glass-card-accent rounded-2xl p-4">
                  <div className="flex items-center gap-2">
                    <span className="h-3 w-[3px] rounded-full bg-[#00E5FF]" />
                    <span className="text-[10.5px] font-bold tracking-[0.1em] text-[#94A3B8]">
                      ACOUSTIC-ONLY MODE
                    </span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-[#F8FAFC]">
                    {aiConfigured
                      ? audioOnly
                        ? "Run Gemini AI diagnosis to inspect this audio recording alongside its FFT spectrum and pinpoint the failing component."
                        : "Run Gemini AI diagnosis to inspect video frames alongside this audio spectrum and pinpoint the failing component."
                      : "Hosted AI is unavailable because GEMINI_API_KEY is not configured on the server."}
                  </p>
                  {aiConfigured && (
                    <button
                      type="button"
                      onClick={onRetryAi}
                      className="cyan-gradient-btn mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold"
                    >
                      <Sparkles className="h-4 w-4" />
                      {audioOnly
                        ? "Run AI Audio Diagnosis"
                        : "Run AI Video + Audio Diagnosis"}
                    </button>
                  )}
                </div>

                {session.telemetry && (
                  <AcousticTabContent
                    telemetry={session.telemetry}
                    report={null}
                    currentPosMs={currentPosMs}
                    onSeekSeconds={seekSeconds}
                  />
                )}
              </>
            ) : (
              <>
                {safeTab === 0 && (
                  <div className="space-y-3">
                    {supplementalSummary && (
                      <div className="flex items-center gap-2 rounded-2xl border border-[#00E5FF]/35 bg-[#00E5FF]/10 px-3.5 py-2 text-xs font-medium text-[#00E5FF]">
                        <Sparkles className="h-3.5 w-3.5 shrink-0" />
                        <span>Updated with {supplementalSummary}</span>
                      </div>
                    )}
                    {session.report.probable_causes.map((cause, idx) => (
                      <div
                        key={`${cause.name}-${idx}`}
                        className="glass-card rounded-[18px] p-4"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="text-[10.5px] font-bold tracking-[0.08em] text-[#00E5FF] uppercase">
                              {cause.system}
                            </p>
                            <h3 className="mt-0.5 text-base font-bold text-[#F8FAFC]">
                              {cause.name}
                            </h3>
                          </div>
                          <span className="shrink-0 rounded-lg border border-[#00E5FF]/35 bg-[#00E5FF]/15 px-2.5 py-1 text-sm font-bold text-[#00E5FF]">
                            {Math.min(100, Math.max(0, cause.likelihood_percent))}%
                          </span>
                        </div>

                        <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#151E2E]">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#00E5FF] to-[#38BDF8]"
                            style={{
                              width: `${Math.min(
                                100,
                                Math.max(0, cause.likelihood_percent)
                              )}%`,
                            }}
                          />
                        </div>

                        <p className="mt-3 text-sm leading-relaxed text-[#F8FAFC]">
                          {cause.explanation}
                        </p>

                        {cause.audio_evidence && (
                          <div className="mt-2.5 rounded-xl border border-[#1E2B3E] bg-[#151E2E]/60 p-2.5">
                            <p className="text-[10px] font-bold tracking-wider text-[#00E5FF]">
                              AUDIO EVIDENCE
                            </p>
                            <p className="mt-0.5 text-xs text-[#94A3B8]">
                              {cause.audio_evidence}
                            </p>
                          </div>
                        )}

                        {cause.visual_evidence &&
                          hasVideoEvidence &&
                          !cause.visual_evidence
                            .toLowerCase()
                            .startsWith("n/a") && (
                            <div className="mt-2 rounded-xl border border-[#1E2B3E] bg-[#151E2E]/60 p-2.5">
                              <p className="text-[10px] font-bold tracking-wider text-[#38BDF8]">
                                VIDEO EVIDENCE
                              </p>
                              <p className="mt-0.5 text-xs text-[#94A3B8]">
                                {cause.visual_evidence}
                              </p>
                            </div>
                          )}

                        <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl border border-[#1E2B3E] bg-[#151E2E]/75 px-3 py-2 text-xs">
                          <div>
                            <p className="text-[11px] text-[#64748B]">DIY Parts</p>
                            <p className="font-semibold text-[#F8FAFC]">
                              {cause.diy_cost_range || "Varies"}
                            </p>
                          </div>
                          <div>
                            <p className="text-[11px] text-[#64748B]">Shop Est.</p>
                            <p className="font-semibold text-[#F8FAFC]">
                              {cause.shop_cost_range || "Varies"}
                            </p>
                          </div>
                          <div>
                            <p className="text-[11px] text-[#64748B]">
                              Difficulty
                            </p>
                            <p className="font-semibold text-[#F8FAFC]">
                              {cause.difficulty || "Moderate"}
                            </p>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {safeTab === 1 &&
                  (() => {
                    const clipTelemetry =
                      activeClip?.telemetry ?? session.telemetry;
                    const telemetryClipIdx = activeClip?.telemetry
                      ? safeClipIdx
                      : 0;
                    const telemetryLabel =
                      mediaClips.length > 1
                        ? activeClip?.telemetry
                          ? `Acoustic Telemetry · ${activeClip.label} (${activeClip.fileName})`
                          : `Acoustic Telemetry · Original (${session.fileName})`
                        : undefined;
                    return clipTelemetry ? (
                      <AcousticTabContent
                        telemetry={clipTelemetry}
                        telemetryLabel={telemetryLabel}
                        report={session.report}
                        currentPosMs={
                          telemetryClipIdx === safeClipIdx ? currentPosMs : 0
                        }
                        onSeekSeconds={(sec) =>
                          seekSeconds(sec, telemetryClipIdx)
                        }
                      />
                    ) : (
                      <AiAudioVisualCards report={session.report} />
                    );
                  })()}

                {safeTab === 2 && (
                  <div className="space-y-3">
                    {session.report.troubleshooting_steps.map((step) => {
                      const checked = session.checkedSteps.includes(
                        step.step_number
                      );
                      return (
                        <div
                          key={step.step_number}
                          className={`glass-card rounded-[18px] p-4 transition ${
                            checked ? "border-[#10B981]/55" : ""
                          }`}
                        >
                          <label className="flex cursor-pointer items-start gap-3">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => onToggleStep(step.step_number)}
                              className="mt-1 h-4 w-4 shrink-0 rounded"
                            />
                            <div className="min-w-0 flex-1">
                              <p
                                className={`text-[10.5px] font-bold tracking-wider ${
                                  checked ? "text-[#10B981]" : "text-[#00E5FF]"
                                }`}
                              >
                                STEP {step.step_number}
                              </p>
                              <h3 className="text-base font-bold text-[#F8FAFC]">
                                {step.title}
                              </h3>
                            </div>
                          </label>

                          <p className="mt-2.5 text-sm leading-relaxed text-[#F8FAFC]">
                            {step.instructions}
                          </p>

                          {step.safety_note && (
                            <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-[#FBBF24]/35 bg-[#FBBF24]/10 p-2.5 text-xs text-[#FBBF24]">
                              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                              <span>{step.safety_note}</span>
                            </div>
                          )}

                          {step.if_confirmed && (
                            <div className="mt-2 rounded-xl border border-[#1E2B3E] bg-[#151E2E]/60 p-2.5">
                              <p className="text-[10px] font-bold tracking-wider text-[#10B981]">
                                IF CONFIRMED
                              </p>
                              <p className="mt-0.5 text-xs text-[#94A3B8]">
                                {step.if_confirmed}
                              </p>
                            </div>
                          )}

                          {step.if_ruled_out && (
                            <div className="mt-2 rounded-xl border border-[#1E2B3E] bg-[#151E2E]/60 p-2.5">
                              <p className="text-[10px] font-bold tracking-wider text-[#00E5FF]">
                                IF RULED OUT
                              </p>
                              <p className="mt-0.5 text-xs text-[#94A3B8]">
                                {step.if_ruled_out}
                              </p>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {safeTab === 3 && (
                  <AskMechanicTab
                    session={session}
                    hasVideoEvidence={hasVideoEvidence}
                    totalClipCount={mediaClips.length}
                    supplementalSummary={supplementalSummary}
                    chatBusy={chatBusy}
                    chatStatusText={chatStatusText}
                    chatError={chatError}
                    aiConfigured={aiConfigured}
                    onSendChat={onSendChat}
                    onRequestLiveCapture={onRequestLiveCapture}
                  />
                )}
              </>
            )}
          </div>
        )}
      </div>

      {pdfPreview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Diagnostic Report PDF Preview"
          className="fixed inset-0 z-50 flex flex-col bg-[#06090F]/95 backdrop-blur-md"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E2B3E] bg-[#0B111C] px-4 py-3">
            <div className="flex min-w-0 items-center gap-2">
              <FileText className="h-4 w-4 shrink-0 text-[#00E5FF]" />
              <span className="truncate text-xs font-semibold text-[#F8FAFC]">
                {pdfPreview.fileName}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadPdf}
                className="cyan-gradient-btn inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold"
              >
                {pdfDownloadedToast ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    <span>Saved</span>
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" />
                    <span>Download PDF</span>
                  </>
                )}
              </button>
              {canNativeSharePdf && (
                <button
                  type="button"
                  onClick={handleNativeSharePdf}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#1E2B3E] bg-[#151E2E] px-3 py-1.5 text-xs font-semibold text-[#F8FAFC] hover:border-[#00E5FF]/50"
                >
                  <Share2 className="h-3.5 w-3.5 text-[#00E5FF]" />
                  <span>Share</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleOpenPdfTab}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#1E2B3E] bg-[#151E2E] px-3 py-1.5 text-xs font-semibold text-[#F8FAFC] hover:border-[#00E5FF]/50"
              >
                <ExternalLink className="h-3.5 w-3.5 text-[#38BDF8]" />
                <span>Open in Tab</span>
              </button>
              <button
                type="button"
                aria-label="Close PDF preview"
                onClick={() => setPdfPreview(null)}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[#1E2B3E] bg-[#151E2E] text-[#94A3B8] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
          <div className="min-h-0 flex-1 p-2 sm:p-4">
            <iframe
              src={pdfPreview.url}
              title={pdfPreview.fileName}
              className="h-full w-full rounded-xl border border-[#1E2B3E] bg-[#06090F]"
            />
          </div>
        </div>
      )}
    </div>
  );
}

function AnalysisPipelineCard({
  run,
  audioOnly,
}: {
  run: Extract<AnalysisProgress, { kind: "running" }>;
  audioOnly: boolean;
}) {
  const mode: AnalysisMode = run.mode ?? (audioOnly ? "audio" : "video");
  const title =
    mode === "reanalyze_video" ||
    mode === "reanalyze_audio" ||
    mode === "reanalyze_context"
      ? "Refining Diagnosis"
      : mode === "audio"
        ? "Analyzing Audio Recording"
        : "Analyzing Vehicle Clip";

  const stages =
    mode === "reanalyze_context"
      ? [
          { idx: 1, label: "Preparing vehicle context & service manuals" },
          { idx: 4, label: "Refining diagnosis & repair steps" },
        ]
      : mode === "reanalyze_video"
        ? [
            { idx: 1, label: "Extracting audio track & FFT spectrum" },
            { idx: 2, label: "Uploading additional video & audio to Gemini" },
            { idx: 3, label: "Processing video frames & audio" },
            { idx: 4, label: "Refining diagnosis & repair steps" },
          ]
        : mode === "reanalyze_audio"
          ? [
              { idx: 1, label: "Decoding audio & computing FFT spectrum" },
              { idx: 2, label: "Uploading additional audio to Gemini" },
              { idx: 3, label: "Processing audio track" },
              { idx: 4, label: "Refining diagnosis & repair steps" },
            ]
          : mode === "audio"
            ? [
                { idx: 1, label: "Decoding audio & computing FFT spectrum" },
                { idx: 2, label: "Uploading audio to Gemini" },
                { idx: 3, label: "Processing audio track" },
                { idx: 4, label: "Pinpointing car noise & repair steps" },
              ]
            : [
                { idx: 1, label: "Extracting audio track & FFT spectrum" },
                { idx: 2, label: "Uploading video & audio to Gemini" },
                { idx: 3, label: "Processing video frames & audio" },
                { idx: 4, label: "Pinpointing car noise & repair steps" },
              ];

  return (
    <div className="glass-card-accent mt-8 rounded-3xl p-6">
      <div className="flex items-center gap-3.5">
        <div className="h-8 w-8 animate-spin rounded-full border-3 border-[#00E5FF]/25 border-t-[#00E5FF]" />
        <div>
          <h2 className="text-lg font-bold text-[#F8FAFC]">{title}</h2>
          <p className="text-xs text-[#00E5FF]">{run.message}</p>
        </div>
      </div>

      {typeof run.uploadPercent === "number" && run.stepIndex === 2 && (
        <div className="mt-4">
          <div className="h-2 w-full overflow-hidden rounded-full bg-[#151E2E]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#00E5FF] to-[#38BDF8] transition-all duration-150"
              style={{ width: `${run.uploadPercent}%` }}
            />
          </div>
          <p className="mt-1 text-right text-[11px] font-semibold text-[#00E5FF]">
            {run.uploadPercent}%
          </p>
        </div>
      )}

      <div className="mt-5 space-y-3">
        {stages.map((s) => {
          const done = run.stepIndex > s.idx;
          const active = run.stepIndex === s.idx;
          return (
            <div key={s.idx} className="flex items-center gap-2.5 text-sm">
              {done ? (
                <CheckCircle2 className="h-5 w-5 shrink-0 text-[#10B981]" />
              ) : (
                <Circle
                  className={`h-5 w-5 shrink-0 ${
                    active ? "text-[#00E5FF]" : "text-[#64748B]"
                  }`}
                />
              )}
              <span
                className={
                  done || active
                    ? active
                      ? "font-semibold text-[#F8FAFC]"
                      : "text-[#F8FAFC]"
                    : "text-[#64748B]"
                }
              >
                {s.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MediaClipsCarousel({
  mediaClips,
  clipUrls,
  selectedClipIdx,
  carouselRef,
  onRegisterMediaRef,
  onSelectClip,
  onScrollSettled,
  onTimeUpdateMs,
  onRelinkClipBlob,
  onRemoveAttachment,
}: {
  mediaClips: ReportMediaClip[];
  clipUrls: Record<string, string>;
  selectedClipIdx: number;
  carouselRef: React.RefObject<HTMLDivElement | null>;
  onRegisterMediaRef: (idx: number, el: HTMLMediaElement | null) => void;
  onSelectClip: (idx: number) => void;
  onScrollSettled: (idx: number) => void;
  onTimeUpdateMs: (idx: number, ms: number) => void;
  onRelinkClipBlob?: (clipId: string, file: File) => void;
  onRemoveAttachment?: (attachmentId: string) => void;
}) {
  const scrollTimerRef = useRef<number | null>(null);
  const relinkInputRef = useRef<HTMLInputElement | null>(null);
  const relinkTargetIdRef = useRef<string | null>(null);

  return (
    <div className="space-y-2">
      <input
        ref={relinkInputRef}
        type="file"
        accept="video/*,audio/*,.m4a,.mp3,.wav,.ogg,.flac,.aac"
        className="hidden"
        onChange={(e) => {
          const picked = e.target.files?.[0];
          const targetId = relinkTargetIdRef.current;
          e.target.value = "";
          relinkTargetIdRef.current = null;
          if (picked && targetId && onRelinkClipBlob) {
            onRelinkClipBlob(targetId, picked);
          }
        }}
      />
      {mediaClips.length > 1 && (
        <div className="flex items-center justify-between gap-2">
          <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5">
            {mediaClips.map((clip, idx) => {
              const selected = idx === selectedClipIdx;
              return (
                <button
                  key={clip.id}
                  type="button"
                  onClick={() => onSelectClip(idx)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                    selected
                      ? "border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]"
                      : "border-[#1E2B3E] bg-[#0E141F] text-[#94A3B8] hover:text-white"
                  }`}
                >
                  {clip.isAudio ? (
                    <Mic className="h-3 w-3" />
                  ) : (
                    <Video className="h-3 w-3" />
                  )}
                  <span>{clip.label}</span>
                </button>
              );
            })}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              aria-label="Previous recording"
              disabled={selectedClipIdx <= 0}
              onClick={() => onSelectClip(selectedClipIdx - 1)}
              className="flex h-7 w-7 items-center justify-center rounded-full border border-[#1E2B3E] bg-[#0E141F] text-[#94A3B8] hover:border-[#00E5FF]/50 hover:text-white disabled:opacity-35"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label="Next recording"
              disabled={selectedClipIdx >= mediaClips.length - 1}
              onClick={() => onSelectClip(selectedClipIdx + 1)}
              className="flex h-7 w-7 items-center justify-center rounded-full border border-[#1E2B3E] bg-[#0E141F] text-[#94A3B8] hover:border-[#00E5FF]/50 hover:text-white disabled:opacity-35"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      <div
        ref={carouselRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (scrollTimerRef.current !== null) {
            window.clearTimeout(scrollTimerRef.current);
          }
          scrollTimerRef.current = window.setTimeout(() => {
            if (el.clientWidth > 0) {
              const nextIdx = Math.round(el.scrollLeft / el.clientWidth);
              onScrollSettled(
                Math.max(0, Math.min(nextIdx, mediaClips.length - 1))
              );
            }
          }, 90);
        }}
        className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto rounded-[18px]"
      >
        {mediaClips.map((clip, idx) => {
          const url = clipUrls[clip.id] ?? null;
          return (
            <div key={clip.id} className="w-full shrink-0 snap-center">
              {clip.isAudio ? (
                <div className="glass-card rounded-[18px] p-4">
                  <div className="mb-3 flex items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#00E5FF]/40 bg-[#00E5FF]/12 text-[#00E5FF]">
                      <Mic className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[10.5px] font-bold tracking-[0.1em] text-[#00E5FF]">
                          {clip.sourceBadge}
                        </p>
                        <div className="flex items-center gap-2">
                          {mediaClips.length > 1 && (
                            <span className="text-[10.5px] font-semibold text-[#64748B]">
                              {idx + 1} / {mediaClips.length}
                            </span>
                          )}
                          {clip.source !== "original" && onRemoveAttachment && (
                            <button
                              type="button"
                              aria-label={`Remove ${clip.fileName}`}
                              onClick={() => onRemoveAttachment(clip.id)}
                              className="rounded-lg p-1 text-[#64748B] transition hover:bg-[#F43F5E]/15 hover:text-[#F43F5E]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="truncate text-xs font-medium text-[#94A3B8]">
                        {clip.fileName}
                      </p>
                    </div>
                  </div>
                  {url ? (
                    <audio
                      ref={(el) => onRegisterMediaRef(idx, el)}
                      src={url}
                      controls
                      onTimeUpdate={(e) =>
                        onTimeUpdateMs(
                          idx,
                          Math.round(e.currentTarget.currentTime * 1000)
                        )
                      }
                      className="w-full"
                    />
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1E2B3E] bg-[#0E141F]/80 px-3 py-2.5">
                      <p className="text-xs text-[#94A3B8]">
                        Audio clip unavailable in browser storage
                      </p>
                      {onRelinkClipBlob && (
                        <button
                          type="button"
                          onClick={() => {
                            relinkTargetIdRef.current = clip.id;
                            relinkInputRef.current?.click();
                          }}
                          className="rounded-lg border border-[#00E5FF]/50 bg-[#00E5FF]/12 px-2.5 py-1 text-[11px] font-semibold text-[#00E5FF] hover:bg-[#00E5FF]/20"
                        >
                          Re-attach file to play
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="overflow-hidden rounded-[18px] border border-[#1E2B3E] bg-[#0E141F]">
                  <div className="flex items-center justify-between gap-2 border-b border-[#1E2B3E]/70 px-3.5 py-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <Video className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" />
                      <span className="shrink-0 text-[10px] font-bold tracking-[0.08em] text-[#38BDF8]">
                        {clip.sourceBadge}
                      </span>
                      <span className="truncate text-xs text-[#94A3B8]">
                        {clip.fileName}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {mediaClips.length > 1 && (
                        <span className="shrink-0 text-[10.5px] font-semibold text-[#64748B]">
                          {idx + 1} / {mediaClips.length}
                        </span>
                      )}
                      {clip.source !== "original" && onRemoveAttachment && (
                        <button
                          type="button"
                          aria-label={`Remove ${clip.fileName}`}
                          onClick={() => onRemoveAttachment(clip.id)}
                          className="rounded-lg p-1 text-[#64748B] transition hover:bg-[#F43F5E]/15 hover:text-[#F43F5E]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  {url ? (
                    <video
                      ref={(el) => onRegisterMediaRef(idx, el)}
                      src={url}
                      controls
                      playsInline
                      onTimeUpdate={(e) =>
                        onTimeUpdateMs(
                          idx,
                          Math.round(e.currentTarget.currentTime * 1000)
                        )
                      }
                      className="aspect-video w-full bg-black object-contain"
                    />
                  ) : (
                    <div className="flex aspect-video w-full flex-col items-center justify-center gap-2.5 px-4 text-center">
                      <p className="text-sm text-[#94A3B8]">
                        Video clip unavailable in browser storage
                      </p>
                      {onRelinkClipBlob && (
                        <button
                          type="button"
                          onClick={() => {
                            relinkTargetIdRef.current = clip.id;
                            relinkInputRef.current?.click();
                          }}
                          className="rounded-xl border border-[#00E5FF]/50 bg-[#00E5FF]/12 px-3 py-1.5 text-xs font-semibold text-[#00E5FF] hover:bg-[#00E5FF]/20"
                        >
                          Re-attach file to play
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {mediaClips.length > 1 && (
        <div className="flex items-center justify-center gap-1.5 pt-0.5">
          {mediaClips.map((clip, idx) => (
            <button
              key={clip.id}
              type="button"
              aria-label={`View ${clip.label}`}
              onClick={() => onSelectClip(idx)}
              className={`h-1.5 rounded-full transition-all ${
                idx === selectedClipIdx
                  ? "w-5 bg-[#00E5FF]"
                  : "w-1.5 bg-[#1E2B3E] hover:bg-[#64748B]"
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function AcousticTabContent({
  telemetry,
  telemetryLabel,
  report,
  currentPosMs,
  onSeekSeconds,
}: {
  telemetry: AcousticTelemetry;
  telemetryLabel?: string;
  report: DiagnosticReport | null;
  currentPosMs: number;
  onSeekSeconds: (sec: number) => void;
}) {
  return (
    <div className="space-y-3">
      {telemetryLabel && (
        <div className="flex items-center gap-2 rounded-xl border border-[#1E2B3E] bg-[#0E141F] px-3 py-2 text-[11px] font-semibold text-[#94A3B8]">
          <AudioWaveform className="h-3.5 w-3.5 shrink-0 text-[#00E5FF]" />
          <span className="truncate">{telemetryLabel}</span>
        </div>
      )}
      {(telemetry.windFilterApplied || telemetry.windClippingDetected) && (
        <div className="flex flex-wrap gap-2">
          {telemetry.windFilterApplied && (
            <span className="inline-flex items-center rounded-full border border-[#00E5FF]/45 bg-[#00E5FF]/15 px-2.5 py-1 text-[11px] font-bold text-[#00E5FF]">
              Road / Wind Filter Applied
            </span>
          )}
          {telemetry.windClippingDetected && (
            <span className="inline-flex items-center rounded-full border border-[#FBBF24]/45 bg-[#FBBF24]/15 px-2.5 py-1 text-[11px] font-bold text-[#FBBF24]">
              Wind Clipping Detected
            </span>
          )}
        </div>
      )}
      <WaveformTimeline
        envelope={telemetry.waveformEnvelope}
        peakEvents={telemetry.peakEvents}
        durationMs={telemetry.durationMs}
        currentPositionMs={currentPosMs}
        onSeekSeconds={onSeekSeconds}
      />

      <SpectrumChart
        bands={telemetry.spectrumBands}
        dominantFreqHz={telemetry.dominantFrequencyHz}
        lowRatio={telemetry.lowBandRatio}
        midRatio={telemetry.midBandRatio}
        highRatio={telemetry.highBandRatio}
      />

      <div className="grid grid-cols-2 gap-2.5">
        <div className="glass-card rounded-2xl p-3">
          <p className="text-xs text-[#64748B]">Dominant Pitch</p>
          <p className="mt-0.5 text-base font-bold text-[#F8FAFC]">
            {Math.round(telemetry.dominantFrequencyHz)} Hz
          </p>
          <p className="mt-0.5 text-xs font-medium text-[#00E5FF]">
            {telemetry.secondaryPeakHz !== null
              ? `2nd: ${Math.round(telemetry.secondaryPeakHz)} Hz`
              : `Centroid: ${Math.round(telemetry.spectralCentroidHz)} Hz`}
          </p>
        </div>

        <div className="glass-card rounded-2xl p-3">
          <p className="text-xs text-[#64748B]">Cadence</p>
          <p className="mt-0.5 text-base font-bold text-[#F8FAFC]">
            {telemetry.isRhythmic && telemetry.estimatedPulseHz !== null
              ? `${telemetry.estimatedPulseHz} Hz`
              : "Continuous"}
          </p>
          <p className="mt-0.5 text-xs font-medium text-[#00E5FF]">
            {telemetry.isRhythmic && telemetry.estimatedBpm !== null
              ? `~${Math.round(telemetry.estimatedBpm)} pulses/min`
              : `Peak ${Math.round(telemetry.peakDbFs)} dBFS`}
          </p>
        </div>
      </div>

      {report ? (
        <AiAudioVisualCards report={report} />
      ) : (
        telemetry.localAcousticHints.length > 0 && (
          <div className="glass-card rounded-2xl p-4">
            <div className="mb-2 flex items-center gap-2">
              <span className="h-3 w-[3px] rounded-full bg-[#00E5FF]" />
              <span className="text-[10.5px] font-bold tracking-[0.1em] text-[#94A3B8]">
                ON-DEVICE ACOUSTIC OBSERVATIONS
              </span>
            </div>
            <ul className="space-y-1.5 text-xs leading-relaxed text-[#F8FAFC]">
              {telemetry.localAcousticHints.map((hint, i) => (
                <li key={i}>• {hint}</li>
              ))}
            </ul>
          </div>
        )
      )}
    </div>
  );
}

function AiAudioVisualCards({ report }: { report: DiagnosticReport }) {
  return (
    <div className="space-y-3">
      <div className="glass-card rounded-2xl p-4">
        <div className="flex items-center gap-2 text-[10.5px] font-bold tracking-[0.1em] text-[#00E5FF]">
          <AudioWaveform className="h-4 w-4" />
          AI AUDIO ANALYSIS
        </div>
        <p className="mt-2 text-sm leading-relaxed text-[#F8FAFC]">
          {report.audio_summary}
        </p>
        {report.audio_characteristics.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {report.audio_characteristics.map((tag, i) => (
              <span
                key={i}
                className="rounded-lg border border-[#1E2B3E] bg-[#151E2E] px-2.5 py-1 text-xs text-[#94A3B8]"
              >
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="glass-card rounded-2xl p-4">
        <div className="flex items-center gap-2 text-[10.5px] font-bold tracking-[0.1em] text-[#38BDF8]">
          <Video className="h-4 w-4" />
          AI VIDEO FRAME INSPECTION
        </div>
        <p className="mt-2 text-sm leading-relaxed text-[#F8FAFC]">
          {report.visual_summary}
        </p>
        {report.visual_observations.length > 0 && (
          <ul className="mt-2 space-y-1 text-xs text-[#94A3B8]">
            {report.visual_observations.map((obs, i) => (
              <li key={i}>• {obs}</li>
            ))}
          </ul>
        )}
      </div>

      {report.follow_up_recording_tips.length > 0 && (
        <div className="glass-card rounded-2xl p-4">
          <div className="mb-2 flex items-center gap-2">
            <span className="h-3 w-[3px] rounded-full bg-[#00E5FF]" />
            <span className="text-[10.5px] font-bold tracking-[0.1em] text-[#94A3B8]">
              NEXT CLIP TO FILM FOR MORE CERTAINTY
            </span>
          </div>
          <ul className="space-y-1 text-xs text-[#94A3B8]">
            {report.follow_up_recording_tips.map((tip, i) => (
              <li key={i}>• {tip}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function RefineDiagnosisCard({
  session,
  onReanalyze,
  onRequestLiveCapture,
  onRemoveAttachment,
  onRemoveNote,
}: {
  session: DiagnosticSession;
  onReanalyze: (additionalContext: string, files: File[]) => void;
  onRequestLiveCapture: (
    mode: "video" | "audio",
    onFile: (file: File) => void
  ) => void;
  onRemoveAttachment?: (attachmentId: string) => void;
  onRemoveNote?: (noteIndex: number) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [extraNotes, setExtraNotes] = useState("");
  const [queuedFiles, setQueuedFiles] = useState<File[]>([]);
  const pickerRef = useRef<HTMLInputElement | null>(null);

  const summaryText = formatSupplementalSummary(
    session.extraAttachments,
    session.additionalNotes
  );

  const handleSubmit = () => {
    if (!extraNotes.trim() && queuedFiles.length === 0 && !session.needsReanalyze) {
      return;
    }
    onReanalyze(extraNotes.trim(), queuedFiles);
    setExtraNotes("");
    setQueuedFiles([]);
    setExpanded(false);
  };

  return (
    <div className="glass-card rounded-[18px] p-3.5">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 text-left"
      >
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#00E5FF]/35 bg-[#00E5FF]/12 text-[#00E5FF]">
            <Plus className="h-4 w-4" />
          </span>
          <div>
            <p className="text-xs font-bold text-[#F8FAFC]">
              Add Video, Audio, or Context &amp; Re-Analyze
            </p>
            <p className="text-[11px] text-[#94A3B8]">
              {summaryText
                ? `${summaryText} · Tap to add or remove`
                : "Upload another angle, cold-start audio, or test results"}
            </p>
          </div>
        </div>
        {expanded ? (
          <ChevronUp className="h-4 w-4 shrink-0 text-[#94A3B8]" />
        ) : (
          <ChevronDown className="h-4 w-4 shrink-0 text-[#94A3B8]" />
        )}
      </button>

      {expanded && (
        <div className="mt-3 space-y-2.5 border-t border-[#1E2B3E] pt-3">
          {(session.extraAttachments?.length ?? 0) > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {session.extraAttachments?.map((att) => (
                <span
                  key={att.id}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#1E2B3E] bg-[#151E2E] px-2.5 py-0.5 text-[10.5px] text-[#94A3B8]"
                >
                  {isAudioMimeType(att.mimeType, att.fileName) ? (
                    <Mic className="h-3 w-3 text-[#00E5FF]" />
                  ) : (
                    <Video className="h-3 w-3 text-[#38BDF8]" />
                  )}
                  <span className="max-w-[140px] truncate">{att.fileName}</span>
                  {onRemoveAttachment && (
                    <button
                      type="button"
                      aria-label={`Remove ${att.fileName}`}
                      onClick={() => onRemoveAttachment(att.id)}
                      className="text-[#64748B] transition hover:text-[#F43F5E]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>
          )}

          {(session.additionalNotes?.length ?? 0) > 0 && (
            <div className="space-y-1">
              {session.additionalNotes?.map((note, idx) => (
                <div
                  key={`${idx}-${note.slice(0, 16)}`}
                  className="flex items-start justify-between gap-2 rounded-xl border border-[#1E2B3E] bg-[#151E2E]/60 px-2.5 py-1.5 text-[11px] text-[#94A3B8]"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-semibold text-[#00E5FF]">
                      Note {idx + 1}:{" "}
                    </span>
                    {note}
                  </div>
                  {onRemoveNote && (
                    <button
                      type="button"
                      aria-label={`Remove note ${idx + 1}`}
                      onClick={() => onRemoveNote(idx)}
                      className="shrink-0 pt-0.5 text-[#64748B] transition hover:text-[#F43F5E]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          <textarea
            rows={2}
            value={extraNotes}
            onChange={(e) => setExtraNotes(e.target.value)}
            placeholder="Add test findings, OBD codes, recent observations (e.g. sound stops when belt is pulled, or only happens cold)..."
            className="w-full rounded-xl border border-[#1E2B3E] bg-[#151E2E]/75 px-3 py-2 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#00E5FF] focus:outline-none"
          />

          <input
            ref={pickerRef}
            type="file"
            multiple
            accept="video/*,audio/*,.m4a,.mp3,.wav,.ogg,.flac,.aac"
            className="hidden"
            onChange={(e) => {
              const list = Array.from(e.target.files ?? []);
              e.target.value = "";
              if (list.length > 0) {
                setQueuedFiles((prev) => [...prev, ...list]);
              }
            }}
          />

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => pickerRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-xl border border-[#1E2B3E] bg-[#151E2E] px-2.5 py-1.5 text-[11px] font-semibold text-[#F8FAFC] hover:border-[#00E5FF]/50"
            >
              <Paperclip className="h-3.5 w-3.5 text-[#00E5FF]" />
              Add Video / Audio
            </button>
            <button
              type="button"
              onClick={() =>
                onRequestLiveCapture("audio", (file) =>
                  setQueuedFiles((prev) => [...prev, file])
                )
              }
              className="inline-flex items-center gap-1 rounded-xl border border-[#1E2B3E] bg-[#151E2E] px-2.5 py-1.5 text-[11px] font-semibold text-[#00E5FF] hover:border-[#00E5FF]/50"
            >
              <Mic className="h-3.5 w-3.5" />
              Record Audio
            </button>
            <button
              type="button"
              onClick={() =>
                onRequestLiveCapture("video", (file) =>
                  setQueuedFiles((prev) => [...prev, file])
                )
              }
              className="inline-flex items-center gap-1 rounded-xl border border-[#1E2B3E] bg-[#151E2E] px-2.5 py-1.5 text-[11px] font-semibold text-[#38BDF8] hover:border-[#38BDF8]/50"
            >
              <Video className="h-3.5 w-3.5" />
              Record Video
            </button>
          </div>

          {queuedFiles.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {queuedFiles.map((file, idx) => (
                <span
                  key={`${file.name}-${idx}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#00E5FF]/45 bg-[#00E5FF]/12 px-2.5 py-1 text-[11px] font-semibold text-[#F8FAFC]"
                >
                  {isAudioMimeType(file.type, file.name) ? (
                    <Mic className="h-3 w-3 text-[#00E5FF]" />
                  ) : (
                    <Video className="h-3 w-3 text-[#38BDF8]" />
                  )}
                  <span className="max-w-[140px] truncate">{file.name}</span>
                  <span className="text-[#94A3B8]">
                    ({(file.size / (1024 * 1024)).toFixed(1)} MB)
                  </span>
                  <button
                    type="button"
                    aria-label="Remove file"
                    onClick={() =>
                      setQueuedFiles((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="text-[#94A3B8] hover:text-[#F43F5E]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <button
            type="button"
            disabled={!extraNotes.trim() && queuedFiles.length === 0 && !session.needsReanalyze}
            onClick={handleSubmit}
            className="cyan-gradient-btn flex h-10 w-full items-center justify-center gap-1.5 rounded-xl text-xs font-bold disabled:opacity-45"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {session.needsReanalyze && !extraNotes.trim() && queuedFiles.length === 0
              ? "Re-Analyze with Updated Evidence"
              : "Re-Analyze with New Evidence"}
          </button>
        </div>
      )}
    </div>
  );
}

function AskMechanicTab({
  session,
  hasVideoEvidence,
  totalClipCount,
  supplementalSummary,
  chatBusy,
  chatStatusText,
  chatError,
  aiConfigured,
  onSendChat,
  onRequestLiveCapture,
}: {
  session: DiagnosticSession;
  hasVideoEvidence: boolean;
  totalClipCount: number;
  supplementalSummary: string;
  chatBusy: boolean;
  chatStatusText: string | null;
  chatError: string | null;
  aiConfigured: boolean;
  onSendChat: (question: string, files: File[]) => void;
  onRequestLiveCapture: (
    mode: "video" | "audio",
    onFile: (file: File) => void
  ) => void;
}) {
  const [draft, setDraft] = useState("");
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const filePickerRef = useRef<HTMLInputElement | null>(null);
  const quickPrompts = [
    "Can I drive this safely for a few days?",
    "What tools do I need to check this myself?",
    "What happens if I ignore this noise?",
  ];

  if (!aiConfigured || !session.interactionId) {
    return (
      <div className="glass-card rounded-2xl p-4 text-xs text-[#94A3B8]">
        Follow-up mechanic chat requires an active AI diagnosis session.
      </div>
    );
  }

  const submit = () => {
    const q = draft.trim();
    if ((!q && pendingFiles.length === 0) || chatBusy) return;
    const filesToSend = pendingFiles;
    setDraft("");
    setPendingFiles([]);
    onSendChat(q, filesToSend);
  };

  return (
    <div className="space-y-3">
      {supplementalSummary && session.chatMessages.length > 0 && (
        <div className="flex items-center gap-2 rounded-xl border border-[#00E5FF]/30 bg-[#00E5FF]/10 px-3 py-1.5 text-[11px] font-medium text-[#00E5FF]">
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          <span>Context synced · {supplementalSummary}</span>
        </div>
      )}
      {session.chatMessages.length === 0 ? (
        <div className="glass-card-accent rounded-2xl p-4">
          <div className="flex items-center gap-2 text-sm font-bold text-[#F8FAFC]">
            <Wrench className="h-4 w-4 text-[#00E5FF]" />
            Ask a Follow-Up Question
          </div>
          <p className="mt-1 text-xs text-[#94A3B8]">
            {totalClipCount > 1
              ? `Gemini has the full context of all ${totalClipCount} recordings (${hasVideoEvidence ? "audio & video" : "audio"}), FFT telemetry, and your updated diagnosis — and you can attach additional video or audio clips right here.`
              : hasVideoEvidence
                ? "Gemini still has the full context of your video, audio spectrum, and diagnosis — and you can attach additional video or audio clips right here."
                : "Gemini still has the full context of your audio recording, FFT spectrum, and diagnosis — and you can attach new video or audio clips right here."}
          </p>
          <div className="mt-3 space-y-2">
            {quickPrompts.map((q) => (
              <button
                key={q}
                type="button"
                disabled={chatBusy}
                onClick={() => onSendChat(q, [])}
                className="block w-full rounded-xl border border-[#00E5FF]/25 bg-[#151E2E]/75 px-3 py-2.5 text-left text-xs font-medium text-[#00E5FF] hover:border-[#00E5FF]/60"
              >
                {q}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {session.chatMessages.map((msg) => {
            const isUser = msg.role === "user";
            if (isUser) {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-br-sm border border-[#00E5FF]/35 bg-[#00E5FF]/15 px-3.5 py-2.5">
                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="mb-1.5 flex flex-wrap gap-1.5">
                        {msg.attachments.map((att) => (
                          <span
                            key={att.id}
                            className="inline-flex items-center gap-1 rounded-full border border-[#00E5FF]/40 bg-[#06090F]/70 px-2 py-0.5 text-[10.5px] font-semibold text-[#00E5FF]"
                          >
                            {att.mimeType.startsWith("audio/") ? (
                              <Mic className="h-3 w-3" />
                            ) : (
                              <Video className="h-3 w-3" />
                            )}
                            <span className="max-w-[130px] truncate">
                              {att.fileName}
                            </span>
                          </span>
                        ))}
                      </div>
                    )}
                    <p className="whitespace-pre-wrap text-[14px] leading-relaxed text-[#F8FAFC]">
                      {msg.text}
                    </p>
                  </div>
                </div>
              );
            }
            return (
              <div
                key={msg.id}
                className="w-full rounded-2xl rounded-tl-sm border border-[#1E2B3E] bg-[#0E1625] p-4 shadow-sm"
              >
                <div className="mb-2.5 flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full border border-[#00E5FF]/40 bg-gradient-to-br from-[#00E5FF]/25 to-[#38BDF8]/15">
                    <Sparkles className="h-3.5 w-3.5 text-[#00E5FF]" />
                  </span>
                  <span className="text-xs font-bold tracking-tight text-[#F8FAFC]">
                    SonoCar Mechanic
                  </span>
                </div>
                <ChatMessageRenderer text={msg.text} />
              </div>
            );
          })}

          {chatBusy && (
            <div className="flex items-center gap-2.5 rounded-2xl rounded-tl-sm border border-[#1E2B3E]/70 bg-[#0E1625]/70 px-4 py-3 text-xs text-[#94A3B8]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#00E5FF]" />
              <span>{chatStatusText || "SonoCar Mechanic is thinking..."}</span>
            </div>
          )}
        </div>
      )}

      {chatError && (
        <p className="text-xs text-[#FDA4AF]">{chatError}</p>
      )}

      <input
        ref={filePickerRef}
        type="file"
        multiple
        accept="video/*,audio/*,.m4a,.mp3,.wav,.ogg,.flac,.aac"
        className="hidden"
        onChange={(e) => {
          const list = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (list.length > 0) {
            setPendingFiles((prev) => [...prev, ...list]);
          }
        }}
      />

      {pendingFiles.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {pendingFiles.map((file, idx) => (
            <span
              key={`${file.name}-${idx}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#00E5FF]/45 bg-[#00E5FF]/12 px-2.5 py-1 text-[11px] font-semibold text-[#F8FAFC]"
            >
              {isAudioMimeType(file.type, file.name) ? (
                <Mic className="h-3 w-3 text-[#00E5FF]" />
              ) : (
                <Video className="h-3 w-3 text-[#38BDF8]" />
              )}
              <span className="max-w-[140px] truncate">{file.name}</span>
              <button
                type="button"
                aria-label="Remove attachment"
                onClick={() =>
                  setPendingFiles((prev) => prev.filter((_, i) => i !== idx))
                }
                className="text-[#94A3B8] hover:text-[#F43F5E]"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="flex items-end gap-2">
        <button
          type="button"
          disabled={chatBusy}
          onClick={() => filePickerRef.current?.click()}
          aria-label="Attach video or audio file"
          title="Attach video or audio file"
          className="flex h-11 w-10 shrink-0 items-center justify-center rounded-2xl border border-[#1E2B3E] bg-[#151E2E]/75 text-[#94A3B8] transition hover:border-[#00E5FF]/50 hover:text-[#00E5FF] disabled:opacity-45"
        >
          <Paperclip className="h-4 w-4" />
        </button>
        <button
          type="button"
          disabled={chatBusy}
          onClick={() =>
            onRequestLiveCapture("audio", (file) =>
              setPendingFiles((prev) => [...prev, file])
            )
          }
          aria-label="Record audio clip for chat"
          title="Record live audio clip"
          className="flex h-11 w-10 shrink-0 items-center justify-center rounded-2xl border border-[#1E2B3E] bg-[#151E2E]/75 text-[#00E5FF] transition hover:border-[#00E5FF]/50 disabled:opacity-45"
        >
          <Mic className="h-4 w-4" />
        </button>
        <textarea
          rows={1}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="Ask or attach a follow-up clip..."
          className="flex-1 resize-none rounded-2xl border border-[#1E2B3E] bg-[#151E2E]/75 px-3.5 py-3 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#00E5FF] focus:outline-none"
        />
        <button
          type="button"
          disabled={(!draft.trim() && pendingFiles.length === 0) || chatBusy}
          onClick={submit}
          aria-label="Send message"
          className="cyan-gradient-btn flex h-11 w-11 shrink-0 items-center justify-center rounded-full disabled:opacity-35"
        >
          {chatBusy ? (
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#02161E]/30 border-t-[#02161E]" />
          ) : (
            <Send className="h-4 w-4" />
          )}
        </button>
      </div>
    </div>
  );
}
