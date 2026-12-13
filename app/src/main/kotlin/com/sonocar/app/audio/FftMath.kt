package com.sonocar.app.audio

import com.sonocar.app.model.AcousticTelemetry
import com.sonocar.app.model.PeakAcousticEvent
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

object FftMath {

    private const val FFT_SIZE = 2048
    private const val FFT_HOP = 1024
    private const val WAVEFORM_BUCKETS = 64
    private const val SPECTRUM_BANDS = 32

    /**
     * In-place radix-2 Cooley-Tukey FFT. [real] and [imag] must have the same power-of-2 length.
     */
    fun fft(real: DoubleArray, imag: DoubleArray) {
        val n = real.size
        require(n == imag.size) { "real and imag arrays must have the same length" }
        require(n > 0 && (n and (n - 1)) == 0) { "FFT length must be a power of 2" }

        // Bit-reversal permutation
        var j = 0
        for (i in 1 until n) {
            var bit = n shr 1
            while (j and bit != 0) {
                j = j xor bit
                bit = bit shr 1
            }
            j = j xor bit
            if (i < j) {
                val tr = real[i]
                real[i] = real[j]
                real[j] = tr
                val ti = imag[i]
                imag[i] = imag[j]
                imag[j] = ti
            }
        }

        var len = 2
        while (len <= n) {
            val halfLen = len shr 1
            val angleStep = -2.0 * PI / len
            val wStepReal = cos(angleStep)
            val wStepImag = sin(angleStep)
            for (start in 0 until n step len) {
                var wReal = 1.0
                var wImag = 0.0
                for (k in 0 until halfLen) {
                    val evenIdx = start + k
                    val oddIdx = evenIdx + halfLen
                    val tReal = wReal * real[oddIdx] - wImag * imag[oddIdx]
                    val tImag = wReal * imag[oddIdx] + wImag * real[oddIdx]

                    real[oddIdx] = real[evenIdx] - tReal
                    imag[oddIdx] = imag[evenIdx] - tImag
                    real[evenIdx] += tReal
                    imag[evenIdx] += tImag

                    val nextWReal = wReal * wStepReal - wImag * wStepImag
                    wImag = wReal * wStepImag + wImag * wStepReal
                    wReal = nextWReal
                }
            }
            len = len shl 1
        }
    }

