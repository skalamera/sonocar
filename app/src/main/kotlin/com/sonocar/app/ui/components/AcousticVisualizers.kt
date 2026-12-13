package com.sonocar.app.ui.components

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.sonocar.app.model.PeakAcousticEvent
import com.sonocar.app.ui.theme.AmberCaution
import com.sonocar.app.ui.theme.CrimsonDanger
import com.sonocar.app.ui.theme.CyanDeep
import com.sonocar.app.ui.theme.CyanPrimary
import com.sonocar.app.ui.theme.ElectricBlue
import com.sonocar.app.ui.theme.GlassSurface
import com.sonocar.app.ui.theme.HairlineBorder
import com.sonocar.app.ui.theme.IndigoPulse
import com.sonocar.app.ui.theme.TextMuted
import com.sonocar.app.ui.theme.TextPrimary
import com.sonocar.app.ui.theme.TextSecondary
import kotlin.math.roundToInt

@Composable
fun WaveformTimelineCanvas(
    envelope: List<Float>,
    peakEvents: List<PeakAcousticEvent>,
    durationMs: Long,
    currentPositionMs: Long,
    onSeekSeconds: (Double) -> Unit,
    modifier: Modifier = Modifier
) {
    val safeDurationSec = (durationMs / 1000.0).coerceAtLeast(0.1)
    val playFraction = (currentPositionMs.toDouble() / durationMs.coerceAtLeast(1L)).toFloat().coerceIn(0f, 1f)
    val bars = if (envelope.isEmpty()) List(48) { 0.1f } else envelope

    GlassCard(
        modifier = modifier,
        cornerRadius = 18.dp,
        contentPadding = 14.dp
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            SectionEyebrow("WAVEFORM TIMELINE · TAP TO SEEK")
            Text(
                text = "${formatSeconds(currentPositionMs / 1000.0)} / ${formatSeconds(safeDurationSec)}",
                style = MaterialTheme.typography.labelMedium,
                color = CyanPrimary,
                fontWeight = FontWeight.SemiBold
            )
        }
        Spacer(Modifier.height(12.dp))
        Canvas(
            modifier = Modifier
                .fillMaxWidth()
                .height(78.dp)
                .pointerInput(durationMs) {
                    detectTapGestures { offset ->
                        val frac = (offset.x / size.width.toFloat()).coerceIn(0f, 1f)
                        onSeekSeconds(frac * safeDurationSec)
                    }
                }
        ) {
            val count = bars.size
            val gap = 3.dp.toPx()
            val barWidth = ((size.width - gap * (count - 1)) / count).coerceAtLeast(2f)
            val centerY = size.height / 2f

            // Subtle horizontal centerline
            drawLine(
                color = HairlineBorder.copy(alpha = 0.8f),
                start = Offset(0f, centerY),
                end = Offset(size.width, centerY),
                strokeWidth = 1.dp.toPx()
            )

            for (i in 0 until count) {
                val amp = bars[i].coerceIn(0.06f, 1f)
                val barHeight = amp * (size.height * 0.82f)
                val x = i * (barWidth + gap)
                val barFrac = i.toFloat() / count.toFloat()
                val played = barFrac <= playFraction
                val color = when {
                    played -> CyanPrimary
                    amp > 0.78f -> ElectricBlue.copy(alpha = 0.65f)
                    else -> HairlineBorder
                }
                drawRoundRect(
                    color = color,
                    topLeft = Offset(x, centerY - barHeight / 2f),
                    size = Size(barWidth, barHeight),
                    cornerRadius = CornerRadius(barWidth / 2f, barWidth / 2f)
                )
            }

            // Peak anomaly pins
            for (event in peakEvents) {
                val frac = (event.timestampSec / safeDurationSec).toFloat().coerceIn(0f, 1f)
                val px = frac * size.width
                drawCircle(
                    color = AmberCaution.copy(alpha = 0.25f),
                    radius = 7.dp.toPx(),
                    center = Offset(px, 7.dp.toPx())
                )
                drawCircle(
                    color = AmberCaution,
                    radius = 3.5.dp.toPx(),
                    center = Offset(px, 7.dp.toPx())
                )
            }

            // Playhead cursor with soft cyan halo
            val playX = playFraction * size.width
            drawLine(
                color = CyanPrimary.copy(alpha = 0.3f),
                start = Offset(playX, 0f),
                end = Offset(playX, size.height),
                strokeWidth = 6.dp.toPx()
            )
            drawLine(
                color = TextPrimary,
                start = Offset(playX, 0f),
                end = Offset(playX, size.height),
                strokeWidth = 2.dp.toPx()
            )
        }
    }
}

