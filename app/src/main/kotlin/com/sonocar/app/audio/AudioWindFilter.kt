package com.sonocar.app.audio

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.tan

enum class WindSeverity {
    CLEAN,
    MODERATE,
    SEVERE
}

data class AudioQualityReport(
    val severity: WindSeverity,
    val clippedSampleRatio: Float,
    val sub150HzRatio: Float,
    val lowEndBurstScore: Float,
    val warningTitle: String? = null,
    val warningMessage: String? = null
)

object AudioWindFilter {

    private const val STFT_SIZE = 2048
    private const val STFT_HOP = 1024
    private const val HIGH_PASS_CUTOFF_HZ = 160.0

    /**
     * Evaluates raw mono PCM for microphone wind buffeting, clipping, and sub-150 Hz road/wind rumble.
     */
    fun assessAudioQuality(samples: FloatArray, sampleRateHz: Int): AudioQualityReport {
        if (samples.isEmpty() || sampleRateHz <= 0) {
            return AudioQualityReport(
                severity = WindSeverity.CLEAN,
                clippedSampleRatio = 0f,
                sub150HzRatio = 0f,
                lowEndBurstScore = 0f
            )
        }

        var clippedCount = 0
        for (s in samples) {
            if (abs(s) >= 0.985f) {
                clippedCount++
            }
        }
        val clippedRatio = clippedCount.toFloat() / samples.size.toFloat()

        val hannWindow = DoubleArray(STFT_SIZE) { n ->
            0.5 * (1.0 - cos(2.0 * PI * n / (STFT_SIZE - 1)))
        }
        val binHz = sampleRateHz.toDouble() / STFT_SIZE
        val minDiagBin = max(1, ceil(20.0 / binHz).toInt())
        val cutoff150Bin = min(STFT_SIZE / 2, floor(150.0 / binHz).toInt())
        val maxDiagBin = min(STFT_SIZE / 2, floor(min(10000.0, sampleRateHz / 2.0) / binHz).toInt())

        val frameCount = max(1, ((samples.size - STFT_SIZE) / STFT_HOP) + 1)
        val stride = max(1, ceil(frameCount / 80.0).toInt())

        val real = DoubleArray(STFT_SIZE)
        val imag = DoubleArray(STFT_SIZE)
        var totalLowPower = 0.0
        var totalDiagPower = 0.0

        var frameIdx = 0
        var start = 0
        while (frameIdx < frameCount) {
            if (frameIdx % stride == 0) {
                for (i in 0 until STFT_SIZE) {
                    val sample = if (start + i < samples.size) samples[start + i].toDouble() else 0.0
                    real[i] = sample * hannWindow[i]
                    imag[i] = 0.0
                }
                FftMath.fft(real, imag)
                for (b in minDiagBin..maxDiagBin) {
                    val magSq = real[b] * real[b] + imag[b] * imag[b]
                    totalDiagPower += magSq
                    if (b <= cutoff150Bin) {
                        totalLowPower += magSq
                    }
                }
            }
            frameIdx++
            start += STFT_HOP
        }

        val sub150HzRatio = if (totalDiagPower > 1e-9) {
            (totalLowPower / totalDiagPower).toFloat().coerceIn(0f, 1f)
        } else {
            0f
        }

        // Low-end burst score across 250ms windows: high peak + dominant sub-150Hz energy in that window.
        val winSize = max(STFT_SIZE, (sampleRateHz * 0.25).toInt())
        val winCount = max(1, samples.size / winSize)
        var burstWindows = 0
        for (w in 0 until winCount) {
            val wStart = w * winSize
            val wEnd = min(samples.size, wStart + winSize)
            var winPeak = 0f
            for (i in wStart until wEnd) {
                val a = abs(samples[i])
                if (a > winPeak) winPeak = a
            }
            if (winPeak >= 0.92f) {
                // Measure FFT low-band dominance inside this 250ms slice
                for (i in 0 until STFT_SIZE) {
                    val idx = wStart + i
                    val s = if (idx < wEnd) samples[idx].toDouble() else 0.0
                    real[i] = s * hannWindow[i]
                    imag[i] = 0.0
                }
                FftMath.fft(real, imag)
                var wLow = 0.0
                var wTot = 0.0
                for (b in minDiagBin..maxDiagBin) {
                    val p = real[b] * real[b] + imag[b] * imag[b]
                    wTot += p
                    if (b <= cutoff150Bin) wLow += p
                }
                if (wTot > 1e-9 && (wLow / wTot) >= 0.55) {
                    burstWindows++
                }
            }
        }
        val lowEndBurstScore = burstWindows.toFloat() / winCount.toFloat()

        val severity = when {
            clippedRatio >= 0.008f ||
                (clippedRatio >= 0.002f && sub150HzRatio >= 0.55f) ||
                (lowEndBurstScore >= 0.35f && sub150HzRatio >= 0.65f) -> WindSeverity.SEVERE
            sub150HzRatio >= 0.45f || clippedRatio >= 0.002f -> WindSeverity.MODERATE
            else -> WindSeverity.CLEAN
        }

        val (warningTitle, warningMessage) = when (severity) {
            WindSeverity.SEVERE ->
                "Heavy Wind / Clipping Detected" to
                    "Wind buffeting maxed out the mic in parts of this clip. Turn on the Road / Wind Noise Filter below and preview playback—if mechanical sounds are still buried, re-record out of direct airflow."
            WindSeverity.MODERATE ->
                "Noticeable Road / Wind Rumble" to
                    "Low-end road or wind noise (<150 Hz) is strong here. Enable Road / Wind Noise Filter below for rattles, squeals, or ticks (leave it off if hunting a deep low-end wheel bearing or exhaust drone)."
            WindSeverity.CLEAN -> null to null
        }

        return AudioQualityReport(
            severity = severity,
            clippedSampleRatio = clippedRatio,
            sub150HzRatio = sub150HzRatio,
            lowEndBurstScore = lowEndBurstScore,
            warningTitle = warningTitle,
            warningMessage = warningMessage
        )
    }

