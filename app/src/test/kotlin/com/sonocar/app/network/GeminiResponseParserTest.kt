package com.sonocar.app.network

import com.sonocar.app.model.UrgencyLevel
import org.junit.Assert.assertEquals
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
}
