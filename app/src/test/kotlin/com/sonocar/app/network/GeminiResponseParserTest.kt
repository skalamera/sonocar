package com.sonocar.app.network

import com.sonocar.app.model.DiagnosticSession
import com.sonocar.app.model.MediaAttachment
import com.sonocar.app.model.TimelineMoment
import com.sonocar.app.model.UrgencyLevel
import com.sonocar.app.model.formatSupplementalSummary
import com.sonocar.app.model.resolveMomentClipIndex
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class GeminiResponseParserTest {

    @Test
    fun parseInteractionResponse_extractsModelOutputFromStepsSchemaWithThoughtStep() {
        val payload = """
            {
              "id": "int_abc123",
              "status": "completed",
              "steps": [
                {
                  "type": "thought",
                  "signature": "sig_xyz",
                  "summary": "Listening to high-pitched squeal at 3.2 kHz..."
                },
                {
                  "type": "model_output",
                  "content": [
                    {
                      "type": "text",
                      "text": "```json\n{\n  \"headline\": \"Worn Serpentine Belt Slippage\",\n  \"urgency_level\": \"SERVICE_SOON\",\n  \"driveability_verdict\": \"Safe for short trips; replace belt before it snaps.\",\n  \"pinpointed_source_area\": \"Front accessory drive / alternator pulley\",\n  \"audio_summary\": \"Continuous 3.2 kHz high-pitched squeal matching pulley speed.\",\n  \"audio_characteristics\": [\"3.2 kHz squeal\", \"Continuous\"],\n  \"visual_summary\": \"Glazed serpentine belt ribs visible near alternator.\",\n  \"visual_observations\": [\"Shiny belt ribs\", \"Slight tensioner bounce\"],\n  \"timeline_moments\": [\n    {\n      \"timestamp_sec\": 3.5,\n      \"label\": \"Peak belt squeal\",\n      \"modality\": \"audio_and_video\",\n      \"detail\": \"Camera approaches alternator pulley as squeal peaks.\"\n    }\n  ],\n  \"probable_causes\": [\n    {\n      \"name\": \"Glazed or Loose Serpentine Belt\",\n      \"system\": \"Accessory Drive\",\n      \"likelihood_percent\": 82,\n      \"explanation\": \"Rubber ribs harden and slip across the alternator pulley.\",\n      \"audio_evidence\": \"Sustained 3.2 kHz tonal squeal.\",\n      \"visual_evidence\": \"Camera aimed at front belt drive.\",\n      \"diy_cost_range\": \"$25-$45\",\n      \"shop_cost_range\": \"$140-$250\",\n      \"difficulty\": \"Easy\"\n    }\n  ],\n  \"troubleshooting_steps\": [\n    {\n      \"step_number\": 1,\n      \"title\": \"Inspect belt ribs (engine OFF)\",\n      \"instructions\": \"Turn engine off and inspect belt ribs for cracks or glazing.\",\n      \"if_confirmed\": \"Replace serpentine belt.\",\n      \"if_ruled_out\": \"Inspect tensioner and idler bearings.\",\n      \"safety_note\": \"Never touch belts while engine is running.\"\n    }\n  ],\n  \"follow_up_recording_tips\": [\"Film a cold start while revving lightly to 2,000 RPM.\"]\n}\n```"
                    }
                  ]
                }
              ]
            }
        """.trimIndent()

        val parsed = GeminiResponseParser.parseInteractionResponse(payload)
        assertEquals("int_abc123", parsed.interactionId)

        val report = GeminiResponseParser.parseDiagnosticReport(parsed.text)
        assertEquals("Worn Serpentine Belt Slippage", report.headline)
        assertEquals(UrgencyLevel.SERVICE_SOON, report.urgencyLevel)
        assertEquals(1, report.probableCauses.size)
        assertEquals(82, report.probableCauses.first().likelihoodPercent)
        assertEquals(3.5, report.timelineMoments.first().timestampSec, 0.01)
    }

    @Test
    fun parseInteractionResponse_throwsOnFailedStatus() {
        val payload = """
            {
              "id": "int_fail",
              "status": "failed",
              "steps": []
            }
        """.trimIndent()

        val ex = runCatching { GeminiResponseParser.parseInteractionResponse(payload) }.exceptionOrNull()
        assertTrue(ex is IllegalStateException)
        assertTrue(ex!!.message!!.contains("failed"))
    }

    @Test
    fun formatSupplementalSummary_distinguishesVideoAudioAndNotes() {
        val videoAtt = MediaAttachment(
            id = "a1",
            fileName = "car_noise.mp4",
            mimeType = "video/mp4",
            fileSizeBytes = 1024L,
            addedAtMs = 1L
        )
        val audioAtt = MediaAttachment(
            id = "a2",
            fileName = "idle.m4a",
            mimeType = "audio/mp4",
            fileSizeBytes = 512L,
            addedAtMs = 2L
        )

        assertEquals("", formatSupplementalSummary(emptyList(), emptyList()))
        assertEquals("1 video added", formatSupplementalSummary(listOf(videoAtt), emptyList()))
        assertEquals("1 audio clip · 1 note added", formatSupplementalSummary(listOf(audioAtt), listOf("Belt off stops noise")))
        assertEquals("2 clips · 1 note added", formatSupplementalSummary(listOf(videoAtt, audioAtt), listOf("Check cold start")))
    }

    @Test
    fun serialization_handlesOptionalClipIndexAndLegacyMediaAttachmentWithoutTelemetry() {
        val parser = Json { ignoreUnknownKeys = true }
        val legacyAttJson = """{"id":"x1","fileName":"old.mp4","mimeType":"video/mp4","fileSizeBytes":100,"addedAtMs":5}"""
        val legacyAtt = parser.decodeFromString<MediaAttachment>(legacyAttJson)
        assertNull(legacyAtt.telemetry)

        val momentJson = """{"timestamp_sec":2.5,"clip_index":1,"label":"Pulley wobble","modality":"audio_and_video","detail":"Visible in clip 2"}"""
        val moment = parser.decodeFromString<TimelineMoment>(momentJson)
        assertEquals(1, moment.clipIndex)
    }

    @Test
    fun resolveMomentClipIndex_prefersVideoClipWhenClipIndexMissing() {
        val flags = listOf(true, false)
        assertEquals(1, resolveMomentClipIndex(1, "audio", flags))
        assertEquals(1, resolveMomentClipIndex(null, "video", flags))
        assertEquals(1, resolveMomentClipIndex(null, "audio_and_video", flags))
        assertEquals(0, resolveMomentClipIndex(null, "audio", flags))
    }

    @Test
    fun diagnosticSession_defaultsNeedsReanalyzeToFalseForLegacyJson() {
        val parser = Json { ignoreUnknownKeys = true }
        val legacySessionJson = """{"id":"s1","createdAtMs":100,"videoFilePath":"/tmp/idle.m4a"}"""
        val decoded = parser.decodeFromString<DiagnosticSession>(legacySessionJson)
        assertEquals(false, decoded.needsReanalyze)
    }
}
