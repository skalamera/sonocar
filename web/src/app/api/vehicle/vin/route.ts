import { NextResponse } from "next/server";
import { decodeVinViaNhtsa, isValidVin } from "@/lib/server/nhtsa";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const vin = (searchParams.get("vin") || "").trim().toUpperCase();

  if (!isValidVin(vin)) {
    return NextResponse.json(
      { error: "Enter a valid 17-character VIN (letters and numbers, excluding I, O, Q)." },
      { status: 400 }
    );
  }

  const decoded = await decodeVinViaNhtsa(vin);
  if (!decoded) {
    return NextResponse.json(
      { error: "Could not decode VIN via NHTSA VPIC right now." },
      { status: 404 }
    );
  }

  return NextResponse.json(decoded);
}
