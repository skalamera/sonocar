import { describe, expect, it } from "vitest";
import { EMPTY_VEHICLE, formatVehicleDisplayName } from "@/lib/models";
import {
  CL600_2003_PRESET,
  STRUTMASTERS_NOTE_SNIPPET,
  formatDossierForPrompt,
  hasAbcCoilConversion,
  matchVehicleDossier,
} from "@/lib/vehicleKnowledge";

describe("vehicleKnowledge", () => {
  it("matches 2003 CL 600 variants to the C215 M275 Biturbo dossier", () => {
    const d1 = matchVehicleDossier({
      ...EMPTY_VEHICLE,
      year: "2003",
      make: "Mercedes-Benz",
      model: "CL 600",
    });
    expect(d1?.id).toBe("mercedes-c215-cl600-m275");
    expect(d1?.engineCode).toContain("M275");

    const d2 = matchVehicleDossier({
      ...EMPTY_VEHICLE,
      year: "2003",
      make: "Mercedes",
      model: "CL600",
    });
    expect(d2?.id).toBe("mercedes-c215-cl600-m275");

    const formatted = formatDossierForPrompt(d1!);
    expect(formatted).toContain("ABC Pulsation Damper");
    expect(formatted).toContain("A2203270215");
  });

  it("returns null for unrelated vehicles", () => {
    expect(
      matchVehicleDossier({
        ...EMPTY_VEHICLE,
        year: "2015",
        make: "Honda",
        model: "Accord",
      })
    ).toBeNull();
    expect(matchVehicleDossier(EMPTY_VEHICLE)).toBeNull();
  });

  it("includes preset display name formatting cleanly", () => {
    expect(formatVehicleDisplayName(CL600_2003_PRESET)).toContain("2003 Mercedes-Benz CL 600");
  });

  it("switches to the coil-converted dossier when Strutmasters / ABC delete is noted", () => {
    const convertedCar = {
      ...CL600_2003_PRESET,
      notes: `${CL600_2003_PRESET.notes} · ${STRUTMASTERS_NOTE_SNIPPET}`,
    };
    expect(hasAbcCoilConversion(convertedCar)).toBe(true);

    const dossier = matchVehicleDossier(convertedCar);
    expect(dossier?.id).toBe("mercedes-c215-cl600-m275-coil");
    const promptText = formatDossierForPrompt(dossier!);
    expect(promptText).toContain("ABC REMOVED");
    expect(promptText).toContain("Do NOT diagnose factory ABC hydraulic struts");
    expect(promptText).toContain("Strutmasters / Coilover Top Strut Mounts");
    expect(promptText).not.toContain("A2203270215");
  });
});
