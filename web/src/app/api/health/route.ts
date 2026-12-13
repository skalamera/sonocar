import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json({
    ok: true,
    aiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    defaultModel: "gemini-4-hydrogen",
  });
}
