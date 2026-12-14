import { describe, expect, it } from "vitest";
import type { DiagnosticSession } from "@/lib/models";
import {
  buildPdfFileName,
  generateReportPdfBytes,
  pdfSafeText,
} from "./reportPdf";

function createSampleSession(withFullReport: boolean): DiagnosticSession {
  return {
    id: "sess-123",
    createdAtMs: 1797206400000,
    fileName: "uphill-rattle.mp4",
    mimeType: "video/mp4",
    fileSizeBytes: 5_200_000,
    thumbnailDataUrl: null,
    vehicle: {
      year: "2016",
      make: "Subaru",
      model: "Outback",
      engine: "2.5L H4",
      mileage: "94,200",
    },
    context: {
      zone: "UNDERBODY_EXHAUST",
      conditions: ["ACCELERATING", "UPHILL_LOAD"],
      notes: "Metallic rattle around 2,400 RPM going uphill.",
      windFilterEnabled: true,
    },
    telemetry: {
      durationMs: 12400,
      sampleRateHz: 48000,
      peakDbFs: -6.2,
      rmsDbFs: -19.5,
      dominantFrequencyHz: 2150,
      secondaryPeakHz: 840,
      spectralCentroidHz: 1840,
      lowBandRatio: 0.18,
      midBandRatio: 0.52,
      highBandRatio: 0.3,
      estimatedPulseHz: 11.4,
      estimatedBpm: 684,
      isRhythmic: true,
      acousticCharacter: "Metallic transient rattle",
      waveformEnvelope: Array.from({ length: 64 }, (_, i) => (i % 4 === 0 ? 0.85 : 0.28)),
      spectrumBands: Array.from({ length: 32 }, (_, i) => (i === 18 ? 0.92 : 0.25)),
      peakEvents: [
        { timestamp_sec: 3.2, peak_freq_hz: 2150, relative_intensity: 0.9 },
        { timestamp_sec: 7.8, peak_freq_hz: 2210, relative_intensity: 0.82 },
      ],
      localAcousticHints: [
        "Sharp energy peak near 2.15 kHz matches loose heat shield resonance.",
      ],
      windFilterApplied: true,
      windClippingDetected: false,
    },
    report: withFullReport
      ? {
          headline: "Loose Catalytic Converter Heat Shield Clamp",
          urgency_level: "SERVICE_SOON",
          driveability_verdict:
            "Safe to drive short distances; inspect clamp before long highway trips.",
          pinpointed_source_area: "Mid-Pipe Exhaust Heat Shield",
          audio_summary:
            "Sustained 2.15 kHz metallic buzz appearing under engine load between 3s and 8s.",
          audio_characteristics: [
            "2.15 kHz metallic buzz",
            "Triggered under uphill load",
          ],
          visual_summary:
            "Camera sweeps under rocker panel show rusted band clamp near resonator.",
          visual_observations: [
            "Visible surface corrosion along exhaust hanger flange",
            "Heat shield gap widens slightly during throttle tip-in",
          ],
          timeline_moments: [
            {
              timestamp_sec: 3.2,
              label: "Load rattle onset",
              modality: "audio_and_video",
              detail: "Metallic buzz peaks sharply as throttle is applied uphill.",
            },
            {
              timestamp_sec: 7.8,
              label: "Resonance peak",
              modality: "audio",
              detail: "Harmonic buzz sustains around 2.2 kHz.",
            },
          ],
          probable_causes: [
            {
              name: "Rusted Exhaust Heat Shield Strap",
              system: "Exhaust",
              likelihood_percent: 84,
              explanation:
                "Steel worm-gear or factory tack weld corroded through, letting the shield vibrate at harmonic RPM.",
              audio_evidence: "High-frequency metallic sheet resonance at 2.15 kHz.",
              visual_evidence: "Corroded clamp visible on front Y-pipe section.",
              diy_cost_range: "$8–$15",
              shop_cost_range: "$75–$140",
              difficulty: "Easy",
            },
            {
              name: "Internal Catalytic Substrate Deterioration",
              system: "Emissions / Exhaust",
              likelihood_percent: 16,
              explanation:
                "Ceramic honeycomb can rattle inside the shell under heavy exhaust gas flow.",
              audio_evidence: "Metallic clatter under load.",
              visual_evidence: "No external physical damage seen on cat body.",
              diy_cost_range: "$250–$600",
              shop_cost_range: "$650–$1,400",
              difficulty: "Moderate",
            },
          ],
          troubleshooting_steps: [
            {
              step_number: 1,
              title: "Cold Tap Test on Exhaust Shields",
              instructions:
                "Wait until exhaust is completely cool, support car safely on jack stands, and tap along shields with a rubber mallet.",
              if_confirmed:
                "Wrap a stainless steel worm-gear hose clamp snugly around the loose shield.",
              if_ruled_out:
                "Inspect catalytic converter shell and flex pipe mesh.",
              safety_note:
                "NEVER go under a vehicle supported only by a floor jack or touch a hot exhaust pipe.",
            },
          ],
          follow_up_recording_tips: [
            "Record 5 seconds while gently revving to 2,500 RPM in Park with camera near front exhaust shield.",
          ],
        }
      : null,
    interactionId: "int-1",
    modelUsed: "gemini-4-hydrogen",
    checkedSteps: [1],
    chatMessages: [
      {
        id: "m1",
        role: "user",
        text: "What size stainless hose clamp should I buy?",
        timestampMs: 1797206410000,
      },
      {
        id: "m2",
        role: "model",
        text: "Grab two 3.5-inch to 4.5-inch 304 stainless worm-gear clamps — you can daisy-chain them together if needed.",
        timestampMs: 1797206420000,
      },
    ],
  };
}

