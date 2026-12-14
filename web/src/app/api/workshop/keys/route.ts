import { NextResponse } from "next/server";
import { listWorkshopLibraryKeys } from "@/lib/server/workshopLibrary";

export async function GET() {
  const result = await listWorkshopLibraryKeys();
  return NextResponse.json(result);
}
