import type { DiagnosticReport } from "@/lib/models";

export interface ParsedInteractionOutput {
  interactionId: string;
  status: string;
  text: string;
}

interface RawInteractionResponse {
  id?: string;
  status?: string;
  error?: { message?: string } | Record<string, unknown>;
  steps?: Array<{
    type?: string;
    content?: Array<{
      type?: string;
      text?: string;
    }>;
  }>;
}

export function parseInteractionResponse(
  responseBody: string
): ParsedInteractionOutput {
  const root = JSON.parse(responseBody) as RawInteractionResponse;

  if (root.error) {
    const msg =
      typeof (root.error as { message?: string }).message === "string"
        ? (root.error as { message: string }).message
        : JSON.stringify(root.error);
    throw new Error(`Gemini API error: ${msg}`);
  }

  const interactionId = root.id ?? "";
  const status = root.status ?? "completed";

  if (status === "failed" || status === "cancelled") {
    throw new Error(`Gemini interaction ended with status '${status}'.`);
  }

  if (!Array.isArray(root.steps)) {
    throw new Error("Gemini response missing 'steps' array.");
  }

  const textChunks: string[] = [];
  for (const step of root.steps) {
    if (step?.type === "model_output" && Array.isArray(step.content)) {
      for (const item of step.content) {
        if (item?.type === "text" && typeof item.text === "string" && item.text.trim()) {
          textChunks.push(item.text);
        }
      }
    }
  }

  const combined = textChunks.join("\n").trim();
  if (!combined) {
    throw new Error("Gemini returned no text output in model_output steps.");
  }

  return {
    interactionId,
    status,
    text: combined,
  };
}

export function stripMarkdownCodeFences(raw: string): string {
  let text = raw.trim();
  if (text.startsWith("```")) {
    const firstNewline = text.indexOf("\n");
    if (firstNewline >= 0) {
      text = text.slice(firstNewline + 1);
    }
    const lastFence = text.lastIndexOf("```");
    if (lastFence >= 0) {
      text = text.slice(0, lastFence);
    }
  }
  return text.trim();
}

export function parseDiagnosticReport(rawText: string): DiagnosticReport {
  const cleaned = stripMarkdownCodeFences(rawText);
  const parsed = JSON.parse(cleaned) as Partial<DiagnosticReport>;
  if (!parsed || typeof parsed.headline !== "string") {
    throw new Error("Parsed report missing required fields.");
  }

  return {
    headline: parsed.headline,
    urgency_level: parsed.urgency_level ?? "SERVICE_SOON",
    driveability_verdict: parsed.driveability_verdict ?? "",
    pinpointed_source_area: parsed.pinpointed_source_area ?? "",
    audio_summary: parsed.audio_summary ?? "",
    audio_characteristics: Array.isArray(parsed.audio_characteristics)
      ? parsed.audio_characteristics
      : [],
    visual_summary: parsed.visual_summary ?? "",
    visual_observations: Array.isArray(parsed.visual_observations)
      ? parsed.visual_observations
      : [],
    timeline_moments: Array.isArray(parsed.timeline_moments)
      ? parsed.timeline_moments.map((m) => ({
          ...m,
          clip_index:
            typeof m.clip_index === "number" && Number.isFinite(m.clip_index)
              ? Math.max(0, Math.round(m.clip_index))
              : undefined,
        }))
      : [],
    probable_causes: Array.isArray(parsed.probable_causes)
      ? parsed.probable_causes
      : [],
    troubleshooting_steps: Array.isArray(parsed.troubleshooting_steps)
      ? parsed.troubleshooting_steps
      : [],
    follow_up_recording_tips: Array.isArray(parsed.follow_up_recording_tips)
      ? parsed.follow_up_recording_tips
      : [],
  };
}
