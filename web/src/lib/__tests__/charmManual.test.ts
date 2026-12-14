import { describe, expect, it } from "vitest";
import {
  CL600_2003_CHARM_URL,
  expandDiagnosticTokens,
  extractMainHtml,
  htmlToCleanText,
  isValidCharmUrl,
  normalizeCharmVehicleBaseUrl,
  parseCharmLinks,
  resolveBuiltInCharmUrl,
  scoreTocEntry,
  tokenizeText,
} from "@/lib/server/charmManual";
import {
  formatWorkshopLabel,
  resolveDefaultWorkshopKey,
} from "@/lib/vehicleKnowledge";
import { EMPTY_VEHICLE } from "@/lib/models";

describe("charmManual SSRF and URL resolution", () => {
  it("accepts valid charm.li vehicle URLs and rejects unsafe or reserved URLs", () => {
    expect(isValidCharmUrl(CL600_2003_CHARM_URL)).toBe(true);
    expect(
      isValidCharmUrl(
        `${CL600_2003_CHARM_URL}Repair%20and%20Diagnosis/Steering%20and%20Suspension/`
      )
    ).toBe(true);

    expect(isValidCharmUrl("http://charm.li/Mercedes%20Benz/2003/CL%20600/")).toBe(
      false
    );
    expect(isValidCharmUrl("https://evil.example/Mercedes%20Benz/2003/")).toBe(
      false
    );
    expect(isValidCharmUrl("https://charm.li/images/foo.png")).toBe(false);
    expect(isValidCharmUrl("https://charm.li/hyperlink/Mercedes/")).toBe(false);
    expect(isValidCharmUrl("https://charm.li/Mercedes/../etc/passwd")).toBe(
      false
    );
    expect(isValidCharmUrl("https://charm.li/Mercedes/?q=1")).toBe(false);
  });

  it("normalizes subpaths to vehicle root and resolves CL 600 presets", () => {
    expect(
      normalizeCharmVehicleBaseUrl(
        `${CL600_2003_CHARM_URL}Repair%20and%20Diagnosis/Maintenance/Drive%20Belt/`
      )
    ).toBe(CL600_2003_CHARM_URL);

    expect(resolveBuiltInCharmUrl("2003 Mercedes-Benz CL 600")).toBe(
      CL600_2003_CHARM_URL
    );
    expect(resolveBuiltInCharmUrl("215.376")).toBe(CL600_2003_CHARM_URL);
    expect(resolveBuiltInCharmUrl(CL600_2003_CHARM_URL)).toBe(
      CL600_2003_CHARM_URL
    );
    expect(resolveBuiltInCharmUrl("2015 Honda Accord")).toBeNull();
  });

  it("formats concise workshop badge labels and auto-resolves saved 2003 CL 600 profiles", () => {
    expect(formatWorkshopLabel(CL600_2003_CHARM_URL)).toContain(
      "CHARM: 2003 CL 600"
    );
    expect(
      resolveDefaultWorkshopKey({
        ...EMPTY_VEHICLE,
        year: "2003",
        make: "Mercedes-Benz",
        model: "CL 600",
      })
    ).toBe(CL600_2003_CHARM_URL);
  });
});

