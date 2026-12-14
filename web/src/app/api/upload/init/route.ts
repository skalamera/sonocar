import { NextResponse } from "next/server";
import { startResumableUpload } from "@/lib/server/geminiClient";
import { checkRateLimit, getClientIp } from "@/lib/server/rateLimit";

const MAX_VIDEO_BYTES = 150 * 1024 * 1024; // 150 MB
const MAX_AUDIO_BYTES = 50 * 1024 * 1024; // 50 MB

export async function POST(req: Request) {
  const ip = getClientIp(req.headers);
  const rl = checkRateLimit(`upload:${ip}`, 25, 60 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Rate limit exceeded. Try again in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  try {
    const body = (await req.json()) as {
      displayName?: string;
      mimeType?: string;
      numBytes?: number;
    };

    const rawMime = typeof body.mimeType === "string" ? body.mimeType : "";
    const isAudio = rawMime.startsWith("audio/");
    const maxBytes = isAudio ? MAX_AUDIO_BYTES : MAX_VIDEO_BYTES;

    const numBytes = Number(body.numBytes ?? 0);
    if (!Number.isFinite(numBytes) || numBytes <= 0 || numBytes > maxBytes) {
      return NextResponse.json(
        {
          error: isAudio
            ? "Audio size must be between 1 byte and 50 MB."
            : "Video size must be between 1 byte and 150 MB.",
        },
        { status: 400 }
      );
    }

    const mimeType =
      rawMime.startsWith("video/") || rawMime.startsWith("audio/")
        ? rawMime
        : "video/mp4";
    const displayName =
      typeof body.displayName === "string" && body.displayName.trim()
        ? body.displayName.trim().slice(0, 100)
        : "sonocar-clip.mp4";

    const result = await startResumableUpload({
      displayName,
      mimeType,
      numBytes,
    });

    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Upload init failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
