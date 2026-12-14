package com.sonocar.app.audio

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.PI
import kotlin.math.sin
import kotlin.math.sqrt

class AudioWindFilterTest {

    @Test
    fun `applyRoadWindFilter attenuates 60 Hz rumble while preserving 2500 Hz mechanical squeal`() {
        val sampleRate = 16000
        val numSamples = sampleRate * 2 // 2 seconds
        val mixed = FloatArray(numSamples)
        for (i in 0 until numSamples) {
            val t = i.toDouble() / sampleRate
            // Strong 60 Hz wind/road rumble + quieter 2500 Hz belt/bearing squeal
            mixed[i] = (0.65 * sin(2.0 * PI * 60.0 * t) + 0.12 * sin(2.0 * PI * 2500.0 * t)).toFloat()
        }

        val filtered = AudioWindFilter.applyRoadWindFilter(mixed, sampleRate)
        assertEquals(mixed.size, filtered.size)

        // Compare Goertzel / DFT magnitude at 60 Hz vs 2500 Hz in the steady middle section
        val orig60 = toneMagnitude(mixed, sampleRate, 60.0)
        val filt60 = toneMagnitude(filtered, sampleRate, 60.0)
        val orig2500 = toneMagnitude(mixed, sampleRate, 2500.0)
        val filt2500 = toneMagnitude(filtered, sampleRate, 2500.0)

        // Normalized to 2500 Hz, 60 Hz should drop dramatically (>12 dB = factor >= 4x attenuation)
        val origRatio = orig2500 / (orig60 + 1e-9)
        val filtRatio = filt2500 / (filt60 + 1e-9)
        assertTrue(
            "Expected >=12 dB attenuation of 60 Hz relative to 2500 Hz, origRatio=$origRatio, filtRatio=$filtRatio",
            filtRatio >= origRatio * 4.0
        )
        assertTrue("Filtered 2500 Hz signal should stay clearly audible", filt2500 >= orig2500 * 0.7)
    }

    @Test
    fun `assessAudioQuality detects severe clipped wind vs clean tone`() {
        val sampleRate = 16000
        val numSamples = sampleRate * 2

        val windClipped = FloatArray(numSamples) { i ->
            val t = i.toDouble() / sampleRate
            (1.35 * sin(2.0 * PI * 55.0 * t)).toFloat().coerceIn(-1f, 1f)
        }
        val severeReport = AudioWindFilter.assessAudioQuality(windClipped, sampleRate)
        assertEquals(WindSeverity.SEVERE, severeReport.severity)
        assertTrue(severeReport.clippedSampleRatio > 0.008f)
        assertTrue(severeReport.sub150HzRatio > 0.6f)
        assertTrue(!severeReport.warningTitle.isNullOrBlank())

        val cleanTone = FloatArray(numSamples) { i ->
            val t = i.toDouble() / sampleRate
            (0.25 * sin(2.0 * PI * 1500.0 * t)).toFloat()
        }
        val cleanReport = AudioWindFilter.assessAudioQuality(cleanTone, sampleRate)
        assertEquals(WindSeverity.CLEAN, cleanReport.severity)
        assertEquals(0f, cleanReport.clippedSampleRatio, 1e-6f)
    }

    @Test
    fun `encodeMonoWav16 produces valid RIFF WAVE header and expected byte length`() {
        val samples = FloatArray(400) { i -> sin(2.0 * PI * 440.0 * i / 16000.0).toFloat() * 0.5f }
        val wav = AudioWindFilter.encodeMonoWav16(samples, 16000)

        assertEquals(44 + samples.size * 2, wav.size)
        assertEquals("RIFF", String(wav, 0, 4, Charsets.US_ASCII))
        assertEquals("WAVE", String(wav, 8, 4, Charsets.US_ASCII))
        assertEquals("fmt ", String(wav, 12, 4, Charsets.US_ASCII))
        assertEquals("data", String(wav, 36, 4, Charsets.US_ASCII))
    }

    private fun toneMagnitude(samples: FloatArray, sampleRate: Int, targetHz: Double): Double {
        val start = samples.size / 4
        val len = samples.size / 2
        var re = 0.0
        var im = 0.0
        for (i in 0 until len) {
            val s = samples[start + i].toDouble()
            val angle = 2.0 * PI * targetHz * i / sampleRate
            re += s * kotlin.math.cos(angle)
            im -= s * sin(angle)
        }
        return sqrt(re * re + im * im) / len
    }
}
