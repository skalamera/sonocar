const RECALLS_BASE = "https://api.nhtsa.gov/recalls/recallsByVehicle";
const MODELS_BASE = "https://api.nhtsa.gov/vehicles/models";
const VPIC_DECODE_EXTENDED =
  "https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValuesExtended";

export interface DecodedVinVehicle {
  vin: string;
  year: string;
  make: string;
  model: string;
  trim: string;
  engine: string;
}

export interface VehicleRecallSummary {
  campaignNumber: string;
  reportDate: string;
  component: string;
  summary: string;
  consequence: string;
  remedy: string;
}

export function isValidVin(vin: string | null | undefined): boolean {
  if (!vin?.trim()) return false;
  const v = vin.trim().toUpperCase();
  return /^[A-HJ-NPR-Z0-9]{17}$/.test(v);
}

export async function decodeVinViaNhtsa(
  vin: string
): Promise<DecodedVinVehicle | null> {
  const cleanVin = vin.trim().toUpperCase();
  if (!isValidVin(cleanVin)) return null;

  try {
    const res = await fetch(
      `${VPIC_DECODE_EXTENDED}/${encodeURIComponent(cleanVin)}?format=json`,
      {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(6000),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      Results?: Record<string, string>[];
    };
    const row = data.Results?.[0];
    if (!row) return null;

    const make = String(row.Make ?? "").trim();
    const model = String(row.Model ?? "").trim();
    const year = String(row.ModelYear ?? "").trim();
    if (!make || !year) return null;

    const trim = String(row.Trim || row.Series || "").trim();
    const dispL = String(row.DisplacementL ?? "").trim();
    const cyl = String(row.EngineCylinders ?? "").trim();
    const turbo = String(row.Turbo ?? "").trim().toLowerCase();
    const modelCode = String(row.EngineModel ?? "").trim();

    const engineParts: string[] = [];
    if (dispL) {
      const num = Number.parseFloat(dispL);
      engineParts.push(
        Number.isFinite(num) ? `${num.toFixed(1)}L` : `${dispL}L`
      );
    }
    if (turbo.includes("yes") || turbo.includes("twin") || turbo.includes("bi")) {
      engineParts.push("Biturbo");
    }
    if (cyl) {
      engineParts.push(`V${cyl}`);
    }
    if (modelCode) {
      engineParts.push(`(${modelCode})`);
    }

    return {
      vin: cleanVin,
      year,
      make: formatMakeLabel(make),
      model,
      trim,
      engine: engineParts.join(" "),
    };
  } catch {
    return null;
  }
}

function formatMakeLabel(make: string): string {
  const upper = make.trim().toUpperCase();
  if (upper === "MERCEDES-BENZ") return "Mercedes-Benz";
  if (upper === "BMW") return "BMW";
  return make
    .trim()
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function norm(s: string): string {
  return s.trim().toUpperCase().replace(/\s+/g, " ");
}

async function fetchOfficialModels(
  make: string,
  modelYear: number
): Promise<string[]> {
  try {
    const params = new URLSearchParams({
      make: make.trim(),
      modelYear: String(modelYear),
      max: "100",
    });
    const res = await fetch(`${MODELS_BASE}?${params}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      results?: { vehicleModel?: string }[];
    };
    return (data.results ?? [])
      .map((r) => r.vehicleModel)
      .filter((m): m is string => Boolean(m && m.trim()));
  } catch {
    return [];
  }
}

function resolveModelForNhtsa(
  userModel: string,
  officialModels: string[]
): string {
  const u = norm(userModel);
  const uCompact = u.replace(/\s+/g, "");
  if (!u) return userModel.trim();

  const sorted = [
    ...new Set(officialModels.map((m) => m.trim()).filter(Boolean)),
  ].sort((a, b) => norm(b).length - norm(a).length);

  for (const raw of sorted) {
    const o = norm(raw);
    const oCompact = o.replace(/\s+/g, "");
    if (u === o || u.startsWith(`${o} `) || uCompact === oCompact) {
      return raw;
    }
  }
  return userModel.trim();
}

export async function fetchRecallsForVehicle(params: {
  vin?: string;
  make: string;
  model: string;
  year: string;
}): Promise<VehicleRecallSummary[]> {
  try {
    let make = params.make.trim();
    let model = params.model.trim();
    let yearNum = Number.parseInt(params.year.trim(), 10);

    if (params.vin && isValidVin(params.vin)) {
      const decoded = await decodeVinViaNhtsa(params.vin);
      if (decoded) {
        make = decoded.make || make;
        model = decoded.model || model;
        const parsedY = Number.parseInt(decoded.year, 10);
        if (Number.isFinite(parsedY)) yearNum = parsedY;
      }
    }

    if (!make || !model || !Number.isFinite(yearNum) || yearNum < 1900) {
      return [];
    }

    const officials = await fetchOfficialModels(make, yearNum);
    const candidates = new Set<string>();
    if (officials.length > 0) {
      candidates.add(resolveModelForNhtsa(model, officials));
    }
    candidates.add(model);
    if (/\s/.test(model)) {
      candidates.add(model.replace(/\s+/g, ""));
    }
    if (norm(model) === "CL600") {
      candidates.add("CL-CLASS");
      candidates.add("CL600");
    } else if (norm(model) === "CL 600") {
      candidates.add("CL600");
      candidates.add("CL-CLASS");
    }

    for (const candidate of candidates) {
      const query = new URLSearchParams({
        make,
        model: candidate,
        modelYear: String(yearNum),
      });
      const res = await fetch(`${RECALLS_BASE}?${query}`, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(5000),
      });
      const json = (await res.json().catch(() => null)) as {
        results?: {
          NHTSACampaignNumber?: string;
          ReportReceivedDate?: string;
          Component?: string;
          Summary?: string;
          Consequence?: string;
          Remedy?: string;
        }[];
      } | null;

      if (json?.results && json.results.length > 0) {
        return json.results.map((r) => ({
          campaignNumber: r.NHTSACampaignNumber ?? "",
          reportDate: r.ReportReceivedDate ?? "",
          component: r.Component ?? "General",
          summary: r.Summary ?? "",
          consequence: r.Consequence ?? "",
          remedy: r.Remedy ?? "",
        }));
      }
    }

    return [];
  } catch {
    return [];
  }
}
