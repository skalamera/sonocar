import { describe, expect, it } from "vitest";
import {
  EMPTY_VEHICLE,
  formatSupplementalSummary,
  resolveMomentClipIndex,
  type CaptureContext,
  type MediaAttachment,
} from "../models";
import { buildReanalyzePrompt } from "../server/geminiClient";
import { parseDiagnosticReport } from "../server/geminiParser";

function makeAttachment(
  overrides: Partial<MediaAttachment> & { fileName: string; mimeType: string }
): MediaAttachment {
  return {
    id: overrides.id ?? "att-1",
    fileName: overrides.fileName,
    mimeType: overrides.mimeType,
    fileSizeBytes: overrides.fileSizeBytes ?? 1024,
    addedAtMs: overrides.addedAtMs ?? 1700000000000,
    acousticSummary: overrides.acousticSummary,
  };
}

describe("formatSupplementalSummary", () => {
  it("returns empty string when nothing was added", () => {
    expect(formatSupplementalSummary([], [])).toBe("");
    expect(formatSupplementalSummary(undefined, undefined)).toBe("");
  });

  it("formats a single added video accurately without saying 2 items", () => {
    const vid = makeAttachment({ fileName: "car_noise.mp4", mimeType: "video/mp4" });
    expect(formatSupplementalSummary([vid], [])).toBe("1 video added");
  });

  it("formats a single added audio clip and notes distinctly", () => {
    const aud = makeAttachment({ fileName: "idle.m4a", mimeType: "audio/mp4" });
    expect(formatSupplementalSummary([aud], [])).toBe("1 audio clip added");
    expect(formatSupplementalSummary([aud], ["Noise stops with belt off"])).toBe(
      "1 audio clip · 1 note added"
    );
  });

  it("distinguishes multiple videos, audio clips, or mixed clips", () => {
    const v1 = makeAttachment({ id: "1", fileName: "a.mp4", mimeType: "video/mp4" });
    const v2 = makeAttachment({ id: "2", fileName: "b.mov", mimeType: "video/quicktime" });
    const a1 = makeAttachment({ id: "3", fileName: "c.wav", mimeType: "audio/wav" });

    expect(formatSupplementalSummary([v1, v2], [])).toBe("2 videos added");
    expect(formatSupplementalSummary([v1, a1], ["note 1", "note 2"])).toBe(
      "2 clips · 2 notes added"
    );
  });
});

describe("buildReanalyzePrompt", () => {
  const vehicle = {
    ...EMPTY_VEHICLE,
    year: "2003",
    make: "Mercedes-Benz",
    model: "CL600",
    engine: "5.5L V12",
  };
  const context: CaptureContext = {
    zone: "ENGINE_BAY",
    conditions: ["WARM_IDLE"],
    notes: "High pitched squeal near front pulleys",
  };

  it("orders a full visual + multi-clip re-synthesis when video is added to an audio-only session", () => {
    const prompt = buildReanalyzePrompt({
      vehicle,
      context,
      primaryFileName: "engine_idle.m4a",
      primaryIsAudio: true,
      additionalMedia: [
        {
          uri: "https://generativelanguage.googleapis.com/v1beta/files/vid123",
          mimeType: "video/mp4",
          fileName: "car_noise.mp4",
          acousticSummary: "Peak 3312 Hz · Continuous · High-pitched squeal",
        },
      ],
      additionalContext: "Filmed right above the belt tensioner",
      hasAnyVideo: true,
    });

    expect(prompt).toContain("Clip 0 (Original): engine_idle.m4a (Audio)");
    expect(prompt).toContain("Clip 1 (NEWLY ATTACHED NOW): car_noise.mp4 (Video, video/mp4)");
    expect(prompt).toContain("CRITICAL — VIDEO FRAMES ARE PRESENT IN THIS SESSION");
    expect(prompt).toContain('NEVER write "N/A (audio-only recording)"');
    expect(prompt).toContain("timeline_moments[].clip_index");
  });

  it("keeps audio-only instructions when no video exists in the session", () => {
    const prompt = buildReanalyzePrompt({
      vehicle,
      context,
      primaryFileName: "idle.m4a",
      primaryIsAudio: true,
      additionalMedia: [
        {
          uri: "https://generativelanguage.googleapis.com/v1beta/files/aud123",
          mimeType: "audio/wav",
          fileName: "rev.wav",
        },
      ],
      hasAnyVideo: false,
    });

    expect(prompt).toContain("Clip 0 (Original): idle.m4a (Audio)");
    expect(prompt).toContain("Clip 1 (NEWLY ATTACHED NOW): rev.wav (Audio, audio/wav)");
    expect(prompt).not.toContain("CRITICAL — VIDEO FRAMES ARE PRESENT IN THIS SESSION");
    expect(prompt).toContain("Audio-only session (no video frames provided yet)");
  });
});

