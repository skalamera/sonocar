import { NextResponse } from "next/server";
import { fetchRecallsForVehicle } from "@/lib/server/nhtsa";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      vin?: string;
      make?: string;
      model?: string;
      year?: string;
    };

    const recalls = await fetchRecallsForVehicle({
      vin: body.vin,
      make: body.make ?? "",
      model: body.model ?? "",
      year: body.year ?? "",
    });

    return NextResponse.json({ recalls });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Recall lookup failed" },
      { status: 500 }
    );
  }
}