@Composable
fun SpectrumChartCanvas(
    bands: List<Float>,
    dominantFreqHz: Double,
    lowRatio: Float,
    midRatio: Float,
    highRatio: Float,
    modifier: Modifier = Modifier
) {
    val safeBands = if (bands.isEmpty()) List(32) { 0f } else bands
    GlassCard(
        modifier = modifier,
        cornerRadius = 18.dp,
        contentPadding = 14.dp
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            SectionEyebrow("FFT SPECTRUM · 20 Hz – 10 kHz")
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(8.dp))
                    .background(CyanPrimary.copy(alpha = 0.14f))
                    .border(1.dp, CyanPrimary.copy(alpha = 0.35f), RoundedCornerShape(8.dp))
                    .padding(horizontal = 8.dp, vertical = 3.dp)
            ) {
                Text(
                    text = "Peak ${dominantFreqHz.roundToInt()} Hz",
                    style = MaterialTheme.typography.labelSmall,
                    color = CyanPrimary,
                    fontWeight = FontWeight.Bold
                )
            }
        }
        Spacer(Modifier.height(12.dp))
        Canvas(
            modifier = Modifier
                .fillMaxWidth()
                .height(88.dp)
        ) {
            // Subtle horizontal reference grid
            listOf(0.25f, 0.55f, 0.85f).forEach { frac ->
                val y = size.height * (1f - frac)
                drawLine(
                    color = HairlineBorder.copy(alpha = 0.6f),
                    start = Offset(0f, y),
                    end = Offset(size.width, y),
                    strokeWidth = 0.8.dp.toPx()
                )
            }

            val count = safeBands.size
            val gap = 3.dp.toPx()
            val barWidth = ((size.width - gap * (count - 1)) / count).coerceAtLeast(2f)

            for (i in 0 until count) {
                val level = safeBands[i].coerceIn(0.03f, 1f)
                val barH = level * (size.height - 6.dp.toPx())
                val x = i * (barWidth + gap)
                val topColor = when {
                    i < count * 0.36 -> CyanDeep
                    i < count * 0.72 -> CyanPrimary
                    else -> IndigoPulse
                }
                drawRoundRect(
                    brush = Brush.verticalGradient(
                        colors = listOf(
                            topColor.copy(alpha = 0.35f + 0.65f * level),
                            topColor.copy(alpha = 0.12f)
                        ),
                        startY = size.height - barH,
                        endY = size.height
                    ),
                    topLeft = Offset(x, size.height - barH),
                    size = Size(barWidth, barH),
                    cornerRadius = CornerRadius(3.dp.toPx(), 3.dp.toPx())
                )
            }
        }
        Spacer(Modifier.height(10.dp))
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            BandLegendChip("Low", "${(lowRatio * 100).roundToInt()}%", CyanDeep)
            BandLegendChip("Mid", "${(midRatio * 100).roundToInt()}%", CyanPrimary)
            BandLegendChip("High", "${(highRatio * 100).roundToInt()}%", IndigoPulse)
        }
    }
}

@Composable
private fun BandLegendChip(label: String, pct: String, dotColor: Color) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(
            modifier = Modifier
                .size(8.dp)
                .clip(CircleShape)
                .background(dotColor)
        )
        Spacer(Modifier.width(6.dp))
        Text(
            text = "$label · $pct",
            style = MaterialTheme.typography.labelMedium,
            color = TextSecondary
        )
    }
}

@Composable
fun LiveMicMeter(
    amplitude: Double,
    modifier: Modifier = Modifier
) {
    val clamped = amplitude.toFloat().coerceIn(0f, 1f)
    val animated by animateFloatAsState(
        targetValue = clamped,
        animationSpec = tween(durationMillis = 85),
        label = "micLevel"
    )
    val segments = 18
    Row(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(GlassSurface.copy(alpha = 0.88f))
            .border(1.dp, HairlineBorder, RoundedCornerShape(14.dp))
            .padding(horizontal = 12.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(
            text = "MIC",
            style = MaterialTheme.typography.labelSmall,
            color = TextSecondary,
            fontWeight = FontWeight.Bold
        )
        Spacer(Modifier.width(10.dp))
        Row(
            modifier = Modifier.weight(1f),
            horizontalArrangement = Arrangement.spacedBy(3.dp)
        ) {
            for (i in 0 until segments) {
                val threshold = (i + 1).toFloat() / segments
                val active = animated >= threshold * 0.65f
                val color = when {
                    !active -> HairlineBorder
                    i >= segments - 3 -> CrimsonDanger
                    i >= segments - 6 -> AmberCaution
                    i >= segments / 2 -> ElectricBlue
                    else -> CyanPrimary
                }
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .height(10.dp)
                        .clip(RoundedCornerShape(2.5.dp))
                        .background(color)
                )
            }
        }
        Spacer(Modifier.width(10.dp))
        Text(
            text = if (animated > 0.05f) "SIGNAL" else "QUIET",
            style = MaterialTheme.typography.labelSmall,
            color = if (animated > 0.05f) CyanPrimary else TextMuted,
            fontWeight = FontWeight.Bold
        )
    }
}

fun formatSeconds(seconds: Double): String {
    val total = seconds.roundToInt().coerceAtLeast(0)
    val mins = total / 60
    val secs = total % 60
    return "$mins:${secs.toString().padStart(2, '0')}"
}
