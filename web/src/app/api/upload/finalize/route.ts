import { NextResponse } from "next/server";
import {
  isAllowedGeminiUploadUrl,
  queryFinalizedUpload,
} from "@/lib/server/geminiClient";
import { checkRateLimit, getClientIp } from "@/lib/server/rateLimit";

export async function POST(req: Request) {
  const ip = getClientIp(req.headers);
  const rl = checkRateLimit(`upload-finalize:${ip}`, 50, 60 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Rate limit exceeded. Try again in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  try {
    const body = (await req.json()) as { uploadUrl?: string };
    const uploadUrl = typeof body.uploadUrl === "string" ? body.uploadUrl.trim() : "";

    if (!uploadUrl || !isAllowedGeminiUploadUrl(uploadUrl)) {
      return NextResponse.json(
        { error: "Invalid Gemini upload URL." },
        { status: 400 }
      );
    }

    const result = await queryFinalizedUpload(uploadUrl);
    return NextResponse.json(result);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed finalizing Gemini upload";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
