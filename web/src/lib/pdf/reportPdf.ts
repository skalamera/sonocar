import { jsPDF } from "jspdf";
import {
  DRIVING_CONDITIONS,
  RECORDING_ZONES,
  URGENCY_LABELS,
  formatVehicleDisplayName,
  formatVehicleSummaryLine,
  isAudioMimeType,
  type AcousticTelemetry,
  type DiagnosticReport,
  type DiagnosticSession,
  type ProbableCause,
  type TroubleshootingStep,
  type UrgencyLevel,
} from "@/lib/models";

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN = 32;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2; // 548pt
const TOP_START_Y = 28;
const BOTTOM_LIMIT_Y = PAGE_HEIGHT - 44;

type RGB = readonly [number, number, number];

const C_VOID: RGB = [6, 9, 15];
const C_SURFACE: RGB = [14, 20, 31];
const C_ELEVATED: RGB = [21, 30, 46];
const C_BORDER: RGB = [30, 43, 62];
const C_CYAN: RGB = [0, 229, 255];
const C_BLUE: RGB = [56, 189, 248];
const C_EMERALD: RGB = [16, 185, 129];
const C_AMBER: RGB = [251, 191, 36];
const C_ORANGE: RGB = [251, 146, 60];
const C_CRIMSON: RGB = [244, 63, 94];
const C_TEXT_PRIMARY: RGB = [248, 250, 252];
const C_TEXT_SECONDARY: RGB = [148, 163, 184];
const C_TEXT_MUTED: RGB = [100, 116, 139];

export function pdfSafeText(input: string): string {
  return (input || "")
    .replace(/→/g, "->")
    .replace(/←/g, "<-")
    .replace(/↔/g, "<->")
    .replace(/[✓✔]/g, "[x]")
    .replace(/[•·]/g, (m) => (m === "•" ? "-" : " - "))
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[—–]/g, "-")
    .replace(/…/g, "...")
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, "")
    .replace(/\r/g, "");
}

export function buildPdfFileName(session: DiagnosticSession): string {
  const raw = formatVehicleDisplayName(session.vehicle);
  const slug =
    raw.toLowerCase() === "unspecified vehicle"
      ? ""
      : raw
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 42);

  const d = new Date(session.createdAtMs || Date.now());
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const dateStr = `${yyyy}${mm}${dd}`;

  return slug
    ? `SonoCar-${slug}-${dateStr}.pdf`
    : `SonoCar-Diagnostic-Report-${dateStr}.pdf`;
}

export function generateReportPdfBytes(session: DiagnosticSession): Uint8Array {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "pt",
    format: "letter",
    compress: true,
  });

  const renderer = new WebPdfRenderer(doc, session);
  renderer.render();

  const out = doc.output("arraybuffer");
  return new Uint8Array(out);
}

export function generateReportPdfBlob(session: DiagnosticSession): {
  blob: Blob;
  fileName: string;
} {
  const bytes = generateReportPdfBytes(session);
  return {
    blob: new Blob([bytes.buffer as ArrayBuffer], { type: "application/pdf" }),
    fileName: buildPdfFileName(session),
  };
}

class WebPdfRenderer {
  private doc: jsPDF;
  private session: DiagnosticSession;
  private y = TOP_START_Y;
  private pageCount = 0;
  private dateFormatted: string;

  constructor(doc: jsPDF, session: DiagnosticSession) {
    this.doc = doc;
    this.session = session;
    this.dateFormatted = new Date(
      session.createdAtMs || Date.now()
    ).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }

  render() {
    this.initPageChrome(true);
    this.drawBrandHeader();
    this.drawVehicleHeroCard();

    const report = this.session.report;
    const extraAtts = this.session.extraAttachments ?? [];
    const extraNotes = (this.session.additionalNotes ?? []).filter((n) =>
      n?.trim()
    );
    const hasVideoEvidence =
      !isAudioMimeType(this.session.mimeType, this.session.fileName) ||
      extraAtts.some((a) => !isAudioMimeType(a.mimeType, a.fileName));

    if (report) {
      this.drawUrgencyBanner(report);
      if ((report.timeline_moments ?? []).length > 0) {
        this.drawTimelineCard(report);
      }
    }

    if (extraAtts.length > 0 || extraNotes.length > 0) {
      const bullets = [
        ...extraAtts.map((a) => {
          const kind = isAudioMimeType(a.mimeType, a.fileName)
            ? "Audio"
            : "Video";
          return `${kind}: ${a.fileName}${a.acousticSummary ? ` (${a.acousticSummary})` : ""}`;
        }),
        ...extraNotes.map((n, idx) => `Note ${idx + 1}: ${n.trim()}`),
      ];
      this.drawBulletsCard("SUPPLEMENTAL EVIDENCE", C_CYAN, null, bullets);
    }

    if (this.session.telemetry) {
      this.drawTelemetryCard(this.session.telemetry);
      const localHints = this.session.telemetry.localAcousticHints ?? [];
      if (!report && localHints.length > 0) {
        this.drawBulletsCard(
          "ON-DEVICE ACOUSTIC OBSERVATIONS",
          C_CYAN,
          null,
          localHints
        );
      }
    }

    if (report) {
      const causes = report.probable_causes ?? [];
      if (causes.length > 0) {
        this.drawSectionEyebrow("PROBABLE CAUSES", C_CYAN);
        for (const cause of causes) {
          this.drawProbableCauseCard(cause, hasVideoEvidence);
        }
      }

      this.drawAudioAnalysisCard(report);
      this.drawBulletsCard(
        "VISUAL OBSERVATIONS",
        C_BLUE,
        report.visual_summary ?? "",
        report.visual_observations ?? []
      );

      const steps = report.troubleshooting_steps ?? [];
      const checkedSteps = this.session.checkedSteps ?? [];
      if (steps.length > 0) {
        this.drawSectionEyebrow("TROUBLESHOOTING CHECKLIST", C_CYAN);
        for (const step of steps) {
          this.drawStepCard(step, checkedSteps.includes(step.step_number));
        }
      }

      const tips = report.follow_up_recording_tips ?? [];
      if (tips.length > 0) {
        this.drawBulletsCard(
          "NEXT CLIP RECOMMENDATIONS",
          C_CYAN,
          null,
          tips
        );
      }
    }

    const chatMessages = this.session.chatMessages ?? [];
    if (chatMessages.length > 0) {
      this.drawSectionEyebrow("ASK MECHANIC TRANSCRIPT", C_BLUE);
      for (const msg of chatMessages) {
        this.drawChatBubble(msg.role === "user", msg.text ?? "");
      }
    }

    // Stamp Page X of Y footer across every page
    const totalPages = this.pageCount;
    for (let p = 1; p <= totalPages; p++) {
      this.doc.setPage(p);
      this.doc.setDrawColor(...C_BORDER);
      this.doc.setLineWidth(0.8);
      this.doc.line(MARGIN, PAGE_HEIGHT - 32, PAGE_WIDTH - MARGIN, PAGE_HEIGHT - 32);

      this.doc.setFont("helvetica", "normal");
      this.doc.setFontSize(8.5);
      this.doc.setTextColor(...C_TEXT_MUTED);
      this.doc.text(
        pdfSafeText("SonoCar Acoustic & Visual Diagnostics"),
        MARGIN,
        PAGE_HEIGHT - 16
      );
      this.doc.text(
        pdfSafeText(`Page ${p} of ${totalPages}  -  ${this.dateFormatted}`),
        PAGE_WIDTH - MARGIN,
        PAGE_HEIGHT - 16,
        { align: "right" }
      );
    }
  }

