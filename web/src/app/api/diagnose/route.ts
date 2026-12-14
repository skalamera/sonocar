import { NextResponse } from "next/server";
import type {
  AcousticTelemetry,
  CaptureContext,
  VehicleProfile,
} from "@/lib/models";
import { diagnoseVideo } from "@/lib/server/geminiClient";
import { checkRateLimit, getClientIp } from "@/lib/server/rateLimit";

export const maxDuration = 120;

export async function POST(req: Request) {
  const ip = getClientIp(req.headers);
  const rl = checkRateLimit(`diagnose:${ip}`, 25, 60 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Rate limit exceeded. Try again in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  try {
    const body = (await req.json()) as {
      fileUri?: string;
      mimeType?: string;
      filteredAudioUri?: string;
      filteredAudioMimeType?: string;
      vehicle?: VehicleProfile;
      context?: CaptureContext;
      telemetry?: AcousticTelemetry;
      model?: string;
    };

    if (!body.fileUri || !body.telemetry || !body.context || !body.vehicle) {
      return NextResponse.json(
        { error: "Missing required diagnostic fields." },
        { status: 400 }
      );
    }

    const result = await diagnoseVideo({
      fileUri: body.fileUri,
      mimeType: body.mimeType || "video/mp4",
      filteredAudioUri: body.filteredAudioUri,
      filteredAudioMimeType: body.filteredAudioMimeType,
      vehicle: body.vehicle,
      context: body.context,
      telemetry: body.telemetry,
      model: body.model,
    });

    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Diagnosis failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