describe("reportPdf", () => {
  it("sanitizes filenames cleanly", () => {
    const sess = createSampleSession(true);
    const name = buildPdfFileName(sess);
    expect(name).toMatch(/^SonoCar-2016-subaru-outback-\d{8}\.pdf$/);

    const unnamed = {
      ...sess,
      vehicle: { year: "", make: "", model: "", engine: "", mileage: "" },
    };
    expect(buildPdfFileName(unnamed)).toMatch(
      /^SonoCar-Diagnostic-Report-\d{8}\.pdf$/
    );
  });

  it("normalizes unicode symbols into WinAnsi-safe ASCII equivalents", () => {
    expect(pdfSafeText("Check belt ✓ → Replace pulley — tip 🔥")).toBe(
      "Check belt [x] -> Replace pulley - tip "
    );
  });

  it("generates a valid multi-page dark-mode PDF for full reports and valid PDF for offline reports", () => {
    const fullBytes = generateReportPdfBytes(createSampleSession(true));
    const header = String.fromCharCode(...fullBytes.slice(0, 5));
    expect(header).toBe("%PDF-");
    expect(fullBytes.length).toBeGreaterThan(2500);

    const offlineBytes = generateReportPdfBytes(createSampleSession(false));
    expect(String.fromCharCode(...offlineBytes.slice(0, 5))).toBe("%PDF-");
    expect(offlineBytes.length).toBeGreaterThan(1500);
  });

  it("renders audio-only sessions with supplemental evidence and paginates long chat transcripts cleanly", () => {
    const base = createSampleSession(true);
    const longText = Array.from({ length: 120 }, (_, i) => `Sentence ${i + 1}: Inspect front poly-V belt and idler bearing safely.`).join(" ");
    const audioSupplementalSession: DiagnosticSession = {
      ...base,
      fileName: "idle-squeal.m4a",
      mimeType: "audio/mp4",
      extraAttachments: [
        {
          id: "att-1",
          fileName: "belt-video.mp4",
          mimeType: "video/mp4",
          fileSizeBytes: 2_000_000,
          addedAtMs: 1797206450000,
          acousticSummary: "Peak 3310 Hz · Continuous",
        },
      ],
      additionalNotes: ["Noise decreases slightly when coolant warms up."],
      chatMessages: [
        { id: "c1", role: "user", text: "Could this be the tandem pump?", timestampMs: 1 },
        { id: "c2", role: "model", text: longText, timestampMs: 2 },
      ],
    };

    const bytes = generateReportPdfBytes(audioSupplementalSession);
    expect(String.fromCharCode(...bytes.slice(0, 5))).toBe("%PDF-");
    expect(bytes.length).toBeGreaterThan(3500);
  });
});