  private initPageChrome(isFirst = false) {
    if (!isFirst) {
      this.doc.addPage("letter", "portrait");
    }
    this.pageCount += 1;

    // Full-bleed VoidBlack fill
    this.doc.setFillColor(...C_VOID);
    this.doc.rect(0, 0, PAGE_WIDTH, PAGE_HEIGHT, "F");

    // Top Electric Cyan -> Blue accent bar
    this.doc.setFillColor(...C_CYAN);
    this.doc.rect(0, 0, PAGE_WIDTH * 0.55, 3.5, "F");
    this.doc.setFillColor(...C_BLUE);
    this.doc.rect(PAGE_WIDTH * 0.55, 0, PAGE_WIDTH * 0.45, 3.5, "F");

    this.y = TOP_START_Y;
  }

  private ensureSpace(neededHeight: number) {
    if (this.y + neededHeight > BOTTOM_LIMIT_Y && this.y > TOP_START_Y + 4) {
      this.initPageChrome(false);
    }
  }

  private drawBrandHeader() {
    this.ensureSpace(46);

    // Logo badge
    this.drawCard(MARGIN, this.y, 34, 34, 9, C_ELEVATED, C_CYAN);
    const barHeights = [8, 16, 22, 14, 9];
    this.doc.setFillColor(...C_CYAN);
    barHeights.forEach((h, idx) => {
      const bx = MARGIN + 7 + idx * 4.2;
      const by = this.y + 17 - h / 2;
      this.doc.roundedRect(bx, by, 2.4, h, 1.2, 1.2, "F");
    });

    this.doc.setFont("helvetica", "bold");
    this.doc.setFontSize(17);
    this.doc.setTextColor(...C_TEXT_PRIMARY);
    this.doc.text("SONOCAR", MARGIN + 44, this.y + 16);

    this.doc.setFontSize(8.5);
    this.doc.setTextColor(...C_CYAN);
    this.doc.text("DIAGNOSTIC REPORT", MARGIN + 44, this.y + 29);

    this.doc.setFont("helvetica", "normal");
    this.doc.setFontSize(9);
    this.doc.setTextColor(...C_TEXT_SECONDARY);
    this.doc.text(pdfSafeText(this.dateFormatted), PAGE_WIDTH - MARGIN, this.y + 21, {
      align: "right",
    });

    this.y += 46;
  }

