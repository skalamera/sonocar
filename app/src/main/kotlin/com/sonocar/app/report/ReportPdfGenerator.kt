package com.sonocar.app.report

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import com.sonocar.app.model.AcousticTelemetry
import com.sonocar.app.model.DiagnosticReport
import com.sonocar.app.model.DiagnosticSession
import com.sonocar.app.model.ProbableCause
import com.sonocar.app.model.TroubleshootingStep
import com.sonocar.app.model.UrgencyLevel
import java.io.File
import java.io.FileOutputStream
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

object ReportPdfGenerator {

    private const val PAGE_WIDTH = 612
    private const val PAGE_HEIGHT = 792
    private const val MARGIN = 32f
    private const val CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2f // 548pt
    private const val TOP_START_Y = 28f
    private const val BOTTOM_LIMIT_Y = PAGE_HEIGHT - 44f

    // Exact SonoCar palette tokens
    private const val VOID_BLACK = 0xFF06090F.toInt()
    private const val GLASS_SURFACE = 0xFF0E141F.toInt()
    private const val GLASS_ELEVATED = 0xFF151E2E.toInt()
    private const val HAIRLINE_BORDER = 0xFF1E2B3E.toInt()
    private const val CYAN_PRIMARY = 0xFF00E5FF.toInt()
    private const val ELECTRIC_BLUE = 0xFF38BDF8.toInt()
    private const val EMERALD_SAFE = 0xFF10B981.toInt()
    private const val AMBER_CAUTION = 0xFFFBBF24.toInt()
    private const val ORANGE_WARNING = 0xFFFB923C.toInt()
    private const val CRIMSON_DANGER = 0xFFF43F5E.toInt()
    private const val TEXT_PRIMARY = 0xFFF8FAFC.toInt()
    private const val TEXT_SECONDARY = 0xFF94A3B8.toInt()
    private const val TEXT_MUTED = 0xFF64748B.toInt()

    fun buildPdfFileName(session: DiagnosticSession): String {
        val rawVehicle = session.vehicle.displayName()
        val slug = rawVehicle
            .takeUnless { it.equals("Unspecified Vehicle", ignoreCase = true) }
            ?.lowercase(Locale.US)
            ?.replace(Regex("[^a-z0-9]+"), "-")
            ?.trim('-')
            ?.take(42)
            .orEmpty()
        val dateStr = SimpleDateFormat("yyyyMMdd", Locale.US).format(Date(session.createdAtMs))
        return if (slug.isNotEmpty()) {
            "SonoCar-$slug-$dateStr.pdf"
        } else {
            "SonoCar-Diagnostic-Report-$dateStr.pdf"
        }
    }

    fun generatePdf(context: Context, session: DiagnosticSession): File {
        val outDir = File(context.cacheDir, "shared_reports").apply { mkdirs() }
        val outFile = File(outDir, buildPdfFileName(session))

        val document = PdfDocument()
        try {
            val renderer = PdfRenderer(document, session)
            renderer.render()
            FileOutputStream(outFile).use { fos ->
                document.writeTo(fos)
            }
            return outFile
        } finally {
            document.close()
        }
    }

    private class PdfRenderer(
        private val document: PdfDocument,
        private val session: DiagnosticSession
    ) {
        private var currentPage: PdfDocument.Page? = null
        private var canvas: Canvas? = null
        private var pageNumber = 0
        private var y = TOP_START_Y

        private val dateFormatted = SimpleDateFormat("MMM d, yyyy · h:mm a", Locale.US)
            .format(Date(session.createdAtMs))

        private val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
        private val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }

        fun render() {
            startNewPage()
            drawBrandHeader()
            drawVehicleHeroCard()

            val report = session.report
            if (report != null) {
                drawUrgencyBanner(report)
                if (report.timelineMoments.isNotEmpty()) {
                    drawTimelineCard(report)
                }
            }

            session.telemetry?.let { telemetry ->
                drawTelemetryCard(telemetry)
                if (report == null && telemetry.localAcousticHints.isNotEmpty()) {
                    drawBulletsCard(
                        eyebrow = "ON-DEVICE ACOUSTIC OBSERVATIONS",
                        eyebrowColor = CYAN_PRIMARY,
                        summary = null,
                        bullets = telemetry.localAcousticHints
                    )
                }
            }

            if (report != null) {
                if (report.probableCauses.isNotEmpty()) {
                    drawSectionEyebrow("PROBABLE CAUSES", CYAN_PRIMARY)
                    report.probableCauses.forEach { cause ->
                        drawProbableCauseCard(cause)
                    }
                }

                drawAudioAnalysisCard(report)
                drawBulletsCard(
                    eyebrow = "VISUAL OBSERVATIONS",
                    eyebrowColor = ELECTRIC_BLUE,
                    summary = report.visualSummary,
                    bullets = report.visualObservations
                )

                if (report.troubleshootingSteps.isNotEmpty()) {
                    drawSectionEyebrow("TROUBLESHOOTING CHECKLIST", CYAN_PRIMARY)
                    report.troubleshootingSteps.forEach { step ->
                        drawStepCard(
                            step = step,
                            checked = session.checkedSteps.contains(step.stepNumber)
                        )
                    }
                }

                if (report.followUpRecordingTips.isNotEmpty()) {
                    drawBulletsCard(
                        eyebrow = "NEXT CLIP RECOMMENDATIONS",
                        eyebrowColor = CYAN_PRIMARY,
                        summary = null,
                        bullets = report.followUpRecordingTips
                    )
                }
            }

            if (session.chatMessages.isNotEmpty()) {
                drawSectionEyebrow("ASK MECHANIC TRANSCRIPT", ELECTRIC_BLUE)
                session.chatMessages.forEach { msg ->
                    drawChatBubble(isUser = msg.role == "user", text = msg.text)
                }
            }

            finishCurrentPage()
        }

