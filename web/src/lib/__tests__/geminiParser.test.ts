import { describe, expect, it } from "vitest";
import {
  parseDiagnosticReport,
  parseInteractionResponse,
} from "@/lib/server/geminiParser";

describe("geminiParser", () => {
  it("extracts model_output text from steps schema and decodes fenced JSON report", () => {
    const payload = JSON.stringify({
      id: "int_web_123",
      status: "completed",
      steps: [
        {
          type: "thought",
          signature: "sig_abc",
          summary: "Checking 3.2 kHz accessory belt squeal...",
        },
        {
          type: "model_output",
          content: [
            {
              type: "text",
              text: [
                "```json",
                JSON.stringify({
                  headline: "Worn Serpentine Belt Slippage",
                  urgency_level: "SERVICE_SOON",
                  driveability_verdict:
                    "Safe for short trips; replace belt before it fails.",
                  pinpointed_source_area: "Front accessory drive",
                  audio_summary: "Continuous 3.2 kHz squeal.",
                  audio_characteristics: ["3.2 kHz squeal", "Continuous"],
                  visual_summary: "Glazed ribs near alternator.",
                  visual_observations: ["Shiny belt surface"],
                  timeline_moments: [
                    {
                      timestamp_sec: 3.5,
                      label: "Peak belt squeal",
                      modality: "audio_and_video",
                      detail: "Camera approaches alternator pulley.",
                    },
                  ],
                  probable_causes: [
                    {
                      name: "Glazed Serpentine Belt",
                      system: "Accessory Drive",
                      likelihood_percent: 82,
                      explanation: "Hardened rubber slips on pulley.",
                      audio_evidence: "3.2 kHz tonal squeal",
                      visual_evidence: "Front belt drive visible",
                      diy_cost_range: "$25-$45",
                      shop_cost_range: "$140-$250",
                      difficulty: "Easy",
                    },
                  ],
                  troubleshooting_steps: [
                    {
                      step_number: 1,
                      title: "Inspect belt ribs (engine OFF)",
                      instructions: "Check for cracks or glazing.",
                      if_confirmed: "Replace belt.",
                      if_ruled_out: "Inspect idler pulley bearings.",
                      safety_note: "Engine must be off and cool.",
                    },
                  ],
                  follow_up_recording_tips: ["Film cold start rev to 2k RPM."],
                }),
                "```",
              ].join("\n"),
            },
          ],
        },
      ],
    });

    const parsed = parseInteractionResponse(payload);
    expect(parsed.interactionId).toBe("int_web_123");

    const report = parseDiagnosticReport(parsed.text);
    expect(report.headline).toBe("Worn Serpentine Belt Slippage");
    expect(report.urgency_level).toBe("SERVICE_SOON");
    expect(report.probable_causes[0]?.likelihood_percent).toBe(82);
    expect(report.timeline_moments[0]?.timestamp_sec).toBeCloseTo(3.5, 2);
  });

  it("throws on failed interaction status", () => {
    const payload = JSON.stringify({
      id: "int_fail",
      status: "failed",
      steps: [],
    });

    expect(() => parseInteractionResponse(payload)).toThrow(/failed/);
  });
});
