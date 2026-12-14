import { NextResponse } from "next/server";
import { askFollowUp } from "@/lib/server/geminiClient";
import { checkRateLimit, getClientIp } from "@/lib/server/rateLimit";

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
      workshopLibraryKey?: string;
      coilConverted?: boolean;
      model?: string;
    };

    if (!body.previousInteractionId?.trim() || !body.question?.trim()) {
      return NextResponse.json(
        { error: "previousInteractionId and question are required." },
        { status: 400 }
      );
    }

    const result = await askFollowUp({
      previousInteractionId: body.previousInteractionId.trim(),
      question: body.question.trim(),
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