        private fun startNewPage() {
            finishCurrentPage()
            pageNumber++
            val pageInfo = PdfDocument.PageInfo.Builder(PAGE_WIDTH, PAGE_HEIGHT, pageNumber).create()
            val page = document.startPage(pageInfo)
            currentPage = page
            val c = page.canvas
            canvas = c

            // Full-bleed VoidBlack background
            bgPaint.shader = null
            bgPaint.color = VOID_BLACK
            c.drawRect(0f, 0f, PAGE_WIDTH.toFloat(), PAGE_HEIGHT.toFloat(), bgPaint)

            // Top Electric Cyan -> Electric Blue gradient bar
            bgPaint.shader = LinearGradient(
                0f, 0f, PAGE_WIDTH.toFloat(), 0f,
                CYAN_PRIMARY, ELECTRIC_BLUE, Shader.TileMode.CLAMP
            )
            c.drawRect(0f, 0f, PAGE_WIDTH.toFloat(), 3.5f, bgPaint)
            bgPaint.shader = null

            // Footer chrome
            strokePaint.color = HAIRLINE_BORDER
            strokePaint.strokeWidth = 1f
            c.drawLine(MARGIN, PAGE_HEIGHT - 32f, PAGE_WIDTH - MARGIN, PAGE_HEIGHT - 32f, strokePaint)

            val footerLeft = makeTextPaint(8.5f, TEXT_MUTED)
            c.drawText("SonoCar Acoustic & Visual Diagnostics", MARGIN, PAGE_HEIGHT - 16f, footerLeft)

            val footerRightText = "Page $pageNumber  ·  $dateFormatted"
            val footerRight = makeTextPaint(8.5f, TEXT_MUTED, align = Paint.Align.RIGHT)
            c.drawText(footerRightText, PAGE_WIDTH - MARGIN, PAGE_HEIGHT - 16f, footerRight)

            y = TOP_START_Y
        }

        private fun finishCurrentPage() {
            currentPage?.let {
                document.finishPage(it)
            }
            currentPage = null
            canvas = null
        }

        private fun ensureSpace(neededHeight: Float): Canvas {
            if (canvas == null || (y + neededHeight > BOTTOM_LIMIT_Y && y > TOP_START_Y + 4f)) {
                startNewPage()
            }
            return canvas!!
        }

        private fun drawBrandHeader() {
            val c = ensureSpace(46f)

            // Logo badge with waveform bars
            val badgeRect = RectF(MARGIN, y, MARGIN + 34f, y + 34f)
            drawCardRect(c, badgeRect, 10f, GLASS_ELEVATED, Color.argb(140, 0, 229, 255))

            val barHeights = floatArrayOf(8f, 16f, 22f, 14f, 9f)
            val barPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = CYAN_PRIMARY
                style = Paint.Style.FILL
            }
            val startBarX = MARGIN + 7f
            barHeights.forEachIndexed { idx, h ->
                val bx = startBarX + idx * 4.2f
                val top = badgeRect.centerY() - h / 2f
                c.drawRoundRect(RectF(bx, top, bx + 2.4f, top + h), 1.2f, 1.2f, barPaint)
            }

            val brandPaint = makeTextPaint(17f, TEXT_PRIMARY, bold = true)
            c.drawText("SONOCAR", MARGIN + 44f, y + 16f, brandPaint)

            val subPaint = makeTextPaint(8.5f, CYAN_PRIMARY, bold = true)
            c.drawText("DIAGNOSTIC REPORT", MARGIN + 44f, y + 29f, subPaint)

            val datePaint = makeTextPaint(9f, TEXT_SECONDARY, align = Paint.Align.RIGHT)
            c.drawText(dateFormatted, PAGE_WIDTH - MARGIN, y + 21f, datePaint)