    fun analyzePcm(samples: FloatArray, sampleRateHz: Int): AcousticTelemetry {
        if (samples.isEmpty() || sampleRateHz <= 0) {
            return AcousticTelemetry(
                sampleRateHz = max(sampleRateHz, 44100),
                acousticCharacter = "No audio signal captured",
                waveformEnvelope = List(WAVEFORM_BUCKETS) { 0f },
                spectrumBands = List(SPECTRUM_BANDS) { 0f },
                localAcousticHints = listOf("The video had no decodable audio track. Try recording again with microphone access enabled.")
            )
        }

        val durationMs = (samples.size.toLong() * 1000L) / sampleRateHz
        var sumSq = 0.0
        var peakAbs = 0f
        for (s in samples) {
            val a = abs(s)
            if (a > peakAbs) peakAbs = a
            sumSq += (s * s).toDouble()
        }
        val rms = sqrt(sumSq / samples.size).toFloat()
        val rmsDb = linearToDb(rms)
        val peakDb = linearToDb(peakAbs)

        val waveformEnvelope = computeWaveformEnvelope(samples, WAVEFORM_BUCKETS)
        val avgPower = computeAveragedPowerSpectrum(samples, sampleRateHz)

        val nyquist = sampleRateHz / 2.0
        val binHz = sampleRateHz.toDouble() / FFT_SIZE
        val minDiagBin = max(1, ceil(30.0 / binHz).toInt())
        val maxDiagBin = min(avgPower.lastIndex, floor(min(10000.0, nyquist) / binHz).toInt())

        // Find dominant peak above 30 Hz (fallback to >= 1 bin if silent above 30 Hz)
        var peakBin = minDiagBin
        var peakPower = -1.0
        for (b in minDiagBin..maxDiagBin) {
            if (avgPower[b] > peakPower) {
                peakPower = avgPower[b]
                peakBin = b
            }
        }
        val dominantFreqHz = interpolatePeakFreq(avgPower, peakBin, binHz)

        // Find secondary peak at least 15% separated in frequency and >= 15% of primary peak power
        var secondaryBin: Int? = null
        var secondaryPower = 0.0
        for (b in (minDiagBin + 1) until maxDiagBin) {
            val isLocalMax = avgPower[b] > avgPower[b - 1] && avgPower[b] >= avgPower[b + 1]
            if (!isLocalMax) continue
            val freq = b * binHz
            val sep = abs(freq - dominantFreqHz) / max(dominantFreqHz, 1.0)
            if (sep >= 0.15 && avgPower[b] >= peakPower * 0.15 && avgPower[b] > secondaryPower) {
                secondaryPower = avgPower[b]
                secondaryBin = b
            }
        }
        val secondaryPeakHz = secondaryBin?.let { interpolatePeakFreq(avgPower, it, binHz) }

        // Spectral centroid & band ratios (Low: 20-250 Hz, Mid: 250-2000 Hz, High: 2000-10000 Hz)
        var weightedFreqSum = 0.0
        var magSum = 0.0
        var lowEnergy = 0.0
        var midEnergy = 0.0
        var highEnergy = 0.0
        val minBandBin = max(1, floor(20.0 / binHz).toInt())
        for (b in minBandBin..maxDiagBin) {
            val f = b * binHz
            val p = avgPower[b]
            val m = sqrt(p)
            weightedFreqSum += f * m
            magSum += m
            when {
                f < 250.0 -> lowEnergy += p
                f < 2000.0 -> midEnergy += p
                else -> highEnergy += p
            }
        }
        val centroidHz = if (magSum > 1e-12) weightedFreqSum / magSum else 0.0
        val totalBandEnergy = lowEnergy + midEnergy + highEnergy
        val lowRatio = if (totalBandEnergy > 1e-12) (lowEnergy / totalBandEnergy).toFloat() else 0f
        val midRatio = if (totalBandEnergy > 1e-12) (midEnergy / totalBandEnergy).toFloat() else 0f
        val highRatio = if (totalBandEnergy > 1e-12) (highEnergy / totalBandEnergy).toFloat() else 0f

        val spectrumBands = computeLogSpectrumBands(avgPower, binHz, min(10000.0, nyquist), SPECTRUM_BANDS)
        val cadence = detectPulseCadence(samples, sampleRateHz)
        val peakEvents = detectPeakEvents(samples, sampleRateHz)

        val character = buildCharacterLabel(
            dominantFreqHz = dominantFreqHz,
            lowRatio = lowRatio,
            midRatio = midRatio,
            highRatio = highRatio,
            isRhythmic = cadence.isRhythmic,
            pulseHz = cadence.pulseHz,
            rmsDb = rmsDb
        )
        val hints = buildLocalHints(
            dominantFreqHz = dominantFreqHz,
            lowRatio = lowRatio,
            midRatio = midRatio,
            highRatio = highRatio,
            isRhythmic = cadence.isRhythmic,
            pulseHz = cadence.pulseHz,
            peakDb = peakDb
        )

        return AcousticTelemetry(
            durationMs = durationMs,
            sampleRateHz = sampleRateHz,
            peakDbFs = peakDb,
            rmsDbFs = rmsDb,
            dominantFrequencyHz = round1(dominantFreqHz),
            secondaryPeakHz = secondaryPeakHz?.let { round1(it) },
            spectralCentroidHz = round1(centroidHz),
            lowBandRatio = lowRatio,
            midBandRatio = midRatio,
            highBandRatio = highRatio,
            estimatedPulseHz = cadence.pulseHz?.let { round2(it) },
            estimatedBpm = cadence.bpm?.let { round1(it) },
            isRhythmic = cadence.isRhythmic,
            acousticCharacter = character,
            waveformEnvelope = waveformEnvelope,
            spectrumBands = spectrumBands,
            peakEvents = peakEvents,
            localAcousticHints = hints
        )
    }

    private fun linearToDb(value: Float): Float {
        if (value <= 1e-5f) return -96f
        return max(-96f, 20f * log10(value))
    }

    private fun computeWaveformEnvelope(samples: FloatArray, buckets: Int): List<Float> {
        val out = FloatArray(buckets)
        val total = samples.size
        var maxVal = 0f
        for (b in 0 until buckets) {
            val start = (b.toLong() * total / buckets).toInt()
            val end = max(start + 1, ((b + 1).toLong() * total / buckets).toInt()).coerceAtMost(total)
            var sumSq = 0.0
            for (i in start until end) {
                sumSq += (samples[i] * samples[i]).toDouble()
            }
            val rms = sqrt(sumSq / (end - start)).toFloat()
            out[b] = rms
            if (rms > maxVal) maxVal = rms
        }
        return if (maxVal > 1e-5f) {
            out.map { (it / maxVal).coerceIn(0f, 1f) }
        } else {
            out.map { 0f }
        }
    }

