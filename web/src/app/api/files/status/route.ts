import { NextResponse } from "next/server";
import { getGeminiFileStatus } from "@/lib/server/geminiClient";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const name = searchParams.get("name")?.trim() ?? "";

  if (!/^files\/[a-zA-Z0-9_-]+$/.test(name)) {
    return NextResponse.json(
      { error: "Invalid file resource name." },
      { status: 400 }
    );
  }

  try {
    const status = await getGeminiFileStatus(name);
    return NextResponse.json(status);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed checking file status";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
