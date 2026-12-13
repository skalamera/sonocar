package com.sonocar.app.audio

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.sin

class FftMathTest {

    @Test
    fun highPitchSineWave_identifiesDominantFrequencyAndHighBand() {
        val sampleRate = 44100
        val durationSec = 2.0
        val freqHz = 3200.0
        val n = (sampleRate * durationSec).toInt()
        val samples = FloatArray(n) { i ->
            (0.5 * sin(2.0 * PI * freqHz * i / sampleRate)).toFloat()
        }

        val telemetry = FftMath.analyzePcm(samples, sampleRate)

        assertEquals(3200.0, telemetry.dominantFrequencyHz, 25.0)
        assertTrue("Expected highBandRatio > 0.7 but was ${telemetry.highBandRatio}", telemetry.highBandRatio > 0.7f)
        assertFalse("Pure steady sine wave should not be flagged rhythmic", telemetry.isRhythmic)
        assertEquals(64, telemetry.waveformEnvelope.size)
        assertEquals(32, telemetry.spectrumBands.size)
    }

    @Test
    fun lowPitchSineWave_identifiesDominantFrequencyAndLowBand() {
        val sampleRate = 44100
        val durationSec = 2.0
        val freqHz = 120.0
        val n = (sampleRate * durationSec).toInt()
        val samples = FloatArray(n) { i ->
            (0.6 * sin(2.0 * PI * freqHz * i / sampleRate)).toFloat()
        }

        val telemetry = FftMath.analyzePcm(samples, sampleRate)

        assertEquals(120.0, telemetry.dominantFrequencyHz, 25.0)
        assertTrue("Expected lowBandRatio > 0.7 but was ${telemetry.lowBandRatio}", telemetry.lowBandRatio > 0.7f)
    }

    @Test
    fun rhythmicPulsedKnock_detectsCadenceRate() {
        val sampleRate = 44100
        val durationSec = 4.0
        val pulseRateHz = 5.0 // 300 BPM (every 0.2s)
        val n = (sampleRate * durationSec).toInt()
        val samples = FloatArray(n) { i ->
            val t = i.toDouble() / sampleRate
            val phaseInPulse = (t * pulseRateHz) % 1.0
            val pulseEnv = exp(-phaseInPulse * 18.0)
            (0.8 * pulseEnv * sin(2.0 * PI * 750.0 * t)).toFloat()
        }

        val telemetry = FftMath.analyzePcm(samples, sampleRate)

        assertTrue("Expected rhythmic knock to be detected", telemetry.isRhythmic)
        val detectedHz = telemetry.estimatedPulseHz ?: 0.0
        assertEquals(pulseRateHz, detectedHz, 0.8)
    }
}