            y += 46f
        }

        private fun drawVehicleHeroCard() {
            val thumbPath = session.thumbnailPath
            val hasThumb = !thumbPath.isNullOrBlank() && File(thumbPath).exists()
            val thumbSize = 68f
            val pad = 14f
            val leftOffset = if (hasThumb) thumbSize + 12f else 0f
            val textWidth = CONTENT_WIDTH - pad * 2f - leftOffset

            val titleLayout = makeLayout(
                session.vehicle.displayName(),
                makeTextPaint(15f, TEXT_PRIMARY, bold = true),
                textWidth
            )
            val subLine = session.vehicle.summaryLine()
            val subLayout = makeLayout(
                subLine,
                makeTextPaint(10f, TEXT_SECONDARY),
                textWidth
            )

            val pills = buildList {
                add(session.context.zone.label to CYAN_PRIMARY)
                session.modelUsed?.takeIf { it.isNotBlank() }?.let { add(it to ELECTRIC_BLUE) }
                if (session.telemetry?.windFilterApplied == true) {
                    add("Road / Wind Filter Applied" to CYAN_PRIMARY)
                }
                if (session.telemetry?.windClippingDetected == true) {
                    add("Wind Clipping Detected" to AMBER_CAUTION)
                }
                session.context.conditions.forEach { add(it.label to ELECTRIC_BLUE) }
            }
            val pillsHeight = measureChipRowsHeight(pills.map { it.first }, textWidth)

            val notesText = session.context.notes.trim()
            val notesLayout = if (notesText.isNotEmpty()) {
                makeLayout("Notes: $notesText", makeTextPaint(9.5f, TEXT_SECONDARY), CONTENT_WIDTH - pad * 2f)
            } else null

            val rightTextHeight = titleLayout.height + 3f + subLayout.height + 8f + pillsHeight
            val topSectionHeight = max(if (hasThumb) thumbSize else 0f, rightTextHeight)
            val totalHeight = pad + topSectionHeight + (notesLayout?.let { 10f + it.height } ?: 0f) + pad

            val c = ensureSpace(totalHeight)
            val cardTop = y
            val cardRect = RectF(MARGIN, cardTop, MARGIN + CONTENT_WIDTH, cardTop + totalHeight)
            drawCardRect(c, cardRect, 14f, GLASS_SURFACE, Color.argb(120, 0, 229, 255))

            if (hasThumb && thumbPath != null) {
                val thumbRect = RectF(MARGIN + pad, cardTop + pad, MARGIN + pad + thumbSize, cardTop + pad + thumbSize)
                drawBitmapRounded(c, thumbPath, thumbRect, 10f)
            }

            var ty = cardTop + pad
            val tx = MARGIN + pad + leftOffset
            drawLayout(c, titleLayout, tx, ty)
            ty += titleLayout.height + 3f
            drawLayout(c, subLayout, tx, ty)
            ty += subLayout.height + 8f
            drawChipRows(c, pills, tx, ty, textWidth)

            notesLayout?.let {
                val ny = cardTop + pad + topSectionHeight + 10f
                drawLayout(c, it, MARGIN + pad, ny)
            }

            y = cardTop + totalHeight + 12f
        }

        private fun drawUrgencyBanner(report: DiagnosticReport) {
            val pad = 16f
            val uColor = urgencyColor(report.urgencyLevel)
            val innerW = CONTENT_WIDTH - pad * 2f

            val headlineLayout = makeLayout(
                report.headline.ifBlank { "Diagnostic Report" },
                makeTextPaint(16f, TEXT_PRIMARY, bold = true),
                innerW
            )
            val verdictLayout = if (report.driveabilityVerdict.isNotBlank()) {
                makeLayout(report.driveabilityVerdict, makeTextPaint(10.5f, TEXT_SECONDARY), innerW)
            } else null

            val headerRowH = 22f
            val totalH = pad + headerRowH + 10f + headlineLayout.height +
                (verdictLayout?.let { 7f + it.height } ?: 0f) + pad

            val c = ensureSpace(totalH)
            val cardTop = y
            val cardRect = RectF(MARGIN, cardTop, MARGIN + CONTENT_WIDTH, cardTop + totalH)
            val borderCol = Color.argb(145, Color.red(uColor), Color.green(uColor), Color.blue(uColor))
            drawCardRect(c, cardRect, 16f, GLASS_SURFACE, borderCol)

            // Left Urgency Pill with Dot
            val pillLabel = report.urgencyLevel.label.uppercase(Locale.US)
            val pillTextPaint = makeTextPaint(9f, uColor, bold = true)
            val pillW = pillTextPaint.measureText(pillLabel) + 26f
            val pillRect = RectF(MARGIN + pad, cardTop + pad, MARGIN + pad + pillW, cardTop + pad + headerRowH)
            drawCardRect(
                c, pillRect, 8f,
                Color.argb(38, Color.red(uColor), Color.green(uColor), Color.blue(uColor)),
                Color.argb(140, Color.red(uColor), Color.green(uColor), Color.blue(uColor))
            )
            bgPaint.color = uColor
            c.drawCircle(pillRect.left + 11f, pillRect.centerY(), 3.2f, bgPaint)
            c.drawText(pillLabel, pillRect.left + 18f, pillRect.centerY() + 3.2f, pillTextPaint)

            if (report.pinpointedSourceArea.isNotBlank()) {
                val srcPaint = makeTextPaint(10f, CYAN_PRIMARY, bold = true, align = Paint.Align.RIGHT)
                val maxSrcW = innerW - pillW - 10f
                val srcText = elideText(report.pinpointedSourceArea, srcPaint, maxSrcW)
                c.drawText(srcText, MARGIN + CONTENT_WIDTH - pad, pillRect.centerY() + 3.5f, srcPaint)
            }

            var cy = cardTop + pad + headerRowH + 10f
            drawLayout(c, headlineLayout, MARGIN + pad, cy)
            cy += headlineLayout.height
            verdictLayout?.let {
                cy += 7f
                drawLayout(c, it, MARGIN + pad, cy)
            }

            y = cardTop + totalH + 12f
        }

        private fun drawTimelineCard(report: DiagnosticReport) {
            val pad = 14f
            val innerW = CONTENT_WIDTH - pad * 2f
            val rowLayouts = report.timelineMoments.take(8).map { m ->
                val ts = formatSec(m.timestampSec)
                val label = "$ts · ${m.label}"
                val detail = m.detail
                val detailLayout = makeLayout(detail, makeTextPaint(9.5f, TEXT_SECONDARY), innerW - 118f)
                Triple(label, detailLayout, max(22f, detailLayout.height.toFloat()))
            }

            val totalH = pad + 18f + rowLayouts.sumOf { it.third.toDouble() + 8.0 }.toFloat() + pad - 4f
            val c = ensureSpace(totalH)

            val cardTop = y
            val rect = RectF(MARGIN, cardTop, MARGIN + CONTENT_WIDTH, cardTop + totalH)
            drawCardRect(c, rect, 14f, GLASS_SURFACE, HAIRLINE_BORDER)

            drawEyebrowInCard(c, "KEY TIMELINE MOMENTS", CYAN_PRIMARY, MARGIN + pad, cardTop + pad)
            var cy = cardTop + pad + 20f
            rowLayouts.forEach { (badge, detailLayout, rowH) ->
                val badgePaint = makeTextPaint(9f, CYAN_PRIMARY, bold = true)
                val bw = min(110f, badgePaint.measureText(badge) + 16f)
                val bRect = RectF(MARGIN + pad, cy, MARGIN + pad + bw, cy + 19f)
                drawCardRect(c, bRect, 9.5f, GLASS_ELEVATED, Color.argb(120, 0, 229, 255))
                val clippedBadge = elideText(badge, badgePaint, bw - 12f)
                c.drawText(clippedBadge, bRect.left + 8f, bRect.centerY() + 3f, badgePaint)

                drawLayout(c, detailLayout, MARGIN + pad + 118f, cy + 2f)
                cy += rowH + 8f
            }

            y = cardTop + totalH + 12f
        }

        private fun drawTelemetryCard(telemetry: AcousticTelemetry) {
            val pad = 14f
            val innerW = CONTENT_WIDTH - pad * 2f
            val halfW = (innerW - 12f) / 2f
            val chartH = 74f
            val tileH = 44f
            val totalH = pad + 20f + 16f + chartH + 22f + tileH + pad

            val c = ensureSpace(totalH)
            val cardTop = y
            val rect = RectF(MARGIN, cardTop, MARGIN + CONTENT_WIDTH, cardTop + totalH)
            drawCardRect(c, rect, 14f, GLASS_SURFACE, HAIRLINE_BORDER)

            drawEyebrowInCard(c, "ON-DEVICE ACOUSTIC TELEMETRY", CYAN_PRIMARY, MARGIN + pad, cardTop + pad)
            val subY = cardTop + pad + 18f

            // Left chart: Waveform Envelope
            val waveLeft = MARGIN + pad
            c.drawText("WAVEFORM ENVELOPE", waveLeft, subY + 10f, makeTextPaint(8f, TEXT_MUTED, bold = true))
            val waveRect = RectF(waveLeft, subY + 15f, waveLeft + halfW, subY + 15f + chartH)
            drawCardRect(c, waveRect, 10f, GLASS_ELEVATED, HAIRLINE_BORDER)
            drawWaveformBars(c, waveRect, telemetry)

            // Right chart: 32-band FFT Spectrum
            val specLeft = waveLeft + halfW + 12f
            c.drawText("32-BAND FFT SPECTRUM", specLeft, subY + 10f, makeTextPaint(8f, TEXT_MUTED, bold = true))
            val specRect = RectF(specLeft, subY + 15f, specLeft + halfW, subY + 15f + chartH)
            drawCardRect(c, specRect, 10f, GLASS_ELEVATED, HAIRLINE_BORDER)
            drawSpectrumBars(c, specRect, telemetry)

            // 4 Metric Tiles row
            val tileY = waveRect.bottom + 12f
            val tileGap = 8f
            val tileW = (innerW - tileGap * 3f) / 4f
            val tiles = listOf(
                "DOMINANT PITCH" to "${telemetry.dominantFrequencyHz.roundToInt()} Hz",
                "CADENCE" to if (telemetry.isRhythmic && telemetry.estimatedPulseHz != null) {
                    "${telemetry.estimatedPulseHz} Hz"
                } else {
                    "Continuous"
                },
                "CENTROID" to "${telemetry.spectralCentroidHz.roundToInt()} Hz",
                "PEAK / RMS" to "${telemetry.peakDbFs.roundToInt()} / ${telemetry.rmsDbFs.roundToInt()} dB"
            )
            tiles.forEachIndexed { idx, (label, value) ->
                val tx = MARGIN + pad + idx * (tileW + tileGap)
                val tRect = RectF(tx, tileY, tx + tileW, tileY + tileH)
                drawCardRect(c, tRect, 10f, GLASS_ELEVATED, HAIRLINE_BORDER)
                c.drawText(label, tx + 8f, tileY + 15f, makeTextPaint(7.2f, TEXT_MUTED, bold = true))
                val valPaint = makeTextPaint(10.5f, TEXT_PRIMARY, bold = true)
                c.drawText(elideText(value, valPaint, tileW - 14f), tx + 8f, tileY + 32f, valPaint)
            }

            y = cardTop + totalH + 12f
        }

        private fun drawWaveformBars(c: Canvas, rect: RectF, telemetry: AcousticTelemetry) {
            val env = telemetry.waveformEnvelope
            if (env.isEmpty()) return
            val padX = 8f
            val padY = 10f
            val usableW = rect.width() - padX * 2f
            val usableH = rect.height() - padY * 2f - 10f
            val centerY = rect.top + padY + usableH / 2f
            val step = usableW / env.size
            val barW = max(1.5f, step * 0.6f)

            val wavePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = CYAN_PRIMARY
                style = Paint.Style.FILL
            }
            env.forEachIndexed { idx, amp ->
                val norm = amp.coerceIn(0.05f, 1f)
                val h = max(3f, norm * usableH)
                val bx = rect.left + padX + idx * step
                c.drawRoundRect(
                    RectF(bx, centerY - h / 2f, bx + barW, centerY + h / 2f),
                    1.2f, 1.2f, wavePaint
                )
            }

            val durPaint = makeTextPaint(7.2f, TEXT_MUTED)
            c.drawText("0:00", rect.left + padX, rect.bottom - 5f, durPaint)
            val durRight = makeTextPaint(7.2f, TEXT_MUTED, align = Paint.Align.RIGHT)
            c.drawText(formatSec(telemetry.durationMs / 1000.0), rect.right - padX, rect.bottom - 5f, durRight)
        }

        private fun drawSpectrumBars(c: Canvas, rect: RectF, telemetry: AcousticTelemetry) {
            val bands = telemetry.spectrumBands
            if (bands.isEmpty()) return
            val padX = 8f
            val padTop = 10f
            val bottomBase = rect.bottom - 16f
            val usableW = rect.width() - padX * 2f
            val usableH = bottomBase - (rect.top + padTop)
            val step = usableW / bands.size
            val barW = max(2f, step * 0.62f)

            val barPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.FILL
                shader = LinearGradient(
                    0f, rect.top + padTop, 0f, bottomBase,
                    CYAN_PRIMARY, ELECTRIC_BLUE, Shader.TileMode.CLAMP
                )
            }
            bands.forEachIndexed { idx, v ->
                val norm = v.coerceIn(0.04f, 1f)
                val h = max(2.5f, norm * usableH)
                val bx = rect.left + padX + idx * step
                c.drawRoundRect(
                    RectF(bx, bottomBase - h, bx + barW, bottomBase),
                    1.2f, 1.2f, barPaint
                )
            }

            val lowPct = (telemetry.lowBandRatio * 100).roundToInt()
            val midPct = (telemetry.midBandRatio * 100).roundToInt()
            val highPct = (telemetry.highBandRatio * 100).roundToInt()
            val bandLabel = "Low ${lowPct}% · Mid ${midPct}% · High ${highPct}%"
            c.drawText(bandLabel, rect.left + padX, rect.bottom - 5f, makeTextPaint(7.2f, ELECTRIC_BLUE, bold = true))
        }

        private fun drawProbableCauseCard(cause: ProbableCause) {
            val pad = 14f
            val innerW = CONTENT_WIDTH - pad * 2f
            val pct = cause.likelihoodPercent.coerceIn(0, 100)

            val titleLayout = makeLayout(cause.name, makeTextPaint(12.5f, TEXT_PRIMARY, bold = true), innerW - 60f)
            val expLayout = makeLayout(cause.explanation, makeTextPaint(9.8f, TEXT_SECONDARY), innerW)
            val audioLayout = if (cause.audioEvidence.isNotBlank()) {
                makeLayout("Audio cue: ${cause.audioEvidence}", makeTextPaint(9.2f, TEXT_PRIMARY), innerW - 16f)
            } else null
            val visualLayout = if (cause.visualEvidence.isNotBlank()) {
                makeLayout("Visual cue: ${cause.visualEvidence}", makeTextPaint(9.2f, TEXT_PRIMARY), innerW - 16f)
            } else null

            val evH = (audioLayout?.let { it.height + 6f } ?: 0f) + (visualLayout?.let { it.height + 6f } ?: 0f)
            val totalH = pad + 14f + titleLayout.height + 10f + 5f + 10f + expLayout.height +
                (if (evH > 0f) 10f + evH + 8f else 0f) + 12f + 26f + pad

            val c = ensureSpace(totalH)
            val cardTop = y
            val rect = RectF(MARGIN, cardTop, MARGIN + CONTENT_WIDTH, cardTop + totalH)
            drawCardRect(c, rect, 14f, GLASS_SURFACE, HAIRLINE_BORDER)

            var cy = cardTop + pad
            c.drawText(cause.system.uppercase(Locale.US), MARGIN + pad, cy + 9f, makeTextPaint(8f, CYAN_PRIMARY, bold = true))

            // Percentage pill top right
            val pctText = "$pct%"
            val pctPaint = makeTextPaint(10.5f, CYAN_PRIMARY, bold = true)
            val pw = pctPaint.measureText(pctText) + 16f
            val pRect = RectF(MARGIN + CONTENT_WIDTH - pad - pw, cy, MARGIN + CONTENT_WIDTH - pad, cy + 20f)
            drawCardRect(c, pRect, 8f, Color.argb(35, 0, 229, 255), Color.argb(120, 0, 229, 255))
            c.drawText(pctText, pRect.left + 8f, pRect.centerY() + 3.5f, pctPaint)

            cy += 14f
            drawLayout(c, titleLayout, MARGIN + pad, cy)
            cy += titleLayout.height + 10f

            // Progress bar
            val trackRect = RectF(MARGIN + pad, cy, MARGIN + pad + innerW, cy + 5f)
            drawCardRect(c, trackRect, 2.5f, GLASS_ELEVATED, null)
            val fillW = max(5f, innerW * (pct / 100f))
            bgPaint.shader = LinearGradient(
                trackRect.left, 0f, trackRect.left + fillW, 0f,
                CYAN_PRIMARY, ELECTRIC_BLUE, Shader.TileMode.CLAMP
            )
            c.drawRoundRect(RectF(trackRect.left, trackRect.top, trackRect.left + fillW, trackRect.bottom), 2.5f, 2.5f, bgPaint)
            bgPaint.shader = null
            cy += 15f

            drawLayout(c, expLayout, MARGIN + pad, cy)
            cy += expLayout.height + 10f

            if (evH > 0f) {
                val evRect = RectF(MARGIN + pad, cy, MARGIN + pad + innerW, cy + evH + 8f)
                drawCardRect(c, evRect, 10f, GLASS_ELEVATED, HAIRLINE_BORDER)
                var ey = cy + 6f
                audioLayout?.let {
                    drawLayout(c, it, MARGIN + pad + 8f, ey)
                    ey += it.height + 6f
                }
                visualLayout?.let {
                    drawLayout(c, it, MARGIN + pad + 8f, ey)
                }
                cy += evH + 18f
            }

            // Bottom DIY / Shop / Difficulty strip
            strokePaint.color = HAIRLINE_BORDER
            strokePaint.strokeWidth = 1f
            c.drawLine(MARGIN + pad, cy, MARGIN + pad + innerW, cy, strokePaint)
            cy += 8f
            val colW = innerW / 3f
            drawCostPair(c, "DIY Parts", cause.diyCostRange.ifBlank { "--" }, MARGIN + pad, cy, colW)
            drawCostPair(c, "Shop Total", cause.shopCostRange.ifBlank { "--" }, MARGIN + pad + colW, cy, colW)
            drawCostPair(c, "Difficulty", cause.difficulty.ifBlank { "Moderate" }, MARGIN + pad + colW * 2f, cy, colW)

            y = cardTop + totalH + 10f
        }

        private fun drawCostPair(c: Canvas, label: String, value: String, x: Float, yPos: Float, maxW: Float) {
            c.drawText(label, x, yPos + 8f, makeTextPaint(8f, TEXT_MUTED))
            val valPaint = makeTextPaint(9.8f, TEXT_PRIMARY, bold = true)
            c.drawText(elideText(value, valPaint, maxW - 8f), x, yPos + 20f, valPaint)
        }

        private fun drawAudioAnalysisCard(report: DiagnosticReport) {
            val pad = 14f
            val innerW = CONTENT_WIDTH - pad * 2f
            val summaryLayout = makeLayout(
                report.audioSummary.ifBlank { "No audio summary returned." },
                makeTextPaint(10f, TEXT_PRIMARY),
                innerW
            )
            val tags = report.audioCharacteristics.take(8).map { it to ELECTRIC_BLUE }
            val tagsH = if (tags.isNotEmpty()) measureChipRowsHeight(tags.map { it.first }, innerW) + 8f else 0f
            val totalH = pad + 20f + summaryLayout.height + tagsH + pad

            val c = ensureSpace(totalH)
            val cardTop = y
            val rect = RectF(MARGIN, cardTop, MARGIN + CONTENT_WIDTH, cardTop + totalH)
            drawCardRect(c, rect, 14f, GLASS_SURFACE, HAIRLINE_BORDER)
            drawEyebrowInCard(c, "AUDIO SIGNATURE ANALYSIS", CYAN_PRIMARY, MARGIN + pad, cardTop + pad)
            var cy = cardTop + pad + 20f
            drawLayout(c, summaryLayout, MARGIN + pad, cy)
            cy += summaryLayout.height + 8f
            if (tags.isNotEmpty()) {
                drawChipRows(c, tags, MARGIN + pad, cy, innerW)
            }
            y = cardTop + totalH + 10f
        }

        private fun drawBulletsCard(
            eyebrow: String,
            eyebrowColor: Int,
            summary: String?,
            bullets: List<String>
        ) {
            val pad = 14f
            val innerW = CONTENT_WIDTH - pad * 2f
            val sumLayout = summary?.takeIf { it.isNotBlank() }?.let {
                makeLayout(it, makeTextPaint(10f, TEXT_PRIMARY), innerW)
            }
            val bulletLayouts = bullets.map { b ->
                makeLayout("• $b", makeTextPaint(9.5f, TEXT_SECONDARY), innerW)
            }
            val totalH = pad + 20f +
                (sumLayout?.let { it.height + 8f } ?: 0f) +
                bulletLayouts.sumOf { it.height.toDouble() + 5.0 }.toFloat() + pad

            val c = ensureSpace(totalH)
            val cardTop = y
            val rect = RectF(MARGIN, cardTop, MARGIN + CONTENT_WIDTH, cardTop + totalH)
            drawCardRect(c, rect, 14f, GLASS_SURFACE, HAIRLINE_BORDER)
            drawEyebrowInCard(c, eyebrow, eyebrowColor, MARGIN + pad, cardTop + pad)
            var cy = cardTop + pad + 20f
            sumLayout?.let {
                drawLayout(c, it, MARGIN + pad, cy)
                cy += it.height + 8f
            }
            bulletLayouts.forEach { bl ->
                drawLayout(c, bl, MARGIN + pad, cy)
                cy += bl.height + 5f
            }
            y = cardTop + totalH + 10f
        }

        private fun drawStepCard(step: TroubleshootingStep, checked: Boolean) {
            val pad = 14f
            val innerW = CONTENT_WIDTH - pad * 2f
            val titleLayout = makeLayout(step.title, makeTextPaint(11.5f, TEXT_PRIMARY, bold = true), innerW - 34f)
            val instLayout = makeLayout(step.instructions, makeTextPaint(9.8f, TEXT_SECONDARY), innerW)

            val safetyLayout = step.safetyNote.takeIf { it.isNotBlank() }?.let {
                makeLayout("SAFETY: $it", makeTextPaint(9f, AMBER_CAUTION), innerW - 16f)
            }
            val confLayout = step.ifConfirmed.takeIf { it.isNotBlank() }?.let {
                makeLayout("IF CONFIRMED: $it", makeTextPaint(9f, TEXT_SECONDARY), innerW - 16f)
            }
            val ruledLayout = step.ifRuledOut.takeIf { it.isNotBlank() }?.let {
                makeLayout("IF RULED OUT: $it", makeTextPaint(9f, TEXT_SECONDARY), innerW - 16f)
            }

            val badgeH = max(24f, titleLayout.height.toFloat())
            val totalH = pad + badgeH + 8f + instLayout.height +
                (safetyLayout?.let { 10f + it.height + 12f } ?: 0f) +
                (confLayout?.let { 8f + it.height + 10f } ?: 0f) +
                (ruledLayout?.let { 8f + it.height + 10f } ?: 0f) + pad

            val c = ensureSpace(totalH)
            val cardTop = y
            val borderColor = if (checked) Color.argb(120, 16, 185, 129) else HAIRLINE_BORDER
            drawCardRect(c, RectF(MARGIN, cardTop, MARGIN + CONTENT_WIDTH, cardTop + totalH), 14f, GLASS_SURFACE, borderColor)

            var cy = cardTop + pad
            val circleColor = if (checked) EMERALD_SAFE else CYAN_PRIMARY
            bgPaint.color = Color.argb(38, Color.red(circleColor), Color.green(circleColor), Color.blue(circleColor))
            c.drawCircle(MARGIN + pad + 11f, cy + 11f, 11f, bgPaint)
            strokePaint.color = circleColor
            strokePaint.strokeWidth = 1.2f
            c.drawCircle(MARGIN + pad + 11f, cy + 11f, 11f, strokePaint)
            val numPaint = makeTextPaint(9.5f, circleColor, bold = true, align = Paint.Align.CENTER)
            c.drawText(if (checked) "✓" else step.stepNumber.toString(), MARGIN + pad + 11f, cy + 14.5f, numPaint)

            drawLayout(c, titleLayout, MARGIN + pad + 30f, cy + 2f)
            cy += badgeH + 8f

            drawLayout(c, instLayout, MARGIN + pad, cy)
            cy += instLayout.height

            safetyLayout?.let {
                cy += 10f
                val boxH = it.height + 12f
                drawCardRect(
                    c, RectF(MARGIN + pad, cy, MARGIN + pad + innerW, cy + boxH), 10f,
                    Color.argb(26, 251, 191, 36), Color.argb(110, 251, 191, 36)
                )
                drawLayout(c, it, MARGIN + pad + 8f, cy + 6f)
                cy += boxH
            }
            confLayout?.let {
                cy += 8f
                val boxH = it.height + 10f
                drawCardRect(c, RectF(MARGIN + pad, cy, MARGIN + pad + innerW, cy + boxH), 10f, GLASS_ELEVATED, Color.argb(90, 16, 185, 129))
                drawLayout(c, it, MARGIN + pad + 8f, cy + 5f)
                cy += boxH
            }
            ruledLayout?.let {
                cy += 8f
                val boxH = it.height + 10f
                drawCardRect(c, RectF(MARGIN + pad, cy, MARGIN + pad + innerW, cy + boxH), 10f, GLASS_ELEVATED, HAIRLINE_BORDER)
                drawLayout(c, it, MARGIN + pad + 8f, cy + 5f)
            }

            y = cardTop + totalH + 10f
        }

        private fun drawChatBubble(isUser: Boolean, text: String) {
            val bubbleW = CONTENT_WIDTH * 0.86f
            val pad = 12f
            val roleLabel = if (isUser) "You" else "SonoCar Mechanic"
            val roleColor = if (isUser) CYAN_PRIMARY else ELECTRIC_BLUE
            val msgLayout = makeLayout(text, makeTextPaint(9.8f, TEXT_PRIMARY), bubbleW - pad * 2f)
            val totalH = pad + 14f + msgLayout.height + pad

            val c = ensureSpace(totalH)
            val bx = if (isUser) MARGIN + CONTENT_WIDTH - bubbleW else MARGIN
            val rect = RectF(bx, y, bx + bubbleW, y + totalH)
            val fill = if (isUser) Color.argb(36, 0, 229, 255) else GLASS_ELEVATED
            val border = if (isUser) Color.argb(115, 0, 229, 255) else HAIRLINE_BORDER
            drawCardRect(c, rect, 12f, fill, border)

            c.drawText(roleLabel, bx + pad, y + pad + 8f, makeTextPaint(8.5f, roleColor, bold = true))
            drawLayout(c, msgLayout, bx + pad, y + pad + 14f)
            y += totalH + 8f
        }

        private fun drawSectionEyebrow(title: String, accentColor: Int) {
            val c = ensureSpace(22f)
            drawEyebrowInCard(c, title, accentColor, MARGIN, y)
            y += 18f
        }

        private fun drawEyebrowInCard(c: Canvas, title: String, accentColor: Int, x: Float, yPos: Float) {
            bgPaint.color = accentColor
            c.drawRoundRect(RectF(x, yPos, x + 3f, yPos + 11f), 1.5f, 1.5f, bgPaint)
            c.drawText(title, x + 8f, yPos + 9.5f, makeTextPaint(8.5f, TEXT_SECONDARY, bold = true))
        }

        private fun measureChipRowsHeight(labels: List<String>, maxWidth: Float): Float {
            if (labels.isEmpty()) return 0f
            val tp = makeTextPaint(8.5f, TEXT_PRIMARY, bold = true)
            var rowX = 0f
            var rows = 1
            for (label in labels) {
                val cw = min(maxWidth, tp.measureText(label) + 16f)
                if (rowX > 0f && rowX + cw > maxWidth) {
                    rows++
                    rowX = cw + 6f
                } else {
                    rowX += cw + 6f
                }
            }
            return rows * 18f + (rows - 1) * 5f
        }

        private fun drawChipRows(
            c: Canvas,
            chips: List<Pair<String, Int>>,
            startX: Float,
            startY: Float,
            maxWidth: Float
        ) {
            if (chips.isEmpty()) return
            val tp = makeTextPaint(8.5f, TEXT_PRIMARY, bold = true)
            var cx = startX
            var cy = startY
            for ((label, col) in chips) {
                val cw = min(maxWidth, tp.measureText(label) + 16f)
                if (cx > startX && (cx - startX) + cw > maxWidth) {
                    cx = startX
                    cy += 23f
                }
                val r = RectF(cx, cy, cx + cw, cy + 18f)
                drawCardRect(
                    c, r, 9f,
                    Color.argb(30, Color.red(col), Color.green(col), Color.blue(col)),
                    Color.argb(115, Color.red(col), Color.green(col), Color.blue(col))
                )
                val p = makeTextPaint(8.5f, col, bold = true)
                c.drawText(elideText(label, p, cw - 12f), cx + 8f, cy + 12f, p)
                cx += cw + 6f
            }
        }

        private fun drawBitmapRounded(c: Canvas, path: String, target: RectF, radius: Float) {
            val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(path, opts)
            val sample = max(1, min(opts.outWidth / 240, opts.outHeight / 240))
            val decodeOpts = BitmapFactory.Options().apply {
                inSampleSize = sample
                inPreferredConfig = Bitmap.Config.ARGB_8888
            }
            val bmp = runCatching { BitmapFactory.decodeFile(path, decodeOpts) }.getOrNull()
            if (bmp == null) {
                drawCardRect(c, target, radius, GLASS_ELEVATED, HAIRLINE_BORDER)
                return
            }
            try {
                runCatching {
                    c.save()
                    val clipPath = Path().apply { addRoundRect(target, radius, radius, Path.Direction.CW) }
                    c.clipPath(clipPath)
                    val srcRatio = bmp.width.toFloat() / max(1, bmp.height)
                    val dstRatio = target.width() / max(1f, target.height())
                    val srcRect = if (srcRatio > dstRatio) {
                        val cropW = (bmp.height * dstRatio).roundToInt()
                        val left = ((bmp.width - cropW) / 2).coerceAtLeast(0)
                        Rect(left, 0, left + cropW, bmp.height)
                    } else {
                        val cropH = (bmp.width / dstRatio).roundToInt()
                        val top = ((bmp.height - cropH) / 2).coerceAtLeast(0)
                        Rect(0, top, bmp.width, top + cropH)
                    }
                    c.drawBitmap(bmp, srcRect, target, Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG))
                    c.restore()
                    strokePaint.color = HAIRLINE_BORDER
                    strokePaint.strokeWidth = 1f
                    c.drawRoundRect(target, radius, radius, strokePaint)
                }.onFailure {
                    runCatching { c.restore() }
                    drawCardRect(c, target, radius, GLASS_ELEVATED, HAIRLINE_BORDER)
                }
            } finally {
                bmp.recycle()
            }
        }

        private fun drawCardRect(c: Canvas, rect: RectF, radius: Float, fillColor: Int, borderColor: Int?) {
            bgPaint.shader = null
            bgPaint.color = fillColor
            c.drawRoundRect(rect, radius, radius, bgPaint)
            if (borderColor != null) {
                strokePaint.color = borderColor
                strokePaint.strokeWidth = 1f
                c.drawRoundRect(rect, radius, radius, strokePaint)
            }
        }

        private fun urgencyColor(level: UrgencyLevel): Int = when (level) {
            UrgencyLevel.SAFE_TO_DRIVE -> EMERALD_SAFE
            UrgencyLevel.SERVICE_SOON -> AMBER_CAUTION
            UrgencyLevel.DRIVE_WITH_CAUTION -> ORANGE_WARNING
            UrgencyLevel.DO_NOT_DRIVE -> CRIMSON_DANGER
        }

        private fun makeTextPaint(
            sizeSp: Float,
            color: Int,
            bold: Boolean = false,
            align: Paint.Align = Paint.Align.LEFT
        ): TextPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            this.textSize = sizeSp
            this.color = color
            this.textAlign = align
            this.typeface = if (bold) Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            else Typeface.create(Typeface.SANS_SERIF, Typeface.NORMAL)
        }

        private fun makeLayout(text: String, paint: TextPaint, width: Float): StaticLayout {
            val safeWidth = max(40, width.roundToInt())
            return StaticLayout.Builder.obtain(text, 0, text.length, paint, safeWidth)
                .setAlignment(Layout.Alignment.ALIGN_NORMAL)
                .setLineSpacing(2.5f, 1.0f)
                .setIncludePad(false)
                .build()
        }

        private fun drawLayout(c: Canvas, layout: StaticLayout, x: Float, yPos: Float) {
            c.save()
            c.translate(x, yPos)
            layout.draw(c)
            c.restore()
        }

        private fun elideText(text: String, paint: TextPaint, maxW: Float): String {
            if (maxW <= 8f || text.isEmpty()) return ""
            if (paint.measureText(text) <= maxW) return text
            var end = text.length
            while (end > 1 && paint.measureText(text.substring(0, end) + "…") > maxW) {
                end--
            }
            return text.substring(0, end) + "…"
        }

        private fun formatSec(sec: Double): String {
            val total = max(0, sec.roundToInt())
            val mins = total / 60
            val rem = total % 60
            return String.format(Locale.US, "%d:%02d", mins, rem)
        }
    }
}
