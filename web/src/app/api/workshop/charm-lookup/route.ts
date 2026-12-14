import { NextResponse } from "next/server";
import { discoverCharmVehicles } from "@/lib/server/charmManual";
import { checkRateLimit, getClientIp } from "@/lib/server/rateLimit";

export async function GET(req: Request) {
  const ip = getClientIp(req.headers);
  const rl = checkRateLimit(`charm-lookup:${ip}`, 60, 60 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Rate limit exceeded. Try again in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  const { searchParams } = new URL(req.url);
  const make = (searchParams.get("make") || "").trim();
  const year = (searchParams.get("year") || "").trim();
  const model = (searchParams.get("model") || "").trim();

  if (!make || !year) {
    return NextResponse.json(
      { error: "make and year query parameters are required." },
      { status: 400 }
    );
  }

  try {
    const matches = await discoverCharmVehicles({ make, year, model });
    return NextResponse.json({ matches });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Operation CHARM vehicle lookup failed",
        matches: [],
      },
      { status: 500 }
    );
  }
}