    /**
     * Applies a 4th-order 160 Hz Butterworth high-pass filter, STFT stationary road-floor reduction,
     * and safe makeup gain with limiting. Returns a new FloatArray of the same length.
     */
    fun applyRoadWindFilter(samples: FloatArray, sampleRateHz: Int): FloatArray {
        if (samples.size < STFT_SIZE || sampleRateHz <= 0) {
            return samples.copyOf()
        }

        // Stage A: 4th-order Butterworth High-Pass @ 160 Hz (two cascaded RBJ biquad sections)
        val fc = min(HIGH_PASS_CUTOFF_HZ, sampleRateHz * 0.45)
        val stage1 = BiquadHighPass(sampleRateHz.toDouble(), fc, q = 0.54119610)
        val stage2 = BiquadHighPass(sampleRateHz.toDouble(), fc, q = 1.30656296)

        val hp = DoubleArray(samples.size)
        for (i in samples.indices) {
            hp[i] = stage2.process(stage1.process(samples[i].toDouble()))
        }

        // Stage B: 2048-pt STFT with 50% overlap and symmetric sine analysis + synthesis window
        val halfBins = STFT_SIZE / 2
        val window = DoubleArray(STFT_SIZE) { n ->
            sin(PI * (n + 0.5) / STFT_SIZE)
        }

        val frameStarts = mutableListOf<Int>()
        var pos = 0
        while (pos < hp.size) {
            frameStarts.add(pos)
            if (pos + STFT_SIZE >= hp.size) break
            pos += STFT_HOP
        }
        val numFrames = frameStarts.size
        val frameReal = Array(numFrames) { DoubleArray(STFT_SIZE) }
        val frameImag = Array(numFrames) { DoubleArray(STFT_SIZE) }
        val frameMag = Array(numFrames) { DoubleArray(halfBins + 1) }

        for (f in 0 until numFrames) {
            val fStart = frameStarts[f]
            val re = frameReal[f]
            val im = frameImag[f]
            for (n in 0 until STFT_SIZE) {
                val idx = fStart + n
                val s = if (idx < hp.size) hp[idx] else 0.0
                re[n] = s * window[n]
                im[n] = 0.0
            }
            FftMath.fft(re, im)
            val mags = frameMag[f]
            for (b in 0..halfBins) {
                mags[b] = kotlin.math.sqrt(re[b] * re[b] + im[b] * im[b])
            }
        }

        // Estimate stationary road/wind floor at the 20th percentile per bin across frames,
        // capped by local spectral-neighbor median so continuous narrowband whines/squeals are preserved.
        val temporalP20 = DoubleArray(halfBins + 1)
        val col = DoubleArray(numFrames)
        val p20Index = ((numFrames - 1) * 0.20).toInt().coerceIn(0, numFrames - 1)
        for (b in 0..halfBins) {
            for (f in 0 until numFrames) {
                col[f] = frameMag[f][b]
            }
            col.sort()
            temporalP20[b] = col[p20Index]
        }

        val noiseFloor = DoubleArray(halfBins + 1)
        val neighborBuf = DoubleArray(24)
        for (b in 0..halfBins) {
            var nCount = 0
            for (d in -12..12) {
                if (abs(d) < 3) continue
                val nb = b + d
                if (nb in 0..halfBins) {
                    neighborBuf[nCount++] = temporalP20[nb]
                }
            }
            if (nCount > 0) {
                neighborBuf.sort(0, nCount)
                val neighborMedian = neighborBuf[nCount / 2]
                noiseFloor[b] = min(temporalP20[b], neighborMedian * 1.15)
            } else {
                noiseFloor[b] = temporalP20[b]
            }
        }

        // Apply smoothed spectral subtraction gains & inverse FFT overlap-add
        val out = DoubleArray(hp.size + STFT_SIZE)
        val norm = DoubleArray(hp.size + STFT_SIZE)
        val rawGain = DoubleArray(halfBins + 1)
        val smoothGain = DoubleArray(halfBins + 1)

        for (f in 0 until numFrames) {
            val mags = frameMag[f]
            for (b in 0..halfBins) {
                val g = 1.0 - 1.35 * (noiseFloor[b] / max(mags[b], 1e-9))
                rawGain[b] = max(0.15, min(1.0, g))
            }
            for (b in 0..halfBins) {
                val left = rawGain[max(0, b - 1)]
                val center = rawGain[b]
                val right = rawGain[min(halfBins, b + 1)]
                smoothGain[b] = 0.25 * left + 0.5 * center + 0.25 * right
            }

            val re = frameReal[f]
            val im = frameImag[f]
            re[0] *= smoothGain[0]
            im[0] *= smoothGain[0]
            re[halfBins] *= smoothGain[halfBins]
            im[halfBins] *= smoothGain[halfBins]
            for (b in 1 until halfBins) {
                val g = smoothGain[b]
                re[b] *= g
                im[b] *= g
                val mirror = STFT_SIZE - b
                re[mirror] *= g
                im[mirror] *= g
            }

            // Conjugate-invert FFT using forward fft
            for (i in 0 until STFT_SIZE) {
                im[i] = -im[i]
            }
            FftMath.fft(re, im)
            val fStart = frameStarts[f]
            for (n in 0 until STFT_SIZE) {
                val invSample = (re[n] / STFT_SIZE) * window[n]
                out[fStart + n] += invSample
                norm[fStart + n] += window[n] * window[n]
            }
        }

        val result = FloatArray(samples.size)
        var maxAbs = 0f
        for (i in result.indices) {
            val denom = max(norm[i], 1e-6)
            val valD = out[i] / denom
            val fVal = if (valD.isFinite()) valD.toFloat() else 0f
            result[i] = fVal
            val a = abs(fVal)
            if (a > maxAbs) maxAbs = a
        }

        // Stage C: Safe makeup gain and peak clamp
        val gainScale = if (maxAbs in 0.001f..0.45f) {
            min(2.5f, 0.85f / maxAbs)
        } else {
            1.0f
        }

        for (i in result.indices) {
            val scaled = result[i] * gainScale
            result[i] = scaled.coerceIn(-0.98f, 0.98f)
        }
        return result
    }