describe("parseDiagnosticReport clip_index support", () => {
  it("preserves integer clip_index on timeline_moments and tolerates missing clip_index", () => {
    const report = parseDiagnosticReport(
      JSON.stringify({
        headline: "Idler Pulley Squeal",
        urgency_level: "SERVICE_SOON",
        driveability_verdict: "Inspect soon",
        pinpointed_source_area: "Upper idler pulley",
        audio_summary: "3.3 kHz squeal across both clips",
        audio_characteristics: ["3.3 kHz"],
        visual_summary: "Glazed belt seen in Clip 2",
        visual_observations: ["Wobble at upper pulley"],
        timeline_moments: [
          {
            timestamp_sec: 1.5,
            clip_index: 1,
            label: "Wobbling pulley",
            modality: "audio_and_video",
            detail: "Visible oscillation in Clip 2",
          },
          {
            timestamp_sec: 2.0,
            label: "Peak whine",
            modality: "audio",
            detail: "Original audio peak",
          },
        ],
        probable_causes: [],
        troubleshooting_steps: [],
        follow_up_recording_tips: [],
      })
    );

    expect(report.timeline_moments[0].clip_index).toBe(1);
    expect(report.timeline_moments[1].clip_index).toBeUndefined();
  });
});

describe("resolveMomentClipIndex", () => {
  const clips = [{ isAudio: true }, { isAudio: false }];

  it("honors explicit clip_index and clamps to clip bounds", () => {
    expect(resolveMomentClipIndex({ clip_index: 1, modality: "audio" }, clips)).toBe(1);
    expect(resolveMomentClipIndex({ clip_index: 99, modality: "audio" }, clips)).toBe(1);
  });

  it("falls back to first video clip when clip_index is missing for video moments on audio-primary sessions", () => {
    expect(resolveMomentClipIndex({ modality: "video" }, clips)).toBe(1);
    expect(resolveMomentClipIndex({ modality: "audio_and_video" }, clips)).toBe(1);
    expect(resolveMomentClipIndex({ modality: "audio" }, clips)).toBe(0);
  });

  it("drops video override instructions when rebuilding fresh after removing a video", () => {
    const prompt = buildReanalyzePrompt({
      vehicle: {
        ...EMPTY_VEHICLE,
        year: "2003",
        make: "Mercedes-Benz",
        model: "CL600",
      },
      context: {
        zone: "ENGINE_BAY",
        conditions: ["WARM_IDLE"],
        notes: "Idle squeal",
      },
      primaryFileName: "idle.m4a",
      primaryIsAudio: true,
      additionalContext: "Remaining note only",
      hasAnyVideo: false,
    });
    expect(prompt).not.toContain("CRITICAL — VIDEO FRAMES ARE PRESENT IN THIS SESSION");
    expect(prompt).toContain("Audio-only session (no video frames provided yet)");
    expect(formatSupplementalSummary([], ["Remaining note only"])).toBe("1 note added");
    expect(formatSupplementalSummary([], [])).toBe("");
  });
});