    private fun computeAveragedPowerSpectrum(samples: FloatArray, sampleRateHz: Int): DoubleArray {
        val hann = DoubleArray(FFT_SIZE) { i ->
            0.5 * (1.0 - cos(2.0 * PI * i / (FFT_SIZE - 1)))
        }
        val framePowers = mutableListOf<DoubleArray>()
        val frameRmsList = mutableListOf<Double>()

        val real = DoubleArray(FFT_SIZE)
        val imag = DoubleArray(FFT_SIZE)

        var offset = 0
        if (samples.size < FFT_SIZE) {
            real.fill(0.0)
            imag.fill(0.0)
            var sumSq = 0.0
            for (i in samples.indices) {
                val s = samples[i].toDouble()
                real[i] = s * hann[i]
                sumSq += s * s
            }
            fft(real, imag)
            val power = DoubleArray(FFT_SIZE / 2 + 1) { k -> real[k] * real[k] + imag[k] * imag[k] }
            return power
        }

        while (offset + FFT_SIZE <= samples.size) {
            var sumSq = 0.0
            for (i in 0 until FFT_SIZE) {
                val s = samples[offset + i].toDouble()
                real[i] = s * hann[i]
                imag[i] = 0.0
                sumSq += s * s
            }
            val frameRms = sqrt(sumSq / FFT_SIZE)
            fft(real, imag)
            val power = DoubleArray(FFT_SIZE / 2 + 1) { k -> real[k] * real[k] + imag[k] * imag[k] }
            framePowers.add(power)
            frameRmsList.add(frameRms)
            offset += FFT_HOP
        }

        if (framePowers.isEmpty()) return DoubleArray(FFT_SIZE / 2 + 1)

        val maxFrameRms = frameRmsList.maxOrNull() ?: 0.0
        val activeThreshold = maxFrameRms * 0.1
        val avg = DoubleArray(FFT_SIZE / 2 + 1)
        var used = 0
        for (idx in framePowers.indices) {
            if (maxFrameRms < 1e-5 || frameRmsList[idx] >= activeThreshold) {
                val fp = framePowers[idx]
                for (k in avg.indices) avg[k] += fp[k]
                used++
            }
        }
        val divisor = max(1, used).toDouble()
        for (k in avg.indices) avg[k] /= divisor
        return avg
    }

    private fun interpolatePeakFreq(power: DoubleArray, bin: Int, binHz: Double): Double {
        if (bin <= 0 || bin >= power.lastIndex) return bin * binHz
        val alpha = power[bin - 1]
        val beta = power[bin]
        val gamma = power[bin + 1]
        val denom = alpha - 2.0 * beta + gamma
        val shift = if (abs(denom) > 1e-15) (0.5 * (alpha - gamma) / denom).coerceIn(-0.5, 0.5) else 0.0
        return (bin + shift) * binHz
    }

    private fun computeLogSpectrumBands(
        avgPower: DoubleArray,
        binHz: Double,
        maxFreq: Double,
        numBands: Int
    ): List<Float> {
        val minFreq = 20.0
        val safeMax = max(minFreq * 2.0, maxFreq)
        val raw = DoubleArray(numBands)
        var peak = 0.0
        for (i in 0 until numBands) {
            val fLow = minFreq * (safeMax / minFreq).pow(i.toDouble() / numBands)
            val fHigh = minFreq * (safeMax / minFreq).pow((i + 1).toDouble() / numBands)
            val binStart = max(1, floor(fLow / binHz).toInt())
            val binEnd = min(avgPower.lastIndex, max(binStart, ceil(fHigh / binHz).toInt()))
            var sum = 0.0
            for (b in binStart..binEnd) {
                sum += avgPower[b]
            }
            val bandAvg = sum / max(1, binEnd - binStart + 1)
            val mag = sqrt(bandAvg)
            raw[i] = mag
            if (mag > peak) peak = mag
        }
        if (peak <= 1e-12) return List(numBands) { 0f }
        // Log-compressed scaling for clear visual spectrum display
        val floorRatio = 1e-3
        val logDenom = -log10(floorRatio)
        return raw.map { m ->
            val norm = (m / peak).coerceAtLeast(floorRatio)
            ((log10(norm) + logDenom) / logDenom).toFloat().coerceIn(0f, 1f)
        }
    }