    /**
     * Encodes mono [-1, 1] PCM samples into a 16-bit little-endian RIFF/WAVE ByteArray.
     */
    fun encodeMonoWav16(samples: FloatArray, sampleRateHz: Int): ByteArray {
        val safeRate = max(8000, sampleRateHz)
        val dataBytes = samples.size * 2
        val totalBytes = 44 + dataBytes
        val out = ByteArray(totalBytes)

        // "RIFF"
        out[0] = 'R'.code.toByte()
        out[1] = 'I'.code.toByte()
        out[2] = 'F'.code.toByte()
        out[3] = 'F'.code.toByte()
        writeIntLE(out, 4, 36 + dataBytes)
        // "WAVE"
        out[8] = 'W'.code.toByte()
        out[9] = 'A'.code.toByte()
        out[10] = 'V'.code.toByte()
        out[11] = 'E'.code.toByte()
        // "fmt "
        out[12] = 'f'.code.toByte()
        out[13] = 'm'.code.toByte()
        out[14] = 't'.code.toByte()
        out[15] = ' '.code.toByte()
        writeIntLE(out, 16, 16) // Subchunk1Size for PCM
        writeShortLE(out, 20, 1) // AudioFormat = 1 (PCM)
        writeShortLE(out, 22, 1) // NumChannels = 1 (Mono)
        writeIntLE(out, 24, safeRate)
        writeIntLE(out, 28, safeRate * 2) // ByteRate = SampleRate * 1 * 2
        writeShortLE(out, 32, 2) // BlockAlign = 2
        writeShortLE(out, 34, 16) // BitsPerSample = 16
        // "data"
        out[36] = 'd'.code.toByte()
        out[37] = 'a'.code.toByte()
        out[38] = 't'.code.toByte()
        out[39] = 'a'.code.toByte()
        writeIntLE(out, 40, dataBytes)

        var offset = 44
        for (s in samples) {
            val clamped = s.coerceIn(-1f, 1f)
            val pcm16 = (clamped * 32767f).toInt().coerceIn(-32768, 32767)
            out[offset++] = (pcm16 and 0xFF).toByte()
            out[offset++] = ((pcm16 ushr 8) and 0xFF).toByte()
        }
        return out
    }