  private drawVehicleHeroCard() {
    const pad = 14;
    const hasThumb = Boolean(this.session.thumbnailDataUrl);
    const thumbSize = 68;
    const leftOffset = hasThumb ? thumbSize + 12 : 0;
    const textWidth = CONTENT_WIDTH - pad * 2 - leftOffset;

    const titleLines = this.wrapText(
      formatVehicleDisplayName(this.session.vehicle),
      textWidth,
      15,
      "bold"
    );
    const subLines = this.wrapText(
      formatVehicleSummaryLine(this.session.vehicle),
      textWidth,
      10,
      "normal"
    );

    const zoneLabel =
      RECORDING_ZONES.find((z) => z.id === this.session.context.zone)?.label ??
      this.session.context.zone;

    const chips: { label: string; color: RGB }[] = [
      { label: zoneLabel, color: C_CYAN },
    ];
    if (this.session.modelUsed) {
      chips.push({ label: this.session.modelUsed, color: C_BLUE });
    }
    if (this.session.telemetry?.windFilterApplied) {
      chips.push({ label: "Road / Wind Filter Applied", color: C_CYAN });
    }
    if (this.session.telemetry?.windClippingDetected) {
      chips.push({ label: "Wind Clipping Detected", color: C_AMBER });
    }
    for (const cId of this.session.context?.conditions ?? []) {
      const lbl =
        DRIVING_CONDITIONS.find((d) => d.id === cId)?.label ?? cId;
      chips.push({ label: lbl, color: C_BLUE });
    }

    const chipsH = this.measureChipRowsHeight(chips, textWidth);
    const notes = (this.session.context?.notes ?? "").trim();
    const notesLines = notes
      ? this.wrapText(`Notes: ${notes}`, CONTENT_WIDTH - pad * 2, 9.5, "normal")
      : [];

    const rightH =
      titleLines.length * 18 + 3 + subLines.length * 13 + 8 + chipsH;
    const topH = Math.max(hasThumb ? thumbSize : 0, rightH);
    const totalH =
      pad +
      topH +
      (notesLines.length > 0 ? 10 + notesLines.length * 12.5 : 0) +
      pad;

    this.ensureSpace(totalH);
    const cardTop = this.y;
    this.drawCard(MARGIN, cardTop, CONTENT_WIDTH, totalH, 14, C_SURFACE, C_CYAN);

    if (hasThumb && this.session.thumbnailDataUrl) {
      try {
        const dataUrl = this.session.thumbnailDataUrl;
        const fmt = dataUrl.includes("image/png") ? "PNG" : "JPEG";
        this.doc.addImage(
          dataUrl,
          fmt,
          MARGIN + pad,
          cardTop + pad,
          thumbSize,
          thumbSize,
          undefined,
          "FAST"
        );
        this.doc.setDrawColor(...C_BORDER);
        this.doc.setLineWidth(1);
        this.doc.rect(MARGIN + pad, cardTop + pad, thumbSize, thumbSize, "S");
      } catch {
        this.drawCard(
          MARGIN + pad,
          cardTop + pad,
          thumbSize,
          thumbSize,
          10,
          C_ELEVATED,
          C_BORDER
        );
      }
    }

    let ty = cardTop + pad + 12;
    const tx = MARGIN + pad + leftOffset;
    this.drawWrappedLines(titleLines, tx, ty, 15, "bold", C_TEXT_PRIMARY, 18);
    ty += titleLines.length * 18 + 2;
    this.drawWrappedLines(subLines, tx, ty, 10, "normal", C_TEXT_SECONDARY, 13);
    ty += subLines.length * 13 + 4;
    this.drawChipRows(chips, tx, ty, textWidth);

    if (notesLines.length > 0) {
      this.drawWrappedLines(
        notesLines,
        MARGIN + pad,
        cardTop + pad + topH + 14,
        9.5,
        "normal",
        C_TEXT_SECONDARY,
        12.5
      );
    }

    this.y = cardTop + totalH + 12;
  }

  private drawUrgencyBanner(report: DiagnosticReport) {
    const pad = 16;
    const innerW = CONTENT_WIDTH - pad * 2;
    const uColor = urgencyColor(report.urgency_level);
    const headLines = this.wrapText(
      report.headline || "Diagnostic Report",
      innerW,
      15.5,
      "bold"
    );
    const verdictLines = report.driveability_verdict
      ? this.wrapText(report.driveability_verdict, innerW, 10.5, "normal")
      : [];

    const headerRowH = 22;
    const totalH =
      pad +
      headerRowH +
      10 +
      headLines.length * 19 +
      (verdictLines.length > 0 ? 6 + verdictLines.length * 14 : 0) +
      pad;

    this.ensureSpace(totalH);
    const cardTop = this.y;
    this.drawCard(MARGIN, cardTop, CONTENT_WIDTH, totalH, 16, C_SURFACE, uColor);

    const pillLabel = pdfSafeText(
      (URGENCY_LABELS[report.urgency_level] ?? "Service Soon").toUpperCase()
    );
    this.doc.setFont("helvetica", "bold");
    this.doc.setFontSize(9);
    const pillW = this.doc.getTextWidth(pillLabel) + 26;
    this.drawCard(
      MARGIN + pad,
      cardTop + pad,
      pillW,
      headerRowH,
      8,
      blendDark(uColor, 0.2),
      uColor
    );
    this.doc.setFillColor(...uColor);
    this.doc.circle(MARGIN + pad + 11, cardTop + pad + headerRowH / 2, 3, "F");
    this.doc.setTextColor(...uColor);
    this.doc.text(
      pillLabel,
      MARGIN + pad + 18,
      cardTop + pad + headerRowH / 2 + 3
    );

    if (report.pinpointed_source_area) {
      this.doc.setFont("helvetica", "bold");
      this.doc.setFontSize(10);
      this.doc.setTextColor(...C_CYAN);
      const maxSrcW = innerW - pillW - 10;
      const src = this.elideText(
        report.pinpointed_source_area,
        maxSrcW
      );
      this.doc.text(
        src,
        MARGIN + CONTENT_WIDTH - pad,
        cardTop + pad + headerRowH / 2 + 3,
        { align: "right" }
      );
    }

    let cy = cardTop + pad + headerRowH + 22;
    this.drawWrappedLines(headLines, MARGIN + pad, cy, 15.5, "bold", C_TEXT_PRIMARY, 19);
    cy += headLines.length * 19 + 4;
    if (verdictLines.length > 0) {
      this.drawWrappedLines(
        verdictLines,
        MARGIN + pad,
        cy,
        10.5,
        "normal",
        C_TEXT_SECONDARY,
        14
      );
    }

    this.y = cardTop + totalH + 12;
  }