    private data class CadenceResult(
        val isRhythmic: Boolean,
        val pulseHz: Double?,
        val bpm: Double?
    )

    private fun detectPulseCadence(samples: FloatArray, sampleRateHz: Int): CadenceResult {
        val hop = max(1, (sampleRateHz * 0.01).toInt()) // 10 ms -> ~100 Hz envelope rate
        val win = hop * 2
        if (samples.size < hop * 20) return CadenceResult(false, null, null)

        val envRate = sampleRateHz.toDouble() / hop
        val envLen = (samples.size - win) / hop + 1
        if (envLen < 20) return CadenceResult(false, null, null)

        val env = DoubleArray(envLen)
        var sum = 0.0
        for (i in 0 until envLen) {
            val start = i * hop
            var sq = 0.0
            for (j in 0 until win) {
                val s = samples[start + j].toDouble()
                sq += s * s
            }
            val rms = sqrt(sq / win)
            env[i] = rms
            sum += rms
        }

        val mean = sum / envLen
        if (mean < 1e-4) return CadenceResult(false, null, null)

        var acSq = 0.0
        val centered = DoubleArray(envLen) { i ->
            val c = env[i] - mean
            acSq += c * c
            c
        }
        val std = sqrt(acSq / envLen)
        // Steady tones have nearly flat RMS envelopes; only periodic impulses/modulations qualify
        if (std / mean < 0.14 || acSq < 1e-10) return CadenceResult(false, null, null)

        val minLag = max(2, ceil(envRate / 22.0).toInt())
        val maxLag = min(envLen / 2, floor(envRate / 1.4).toInt())
        if (minLag >= maxLag - 2) return CadenceResult(false, null, null)

        val corr = DoubleArray(maxLag + 1)
        for (lag in minLag..maxLag) {
            var num = 0.0
            var denomA = 0.0
            var denomB = 0.0
            val count = envLen - lag
            for (i in 0 until count) {
                val a = centered[i]
                val b = centered[i + lag]
                num += a * b
                denomA += a * a
                denomB += b * b
            }
            val denom = sqrt(denomA * denomB)
            corr[lag] = if (denom > 1e-12) num / denom else 0.0
        }

        var bestLag = -1
        var bestCorr = 0.0
        for (lag in (minLag + 1) until maxLag) {
            if (corr[lag] > corr[lag - 1] && corr[lag] >= corr[lag + 1] && corr[lag] > bestCorr) {
                bestCorr = corr[lag]
                bestLag = lag
            }
        }

        if (bestLag <= 0 || bestCorr < 0.30) {
            return CadenceResult(false, null, null)
        }

        val pulseHz = envRate / bestLag
        return CadenceResult(
            isRhythmic = true,
            pulseHz = pulseHz,
            bpm = pulseHz * 60.0
        )
    }

    private fun detectPeakEvents(samples: FloatArray, sampleRateHz: Int): List<PeakAcousticEvent> {
        val stepSamples = max(1, (sampleRateHz * 0.05).toInt()) // 50 ms blocks
        val numBlocks = samples.size / stepSamples
        if (numBlocks < 3) return emptyList()

        val blockRms = FloatArray(numBlocks)
        var maxRms = 0f
        for (b in 0 until numBlocks) {
            val start = b * stepSamples
            var sq = 0.0
            for (i in start until start + stepSamples) {
                sq += (samples[i] * samples[i]).toDouble()
            }
            val rms = sqrt(sq / stepSamples).toFloat()
            blockRms[b] = rms
            if (rms > maxRms) maxRms = rms
        }
        if (maxRms < 1e-4f) return emptyList()

        val sorted = blockRms.sorted()
        val median = sorted[sorted.size / 2]
        val threshold = max(maxRms * 0.45f, median * 1.45f)

        val candidates = blockRms.indices
            .filter { blockRms[it] >= threshold }
            .sortedByDescending { blockRms[it] }

        val minSeparationBlocks = max(1, (1.5 / 0.05).toInt()) // 1.5s apart
        val picked = mutableListOf<Int>()
        for (b in candidates) {
            if (picked.none { abs(it - b) < minSeparationBlocks }) {
                picked.add(b)
                if (picked.size >= 4) break
            }
        }

        return picked.sorted().map { b ->
            val centerSample = b * stepSamples + stepSamples / 2
            val localFreq = estimateLocalPeakFreq(samples, centerSample, sampleRateHz)
            val timestampSec = centerSample.toDouble() / sampleRateHz
            PeakAcousticEvent(
                timestampSec = round1(timestampSec),
                peakFreqHz = round1(localFreq),
                relativeIntensity = (blockRms[b] / maxRms).coerceIn(0f, 1f)
            )
        }
    }

