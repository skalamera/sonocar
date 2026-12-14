import { NextResponse } from "next/server";
import { checkRateLimit, getClientIp } from "@/lib/server/rateLimit";
import { searchWorkshopLibraryChunks } from "@/lib/server/workshopLibrary";

export async function POST(req: Request) {
  const ip = getClientIp(req.headers);
  const rl = checkRateLimit(`workshop-search:${ip}`, 60, 60 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Rate limit exceeded. Try again in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  try {
    const body = (await req.json()) as {
      libraryKey?: string;
      query?: string;
      matchCount?: number;
    };

    if (!body.libraryKey?.trim() || !body.query?.trim()) {
      return NextResponse.json(
        { error: "libraryKey and query are required." },
        { status: 400 }
      );
    }

    const result = await searchWorkshopLibraryChunks(
      body.libraryKey,
      body.query,
      body.matchCount ?? 8
    );

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Workshop search failed" },
      { status: 500 }
    );
  }
}