  private drawTimelineCard(report: DiagnosticReport) {
    const pad = 14;
    const innerW = CONTENT_WIDTH - pad * 2;
    const items = (report.timeline_moments ?? []).slice(0, 8).map((m) => {
      const badge = `${formatSec(m.timestamp_sec)} - ${m.label}`;
      const detailLines = this.wrapText(
        m.detail,
        innerW - 118,
        9.5,
        "normal"
      );
      const rowH = Math.max(22, detailLines.length * 12.5);
      return { badge, detailLines, rowH };
    });

    const totalH =
      pad +
      20 +
      items.reduce((acc, it) => acc + it.rowH + 8, 0) +
      pad -
      4;
    this.ensureSpace(totalH);

    const cardTop = this.y;
    this.drawCard(MARGIN, cardTop, CONTENT_WIDTH, totalH, 14, C_SURFACE, C_BORDER);
    this.drawEyebrowInCard("KEY TIMELINE MOMENTS", C_CYAN, MARGIN + pad, cardTop + pad);

    let cy = cardTop + pad + 20;
    for (const item of items) {
      this.doc.setFont("helvetica", "bold");
      this.doc.setFontSize(8.5);
      const safeBadge = pdfSafeText(item.badge);
      const bw = Math.min(110, this.doc.getTextWidth(safeBadge) + 16);
      this.drawCard(MARGIN + pad, cy, bw, 19, 9.5, C_ELEVATED, C_CYAN);
      this.doc.setTextColor(...C_CYAN);
      this.doc.text(
        this.elideText(safeBadge, bw - 12),
        MARGIN + pad + 8,
        cy + 12.5
      );
      this.drawWrappedLines(
        item.detailLines,
        MARGIN + pad + 118,
        cy + 11,
        9.5,
        "normal",
        C_TEXT_SECONDARY,
        12.5
      );
      cy += item.rowH + 8;
    }

    this.y = cardTop + totalH + 12;
  }

  private drawTelemetryCard(telemetry: AcousticTelemetry) {
    const pad = 14;
    const innerW = CONTENT_WIDTH - pad * 2;
    const halfW = (innerW - 12) / 2;
    const chartH = 74;
    const tileH = 44;
    const totalH = pad + 20 + 16 + chartH + 22 + tileH + pad;

    this.ensureSpace(totalH);
    const cardTop = this.y;
    this.drawCard(MARGIN, cardTop, CONTENT_WIDTH, totalH, 14, C_SURFACE, C_BORDER);
    this.drawEyebrowInCard(
      "ON-DEVICE ACOUSTIC TELEMETRY",
      C_CYAN,
      MARGIN + pad,
      cardTop + pad
    );

    const subY = cardTop + pad + 18;
    const waveLeft = MARGIN + pad;
    this.doc.setFont("helvetica", "bold");
    this.doc.setFontSize(8);
    this.doc.setTextColor(...C_TEXT_MUTED);
    this.doc.text("WAVEFORM ENVELOPE", waveLeft, subY + 10);
    this.drawCard(waveLeft, subY + 15, halfW, chartH, 10, C_ELEVATED, C_BORDER);
    this.drawWaveformBars(waveLeft, subY + 15, halfW, chartH, telemetry);

    const specLeft = waveLeft + halfW + 12;
    this.doc.setFont("helvetica", "bold");
    this.doc.setFontSize(8);
    this.doc.setTextColor(...C_TEXT_MUTED);
    this.doc.text("32-BAND FFT SPECTRUM", specLeft, subY + 10);
    this.drawCard(specLeft, subY + 15, halfW, chartH, 10, C_ELEVATED, C_BORDER);
    this.drawSpectrumBars(specLeft, subY + 15, halfW, chartH, telemetry);

    const tileY = subY + 15 + chartH + 12;
    const tileGap = 8;
    const tileW = (innerW - tileGap * 3) / 4;
    const domFreq = Number.isFinite(telemetry.dominantFrequencyHz)
      ? Math.round(telemetry.dominantFrequencyHz)
      : 0;
    const centFreq = Number.isFinite(telemetry.spectralCentroidHz)
      ? Math.round(telemetry.spectralCentroidHz)
      : 0;
    const peakDb = Number.isFinite(telemetry.peakDbFs)
      ? Math.round(telemetry.peakDbFs)
      : -96;
    const rmsDb = Number.isFinite(telemetry.rmsDbFs)
      ? Math.round(telemetry.rmsDbFs)
      : -96;
    const tiles: [string, string][] = [
      ["DOMINANT PITCH", `${domFreq} Hz`],
      [
        "CADENCE",
        telemetry.isRhythmic && telemetry.estimatedPulseHz !== null
          ? `${telemetry.estimatedPulseHz} Hz`
          : "Continuous",
      ],
      ["CENTROID", `${centFreq} Hz`],
      ["PEAK / RMS", `${peakDb} / ${rmsDb} dB`],
    ];

    tiles.forEach(([label, val], idx) => {
      const tx = MARGIN + pad + idx * (tileW + tileGap);
      this.drawCard(tx, tileY, tileW, tileH, 10, C_ELEVATED, C_BORDER);
      this.doc.setFont("helvetica", "bold");
      this.doc.setFontSize(7.2);
      this.doc.setTextColor(...C_TEXT_MUTED);
      this.doc.text(label, tx + 8, tileY + 15);

      this.doc.setFontSize(10.5);
      this.doc.setTextColor(...C_TEXT_PRIMARY);
      this.doc.text(this.elideText(val, tileW - 14), tx + 8, tileY + 32);
    });

    this.y = cardTop + totalH + 12;
  }