    private fun estimateLocalPeakFreq(samples: FloatArray, centerSample: Int, sampleRateHz: Int): Double {
        val half = FFT_SIZE / 2
        val start = (centerSample - half).coerceIn(0, max(0, samples.size - FFT_SIZE))
        val real = DoubleArray(FFT_SIZE)
        val imag = DoubleArray(FFT_SIZE)
        val count = min(FFT_SIZE, samples.size - start)
        for (i in 0 until count) {
            val hann = 0.5 * (1.0 - cos(2.0 * PI * i / (FFT_SIZE - 1)))
            real[i] = samples[start + i].toDouble() * hann
        }
        fft(real, imag)
        val binHz = sampleRateHz.toDouble() / FFT_SIZE
        val minBin = max(1, ceil(30.0 / binHz).toInt())
        val maxBin = min(FFT_SIZE / 2, floor(min(10000.0, sampleRateHz / 2.0) / binHz).toInt())
        var bestBin = minBin
        var bestPower = -1.0
        for (k in minBin..maxBin) {
            val p = real[k] * real[k] + imag[k] * imag[k]
            if (p > bestPower) {
                bestPower = p
                bestBin = k
            }
        }
        return bestBin * binHz
    }

    private fun buildCharacterLabel(
        dominantFreqHz: Double,
        lowRatio: Float,
        midRatio: Float,
        highRatio: Float,
        isRhythmic: Boolean,
        pulseHz: Double?,
        rmsDb: Float
    ): String {
        if (rmsDb < -60f) return "Very quiet signal"
        val cadenceTag = if (isRhythmic && pulseHz != null) {
            "Rhythmic (${round1(pulseHz)} Hz)"
        } else {
            "Continuous"
        }
        val bandTag = when {
            highRatio >= 0.45f || dominantFreqHz >= 2200.0 -> "High-pitched squeal / chirp"
            lowRatio >= 0.55f || dominantFreqHz < 220.0 -> "Low-frequency rumble / thump"
            midRatio >= 0.45f -> "Mid-range knock / rattle"
            else -> "Broadband mechanical noise"
        }
        return "$cadenceTag • $bandTag"
    }

    private fun buildLocalHints(
        dominantFreqHz: Double,
        lowRatio: Float,
        midRatio: Float,
        highRatio: Float,
        isRhythmic: Boolean,
        pulseHz: Double?,
        peakDb: Float
    ): List<String> {
        val hints = mutableListOf<String>()
        if (peakDb < -50f) {
            hints.add("Signal level is very low (${peakDb.roundToInt()} dBFS). Recording closer to the noise source will improve detection.")
        }
        if (highRatio >= 0.40f || dominantFreqHz >= 2200.0) {
            hints.add("Strong high-frequency energy (~${dominantFreqHz.roundToInt()} Hz) often aligns with serpentine/drive belt squeal, brake wear indicators, or dry pulley bearings.")
        }
        if (isRhythmic && pulseHz != null) {
            val bpm = (pulseHz * 60.0).roundToInt()
            hints.add("Periodic pulsing detected at ~${round1(pulseHz)} Hz ($bpm BPM), typical of rotational wheel/pulley faults or engine-cycle ticking/knocking.")
        }
        if (lowRatio >= 0.55f) {
            hints.add("Dominant low-band energy (<250 Hz) is commonly associated with exhaust leaks, loose heat shields, worn engine mounts, or wheel bearing drone.")
        }
        if (midRatio >= 0.50f && !isRhythmic) {
            hints.add("Mid-band energy (250–2000 Hz) suggests metallic rattle, resonant heat shield buzz, or intake/vacuum turbulence.")
        }
        if (hints.isEmpty()) {
            hints.add("Broadband acoustic profile measured around ${dominantFreqHz.roundToInt()} Hz dominant frequency.")
        }
        return hints
    }

    private fun round1(v: Double): Double = (v * 10.0).roundToInt() / 10.0
    private fun round2(v: Double): Double = (v * 100.0).roundToInt() / 100.0
}