describe("charmManual HTML parsing and scoring", () => {
  it("extracts main content and filters breadcrumbs, external lemon banners, and asset links", () => {
    const sampleHtml = `<!DOCTYPE html>
<html><body>
<div class='theme-colors header'><a href='/'>Home</a> <a href='/Mercedes%20Benz/2003/'>2003</a></div>
<div class='lemon-message'><a href='https://lemon-manuals.la'>lemon</a><a href='javascript:void(0)'>hide</a></div>
<div class='main'>
<h1>Drive Belt Tensioner</h1>
<button id='expand-all'>Expand All</button>
<ul>
  <li><a href='Service%20and%20Repair/AR13.25-P-3200L/'>AR13.25-P-3200L Remove/Install Poly V-Belt Tensioning Device</a></li>
  <li><a href='/hyperlink/Mercedes%20Benz/foo'>internal hyperlink</a></li>
  <li><a href='https://lemon-manuals.org.ua'>external</a></li>
</ul>
<p>Lock tensioning pulley (4) with drift (6) diameter <b>5 mm</b>.<br>Tighten bolt to 25 Nm.</p>
<div class='oxe-image'><img src='/images/123.png'></div>
</div>
<div class='theme-colors footer'><a href='/about.html'>About</a></div>
</body></html>`;

    const main = extractMainHtml(sampleHtml);
    expect(main).not.toContain("About</a>");

    const base = `${CL600_2003_CHARM_URL}Repair%20and%20Diagnosis/Engine/Drive%20Belt%20Tensioner/`;
    const links = parseCharmLinks(main, base);
    expect(links).toHaveLength(1);
    expect(links[0].title).toContain("AR13.25-P-3200L");
    expect(links[0].url).toBe(
      `${base}Service%20and%20Repair/AR13.25-P-3200L/`
    );

    const text = htmlToCleanText(main);
    expect(text).toContain("Drive Belt Tensioner");
    expect(text).toContain("diameter 5 mm.");
    expect(text).toContain("Tighten bolt to 25 Nm.");
    expect(text).not.toContain("Expand All");
  });

  it("ranks suspension accumulator and belt tensioner entries accurately for diagnostic symptoms", () => {
    const whineQueryTokens = tokenizeText(
      "Engine Bay ABC hydraulic whine pulsation damper accumulator 620 Hz"
    );
    const whineExpanded = expandDiagnosticTokens(whineQueryTokens);

    const accumScore = scoreTocEntry(
      {
        relativePath:
          "Steering%20and%20Suspension/Suspension/Suspension%20Control%20(%20Automatic%20-%20Electronic%20)/Accumulator/",
        title: "Accumulator",
      },
      whineQueryTokens,
      whineExpanded
    );
    const gloveboxScore = scoreTocEntry(
      {
        relativePath:
          "Relays%20and%20Modules/Relays%20and%20Modules%20-%20Body/Glove%20Box%20Light/",
        title: "Glove Box Light",
      },
      whineQueryTokens,
      whineExpanded
    );
    expect(accumScore).toBeGreaterThan(gloveboxScore);

    const beltTokens = tokenizeText("serpentine belt tensioner squeal pulley");
    const beltExpanded = expandDiagnosticTokens(beltTokens);
    const beltScore = scoreTocEntry(
      {
        relativePath:
          "Engine%2C%20Cooling%20and%20Exhaust/Engine/Drive%20Belts%2C%20Mounts%2C%20Brackets%20and%20Accessories/Drive%20Belt%20Tensioner/",
        title: "Drive Belt Tensioner",
      },
      beltTokens,
      beltExpanded
    );
    expect(beltScore).toBeGreaterThan(8);
  });

  it("suppresses Active Body Control paths when excludeAbc is active", () => {
    const tokens = tokenizeText("wheel well clunk over bumps control arm ball joint");
    const expanded = expandDiagnosticTokens(tokens);

    const abcScore = scoreTocEntry(
      {
        relativePath:
          "Steering%20and%20Suspension/Suspension/Suspension%20Control%20(%20Automatic%20-%20Electronic%20)/Accumulator/",
        title: "Accumulator",
      },
      tokens,
      expanded,
      { excludeAbc: true }
    );
    const armScore = scoreTocEntry(
      {
        relativePath:
          "Steering%20and%20Suspension/Suspension/Control%20Arm/",
        title: "Control Arm",
      },
      tokens,
      expanded,
      { excludeAbc: true }
    );

    expect(abcScore).toBeLessThan(0);
    expect(armScore).toBeGreaterThan(abcScore);
  });
});