  private drawWaveformBars(
    x: number,
    y: number,
    w: number,
    h: number,
    telemetry: AcousticTelemetry
  ) {
    const env = telemetry.waveformEnvelope ?? [];
    if (env.length === 0) return;
    const padX = 8;
    const padY = 10;
    const usableW = w - padX * 2;
    const usableH = h - padY * 2 - 10;
    const centerY = y + padY + usableH / 2;
    const step = usableW / env.length;
    const barW = Math.max(1.5, step * 0.6);

    this.doc.setFillColor(...C_CYAN);
    env.forEach((amp, idx) => {
      const safeAmp = Number.isFinite(amp) ? amp : 0;
      const norm = Math.max(0.05, Math.min(1, safeAmp));
      const bh = Math.max(3, norm * usableH);
      const bx = x + padX + idx * step;
      this.doc.roundedRect(bx, centerY - bh / 2, barW, bh, 1.2, 1.2, "F");
    });

    this.doc.setFont("helvetica", "normal");
    this.doc.setFontSize(7.2);
    this.doc.setTextColor(...C_TEXT_MUTED);
    this.doc.text("0:00", x + padX, y + h - 5);
    this.doc.text(
      formatSec(telemetry.durationMs / 1000),
      x + w - padX,
      y + h - 5,
      { align: "right" }
    );
  }

  private drawSpectrumBars(
    x: number,
    y: number,
    w: number,
    h: number,
    telemetry: AcousticTelemetry
  ) {
    const bands = telemetry.spectrumBands ?? [];
    if (bands.length === 0) return;
    const padX = 8;
    const padTop = 10;
    const bottomBase = y + h - 16;
    const usableW = w - padX * 2;
    const usableH = bottomBase - (y + padTop);
    const step = usableW / bands.length;
    const barW = Math.max(2, step * 0.62);

    bands.forEach((v, idx) => {
      const safeV = Number.isFinite(v) ? v : 0;
      const norm = Math.max(0.04, Math.min(1, safeV));
      const bh = Math.max(2.5, norm * usableH);
      const bx = x + padX + idx * step;
      const ratio = idx / Math.max(1, bands.length - 1);
      const col: RGB = [
        Math.round(C_CYAN[0] + (C_BLUE[0] - C_CYAN[0]) * ratio),
        Math.round(C_CYAN[1] + (C_BLUE[1] - C_CYAN[1]) * ratio),
        Math.round(C_CYAN[2] + (C_BLUE[2] - C_CYAN[2]) * ratio),
      ];
      this.doc.setFillColor(...col);
      this.doc.roundedRect(bx, bottomBase - bh, barW, bh, 1.2, 1.2, "F");
    });

    const lowPct = Number.isFinite(telemetry.lowBandRatio)
      ? Math.round(telemetry.lowBandRatio * 100)
      : 0;
    const midPct = Number.isFinite(telemetry.midBandRatio)
      ? Math.round(telemetry.midBandRatio * 100)
      : 0;
    const highPct = Number.isFinite(telemetry.highBandRatio)
      ? Math.round(telemetry.highBandRatio * 100)
      : 0;
    this.doc.setFont("helvetica", "bold");
    this.doc.setFontSize(7.2);
    this.doc.setTextColor(...C_BLUE);
    this.doc.text(
      `Low ${lowPct}% - Mid ${midPct}% - High ${highPct}%`,
      x + padX,
      y + h - 5
    );
  }

  private drawProbableCauseCard(cause: ProbableCause, hasVideoEvidence: boolean) {
    const pad = 14;
    const innerW = CONTENT_WIDTH - pad * 2;
    const pct = Math.max(0, Math.min(100, cause.likelihood_percent ?? 50));

    const causeName = cause.name || "Candidate Cause";
    const causeSystem = cause.system || "Vehicle System";
    const causeExp = cause.explanation || "";
    const audioText = (cause.audio_evidence ?? "").trim();
    const rawVisualText = (cause.visual_evidence ?? "").trim();
    const showVisual =
      Boolean(rawVisualText) &&
      (hasVideoEvidence || !rawVisualText.toLowerCase().startsWith("n/a"));

    const titleLines = this.wrapText(causeName, innerW - 60, 12.5, "bold");
    const expLines = this.wrapText(causeExp, innerW, 9.8, "normal");
    const audioLines = audioText
      ? this.wrapText(`Audio cue: ${audioText}`, innerW - 16, 9.2, "normal")
      : [];
    const visualLines = showVisual
      ? this.wrapText(`Visual cue: ${rawVisualText}`, innerW - 16, 9.2, "normal")
      : [];

    const evH =
      (audioLines.length > 0 ? audioLines.length * 12 + 6 : 0) +
      (visualLines.length > 0 ? visualLines.length * 12 + 6 : 0);

    const totalH =
      pad +
      14 +
      titleLines.length * 15.5 +
      10 +
      5 +
      10 +
      expLines.length * 13 +
      (evH > 0 ? 10 + evH + 8 : 0) +
      12 +
      26 +
      pad;

    this.ensureSpace(totalH);
    const cardTop = this.y;
    this.drawCard(MARGIN, cardTop, CONTENT_WIDTH, totalH, 14, C_SURFACE, C_BORDER);

    let cy = cardTop + pad;
    this.doc.setFont("helvetica", "bold");
    this.doc.setFontSize(8);
    this.doc.setTextColor(...C_CYAN);
    this.doc.text(pdfSafeText(causeSystem.toUpperCase()), MARGIN + pad, cy + 9);

    const pctText = `${pct}%`;
    this.doc.setFontSize(10.5);
    const pw = this.doc.getTextWidth(pctText) + 16;
    this.drawCard(
      MARGIN + CONTENT_WIDTH - pad - pw,
      cy,
      pw,
      20,
      8,
      blendDark(C_CYAN, 0.16),
      C_CYAN
    );
    this.doc.setTextColor(...C_CYAN);
    this.doc.text(pctText, MARGIN + CONTENT_WIDTH - pad - pw + 8, cy + 13.5);

    cy += 24;
    this.drawWrappedLines(titleLines, MARGIN + pad, cy, 12.5, "bold", C_TEXT_PRIMARY, 15.5);
    cy += titleLines.length * 15.5 + 2;

    this.drawCard(MARGIN + pad, cy, innerW, 5, 2.5, C_ELEVATED, null);
    const fillW = Math.max(5, innerW * (pct / 100));
    this.doc.setFillColor(...C_CYAN);
    this.doc.roundedRect(MARGIN + pad, cy, fillW, 5, 2.5, 2.5, "F");
    cy += 18;

    this.drawWrappedLines(expLines, MARGIN + pad, cy, 9.8, "normal", C_TEXT_SECONDARY, 13);
    cy += expLines.length * 13 + 4;

    if (evH > 0) {
      this.drawCard(MARGIN + pad, cy, innerW, evH + 8, 10, C_ELEVATED, C_BORDER);
      let ey = cy + 14;
      if (audioLines.length > 0) {
        this.drawWrappedLines(
          audioLines,
          MARGIN + pad + 8,
          ey,
          9.2,
          "normal",
          C_TEXT_PRIMARY,
          12
        );
        ey += audioLines.length * 12 + 6;
      }
      if (visualLines.length > 0) {
        this.drawWrappedLines(
          visualLines,
          MARGIN + pad + 8,
          ey,
          9.2,
          "normal",
          C_TEXT_PRIMARY,
          12
        );
      }
      cy += evH + 18;
    }

    this.doc.setDrawColor(...C_BORDER);
    this.doc.setLineWidth(1);
    this.doc.line(MARGIN + pad, cy, MARGIN + pad + innerW, cy);
    cy += 8;
    const colW = innerW / 3;
    this.drawCostPair("DIY Parts", cause.diy_cost_range || "--", MARGIN + pad, cy, colW);
    this.drawCostPair(
      "Shop Total",
      cause.shop_cost_range || "--",
      MARGIN + pad + colW,
      cy,
      colW
    );
    this.drawCostPair(
      "Difficulty",
      cause.difficulty || "Moderate",
      MARGIN + pad + colW * 2,
      cy,
      colW
    );

    this.y = cardTop + totalH + 10;
  }

