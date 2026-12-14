import { NextResponse } from "next/server";
import type {
  AcousticTelemetry,
  CaptureContext,
  VehicleProfile,
} from "@/lib/models";
import {
  reanalyzeDiagnosis,
  type UploadedMediaPart,
} from "@/lib/server/geminiClient";
import { checkRateLimit, getClientIp } from "@/lib/server/rateLimit";

export const maxDuration = 120;

export async function POST(req: Request) {
  const ip = getClientIp(req.headers);
  const rl = checkRateLimit(`reanalyze:${ip}`, 25, 60 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Rate limit exceeded. Try again in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  try {
    const body = (await req.json()) as {
      previousInteractionId?: string | null;
      primaryMedia?: UploadedMediaPart | null;
      primaryFileName?: string;
      primaryIsAudio?: boolean;
      existingAttachments?: Array<{
        fileName: string;
        mimeType: string;
        acousticSummary?: string;
      }>;
      existingNotes?: string[];
      additionalMedia?: UploadedMediaPart[];
      additionalContext?: string;
      priorSummary?: string;
      vehicle?: VehicleProfile;
      context?: CaptureContext;
      telemetry?: AcousticTelemetry | null;
      model?: string;
    };

    const additionalMedia = Array.isArray(body.additionalMedia)
      ? body.additionalMedia.filter((m) => Boolean(m?.uri))
      : [];
    const existingAttachments = Array.isArray(body.existingAttachments)
      ? body.existingAttachments
      : [];
    const existingNotes = Array.isArray(body.existingNotes)
      ? body.existingNotes.filter(
          (n) => typeof n === "string" && n.trim().length > 0
        )
      : [];
    const additionalContext = (body.additionalContext ?? "").trim();

    if (!body.vehicle || !body.context) {
      return NextResponse.json(
        { error: "Vehicle and capture context are required." },
        { status: 400 }
      );
    }
    if (
      additionalMedia.length === 0 &&
      !additionalContext &&
      existingAttachments.length === 0 &&
      existingNotes.length === 0 &&
      !body.primaryMedia?.uri
    ) {
      return NextResponse.json(
        {
          error:
            "Provide additional audio/video files or additional context to re-analyze.",
        },
        { status: 400 }
      );
    }
    if (!body.previousInteractionId?.trim() && !body.primaryMedia?.uri) {
      return NextResponse.json(
        { error: "Missing prior diagnosis interaction or primary media." },
        { status: 400 }
      );
    }

    const result = await reanalyzeDiagnosis({
      previousInteractionId: body.previousInteractionId?.trim() || null,
      primaryMedia: body.primaryMedia ?? null,
      primaryFileName: body.primaryFileName,
      primaryIsAudio: body.primaryIsAudio,
      existingAttachments,
      existingNotes,
      additionalMedia,
      additionalContext,
      priorSummary: body.priorSummary,
      vehicle: body.vehicle,
      context: body.context,
      telemetry: body.telemetry ?? null,
      model: body.model,
    });

    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Re-analysis failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