    private fun writeIntLE(buf: ByteArray, offset: Int, value: Int) {
        buf[offset] = (value and 0xFF).toByte()
        buf[offset + 1] = ((value ushr 8) and 0xFF).toByte()
        buf[offset + 2] = ((value ushr 16) and 0xFF).toByte()
        buf[offset + 3] = ((value ushr 24) and 0xFF).toByte()
    }

    private fun writeShortLE(buf: ByteArray, offset: Int, value: Int) {
        buf[offset] = (value and 0xFF).toByte()
        buf[offset + 1] = ((value ushr 8) and 0xFF).toByte()
    }

    private class BiquadHighPass(sampleRateHz: Double, cutoffHz: Double, q: Double) {
        private val b0: Double
        private val b1: Double
        private val b2: Double
        private val a1: Double
        private val a2: Double
        private var z1 = 0.0
        private var z2 = 0.0

        init {
            val omega = 2.0 * PI * cutoffHz / sampleRateHz
            val cosW = cos(omega)
            val alpha = sin(omega) / (2.0 * q)
            val a0 = 1.0 + alpha
            b0 = ((1.0 + cosW) * 0.5) / a0
            b1 = (-(1.0 + cosW)) / a0
            b2 = ((1.0 + cosW) * 0.5) / a0
            a1 = (-2.0 * cosW) / a0
            a2 = (1.0 - alpha) / a0
        }

        fun process(x: Double): Double {
            val y = b0 * x + z1
            z1 = b1 * x - a1 * y + z2
            z2 = b2 * x - a2 * y
            return y
        }
    }
}