  private drawCostPair(
    label: string,
    value: string,
    x: number,
    yPos: number,
    maxW: number
  ) {
    this.doc.setFont("helvetica", "normal");
    this.doc.setFontSize(8);
    this.doc.setTextColor(...C_TEXT_MUTED);
    this.doc.text(label, x, yPos + 8);

    this.doc.setFont("helvetica", "bold");
    this.doc.setFontSize(9.8);
    this.doc.setTextColor(...C_TEXT_PRIMARY);
    this.doc.text(this.elideText(value, maxW - 8), x, yPos + 20);
  }

  private drawAudioAnalysisCard(report: DiagnosticReport) {
    const pad = 14;
    const innerW = CONTENT_WIDTH - pad * 2;
    const sumLines = this.wrapText(
      report.audio_summary || "No audio summary returned.",
      innerW,
      10,
      "normal"
    );
    const tags = (report.audio_characteristics ?? [])
      .slice(0, 8)
      .map((label) => ({ label, color: C_BLUE }));
    const tagsH =
      tags.length > 0 ? this.measureChipRowsHeight(tags, innerW) + 8 : 0;
    const totalH = pad + 20 + sumLines.length * 13.5 + tagsH + pad;

    this.ensureSpace(totalH);
    const cardTop = this.y;
    this.drawCard(MARGIN, cardTop, CONTENT_WIDTH, totalH, 14, C_SURFACE, C_BORDER);
    this.drawEyebrowInCard(
      "AUDIO SIGNATURE ANALYSIS",
      C_CYAN,
      MARGIN + pad,
      cardTop + pad
    );
    let cy = cardTop + pad + 28;
    this.drawWrappedLines(sumLines, MARGIN + pad, cy, 10, "normal", C_TEXT_PRIMARY, 13.5);
    cy += sumLines.length * 13.5;
    if (tags.length > 0) {
      this.drawChipRows(tags, MARGIN + pad, cy, innerW);
    }

    this.y = cardTop + totalH + 10;
  }

  private drawBulletsCard(
    eyebrow: string,
    accent: RGB,
    summary: string | null,
    bullets: string[]
  ) {
    const pad = 14;
    const innerW = CONTENT_WIDTH - pad * 2;
    const sumLines = summary
      ? this.wrapText(summary, innerW, 10, "normal")
      : [];
    const bulletBlocks = bullets.map((b) =>
      this.wrapText(`- ${b}`, innerW, 9.5, "normal")
    );
    const totalH =
      pad +
      20 +
      (sumLines.length > 0 ? sumLines.length * 13.5 + 8 : 0) +
      bulletBlocks.reduce((a, b) => a + b.length * 12.5 + 5, 0) +
      pad;

    this.ensureSpace(totalH);
    const cardTop = this.y;
    this.drawCard(MARGIN, cardTop, CONTENT_WIDTH, totalH, 14, C_SURFACE, C_BORDER);
    this.drawEyebrowInCard(eyebrow, accent, MARGIN + pad, cardTop + pad);

    let cy = cardTop + pad + 28;
    if (sumLines.length > 0) {
      this.drawWrappedLines(
        sumLines,
        MARGIN + pad,
        cy,
        10,
        "normal",
        C_TEXT_PRIMARY,
        13.5
      );
      cy += sumLines.length * 13.5 + 8;
    }
    for (const lines of bulletBlocks) {
      this.drawWrappedLines(
        lines,
        MARGIN + pad,
        cy,
        9.5,
        "normal",
        C_TEXT_SECONDARY,
        12.5
      );
      cy += lines.length * 12.5 + 5;
    }

    this.y = cardTop + totalH + 10;
  }

