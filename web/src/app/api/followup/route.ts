import { NextResponse } from "next/server";
import {
  askFollowUp,
  type UploadedMediaPart,
} from "@/lib/server/geminiClient";
import { checkRateLimit, getClientIp } from "@/lib/server/rateLimit";

export const maxDuration = 120;

export async function POST(req: Request) {
  const ip = getClientIp(req.headers);
  const rl = checkRateLimit(`followup:${ip}`, 80, 60 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Rate limit exceeded. Try again in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  try {
    const body = (await req.json()) as {
      previousInteractionId?: string;
      question?: string;
      media?: UploadedMediaPart[];
      workshopLibraryKey?: string;
      coilConverted?: boolean;
      model?: string;
    };

    const media = Array.isArray(body.media)
      ? body.media.filter((m) => Boolean(m?.uri))
      : [];
    const question = (body.question ?? "").trim();

    if (!body.previousInteractionId?.trim() || (!question && media.length === 0)) {
      return NextResponse.json(
        { error: "previousInteractionId and a question or media file are required." },
        { status: 400 }
      );
    }

    const result = await askFollowUp({
      previousInteractionId: body.previousInteractionId.trim(),
      question,
      media,
      workshopLibraryKey: body.workshopLibraryKey,
      coilConverted: Boolean(body.coilConverted),
      model: body.model,
    });

    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Follow-up failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