  private drawStepCard(step: TroubleshootingStep, checked: boolean) {
    const pad = 14;
    const innerW = CONTENT_WIDTH - pad * 2;
    const titleLines = this.wrapText(step.title, innerW - 34, 11.5, "bold");
    const instLines = this.wrapText(step.instructions, innerW, 9.8, "normal");
    const safetyLines = step.safety_note
      ? this.wrapText(`SAFETY: ${step.safety_note}`, innerW - 16, 9, "normal")
      : [];
    const confLines = step.if_confirmed
      ? this.wrapText(`IF CONFIRMED: ${step.if_confirmed}`, innerW - 16, 9, "normal")
      : [];
    const ruledLines = step.if_ruled_out
      ? this.wrapText(`IF RULED OUT: ${step.if_ruled_out}`, innerW - 16, 9, "normal")
      : [];

    const badgeH = Math.max(24, titleLines.length * 14.5);
    const totalH =
      pad +
      badgeH +
      8 +
      instLines.length * 13 +
      (safetyLines.length > 0 ? 10 + safetyLines.length * 12 + 12 : 0) +
      (confLines.length > 0 ? 8 + confLines.length * 12 + 10 : 0) +
      (ruledLines.length > 0 ? 8 + ruledLines.length * 12 + 10 : 0) +
      pad;

    this.ensureSpace(totalH);
    const cardTop = this.y;
    const borderCol = checked ? C_EMERALD : C_BORDER;
    this.drawCard(MARGIN, cardTop, CONTENT_WIDTH, totalH, 14, C_SURFACE, borderCol);

    let cy = cardTop + pad;
    const circleCol = checked ? C_EMERALD : C_CYAN;
    this.doc.setFillColor(...blendDark(circleCol, 0.2));
    this.doc.setDrawColor(...circleCol);
    this.doc.setLineWidth(1.2);
    this.doc.circle(MARGIN + pad + 11, cy + 11, 11, "FD");

    this.doc.setFont("helvetica", "bold");
    this.doc.setFontSize(checked ? 8 : 9.5);
    this.doc.setTextColor(...circleCol);
    this.doc.text(
      checked ? "OK" : String(step.step_number),
      MARGIN + pad + 11,
      cy + 14,
      { align: "center" }
    );

    this.drawWrappedLines(
      titleLines,
      MARGIN + pad + 30,
      cy + 13,
      11.5,
      "bold",
      C_TEXT_PRIMARY,
      14.5
    );
    cy += badgeH + 14;

    this.drawWrappedLines(
      instLines,
      MARGIN + pad,
      cy,
      9.8,
      "normal",
      C_TEXT_SECONDARY,
      13
    );
    cy += instLines.length * 13 - 2;

    if (safetyLines.length > 0) {
      cy += 8;
      const boxH = safetyLines.length * 12 + 12;
      this.drawCard(
        MARGIN + pad,
        cy,
        innerW,
        boxH,
        10,
        blendDark(C_AMBER, 0.14),
        C_AMBER
      );
      this.drawWrappedLines(
        safetyLines,
        MARGIN + pad + 8,
        cy + 13,
        9,
        "normal",
        C_AMBER,
        12
      );
      cy += boxH;
    }

    if (confLines.length > 0) {
      cy += 8;
      const boxH = confLines.length * 12 + 10;
      this.drawCard(
        MARGIN + pad,
        cy,
        innerW,
        boxH,
        10,
        C_ELEVATED,
        C_EMERALD
      );
      this.drawWrappedLines(
        confLines,
        MARGIN + pad + 8,
        cy + 12,
        9,
        "normal",
        C_TEXT_SECONDARY,
        12
      );
      cy += boxH;
    }

    if (ruledLines.length > 0) {
      cy += 8;
      const boxH = ruledLines.length * 12 + 10;
      this.drawCard(MARGIN + pad, cy, innerW, boxH, 10, C_ELEVATED, C_BORDER);
      this.drawWrappedLines(
        ruledLines,
        MARGIN + pad + 8,
        cy + 12,
        9,
        "normal",
        C_TEXT_SECONDARY,
        12
      );
    }

    this.y = cardTop + totalH + 10;
  }

  private drawChatBubble(isUser: boolean, text: string) {
    const bubbleW = CONTENT_WIDTH * 0.86;
    const pad = 12;
    const roleLabel = isUser ? "You" : "SonoCar Mechanic";
    const roleCol = isUser ? C_CYAN : C_BLUE;
    const lines = this.wrapText(text, bubbleW - pad * 2, 9.8, "normal");
    const bx = isUser ? MARGIN + CONTENT_WIDTH - bubbleW : MARGIN;

    let cursor = 0;
    while (cursor < lines.length) {
      const isFirstChunk = cursor === 0;
      const headerH = isFirstChunk ? 14 : 0;
      let avail = BOTTOM_LIMIT_Y - this.y - 10;
      if (avail < pad * 2 + headerH + 20) {
        this.initPageChrome(false);
        avail = BOTTOM_LIMIT_Y - this.y - 10;
      }
      const maxLines = Math.max(
        1,
        Math.floor((avail - pad * 2 - headerH) / 13)
      );
      const chunk = lines.slice(cursor, cursor + maxLines);
      const chunkH = pad + headerH + chunk.length * 13 + pad;

      this.drawCard(
        bx,
        this.y,
        bubbleW,
        chunkH,
        12,
        isUser ? blendDark(C_CYAN, 0.16) : C_ELEVATED,
        isUser ? C_CYAN : C_BORDER
      );

      let textY = this.y + pad + 9;
      if (isFirstChunk) {
        this.doc.setFont("helvetica", "bold");
        this.doc.setFontSize(8.5);
        this.doc.setTextColor(...roleCol);
        this.doc.text(roleLabel, bx + pad, this.y + pad + 7);
        textY = this.y + pad + 21;
      }
      this.drawWrappedLines(
        chunk,
        bx + pad,
        textY,
        9.8,
        "normal",
        C_TEXT_PRIMARY,
        13
      );

      this.y += chunkH + 8;
      cursor += chunk.length;
    }
  }

  private drawSectionEyebrow(title: string, accent: RGB) {
    this.ensureSpace(22);
    this.drawEyebrowInCard(title, accent, MARGIN, this.y);
    this.y += 18;
  }

  private drawEyebrowInCard(
    title: string,
    accent: RGB,
    x: number,
    yPos: number
  ) {
    this.doc.setFillColor(...accent);
    this.doc.roundedRect(x, yPos, 3, 11, 1.5, 1.5, "F");
    this.doc.setFont("helvetica", "bold");
    this.doc.setFontSize(8.5);
    this.doc.setTextColor(...C_TEXT_SECONDARY);
    this.doc.text(pdfSafeText(title), x + 8, yPos + 9.5);
  }

  private measureChipRowsHeight(
    chips: { label: string; color: RGB }[],
    maxWidth: number
  ): number {
    if (chips.length === 0) return 0;
    this.doc.setFont("helvetica", "bold");
    this.doc.setFontSize(8.5);
    let rowX = 0;
    let rows = 1;
    for (const c of chips) {
      const safe = pdfSafeText(c.label);
      const cw = Math.min(maxWidth, this.doc.getTextWidth(safe) + 16);
      if (rowX > 0 && rowX + cw > maxWidth) {
        rows++;
        rowX = cw + 6;
      } else {
        rowX += cw + 6;
      }
    }
    return rows * 18 + (rows - 1) * 5;
  }

  private drawChipRows(
    chips: { label: string; color: RGB }[],
    startX: number,
    startY: number,
    maxWidth: number
  ) {
    if (chips.length === 0) return;
    this.doc.setFont("helvetica", "bold");
    this.doc.setFontSize(8.5);
    let cx = startX;
    let cy = startY;
    for (const chip of chips) {
      const safe = pdfSafeText(chip.label);
      const cw = Math.min(maxWidth, this.doc.getTextWidth(safe) + 16);
      if (cx > startX && cx - startX + cw > maxWidth) {
        cx = startX;
        cy += 23;
      }
      this.drawCard(cx, cy, cw, 18, 9, blendDark(chip.color, 0.16), chip.color);
      this.doc.setTextColor(...chip.color);
      this.doc.text(this.elideText(safe, cw - 12), cx + 8, cy + 12);
      cx += cw + 6;
    }
  }

  private drawCard(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    fill: RGB,
    border: RGB | null
  ) {
    this.doc.setFillColor(...fill);
    if (border) {
      this.doc.setDrawColor(...border);
      this.doc.setLineWidth(0.9);
      this.doc.roundedRect(x, y, w, h, r, r, "FD");
    } else {
      this.doc.roundedRect(x, y, w, h, r, r, "F");
    }
  }

  private wrapText(
    text: string,
    maxW: number,
    fontSize: number,
    style: "normal" | "bold"
  ): string[] {
    this.doc.setFont("helvetica", style);
    this.doc.setFontSize(fontSize);
    const safe = pdfSafeText(text);
    const lines = this.doc.splitTextToSize(safe, Math.max(40, maxW)) as string[];
    return lines.length > 0 ? lines : [""];
  }

  private drawWrappedLines(
    lines: string[],
    x: number,
    y: number,
    fontSize: number,
    style: "normal" | "bold",
    color: RGB,
    lineHeight: number
  ) {
    this.doc.setFont("helvetica", style);
    this.doc.setFontSize(fontSize);
    this.doc.setTextColor(...color);
    lines.forEach((line, idx) => {
      this.doc.text(line, x, y + idx * lineHeight);
    });
  }

  private elideText(text: string, maxW: number): string {
    const safe = pdfSafeText(text);
    if (this.doc.getTextWidth(safe) <= maxW) return safe;
    let end = safe.length;
    while (end > 1 && this.doc.getTextWidth(`${safe.slice(0, end)}...`) > maxW) {
      end--;
    }
    return `${safe.slice(0, end)}...`;
  }
}

function urgencyColor(level: UrgencyLevel): RGB {
  switch (level) {
    case "SAFE_TO_DRIVE":
      return C_EMERALD;
    case "SERVICE_SOON":
      return C_AMBER;
    case "DRIVE_WITH_CAUTION":
      return C_ORANGE;
    case "DO_NOT_DRIVE":
      return C_CRIMSON;
    default:
      return C_AMBER;
  }
}

function blendDark(fg: RGB, alpha: number): RGB {
  return [
    Math.round(C_VOID[0] * (1 - alpha) + fg[0] * alpha),
    Math.round(C_VOID[1] * (1 - alpha) + fg[1] * alpha),
    Math.round(C_VOID[2] * (1 - alpha) + fg[2] * alpha),
  ];
}

function formatSec(sec: number): string {
  const total = Math.max(0, Math.round(sec));
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${String(rem).padStart(2, "0")}`;
}
