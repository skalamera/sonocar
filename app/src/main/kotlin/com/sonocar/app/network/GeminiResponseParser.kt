package com.sonocar.app.network

import com.sonocar.app.model.DiagnosticReport
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

data class ParsedInteractionOutput(
    val interactionId: String,
    val status: String,
    val text: String
)

object GeminiResponseParser {

    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        coerceInputValues = true
    }

    fun parseInteractionResponse(responseBody: String): ParsedInteractionOutput {
        val root = json.parseToJsonElement(responseBody).jsonObject

        val errorObj = root["error"] as? JsonObject
        if (errorObj != null) {
            val msg = errorObj["message"]?.jsonPrimitive?.contentOrNull
                ?: errorObj.toString()
            throw IllegalStateException("Gemini API error: $msg")
        }

        val interactionId = root["id"]?.jsonPrimitive?.contentOrNull.orEmpty()
        val status = root["status"]?.jsonPrimitive?.contentOrNull ?: "completed"

        if (status == "failed" || status == "cancelled") {
            throw IllegalStateException("Gemini interaction ended with status '$status'.")
        }

        val steps = root["steps"]?.jsonArray
            ?: throw IllegalStateException("Gemini response missing 'steps' array.")

        val textChunks = mutableListOf<String>()
        for (stepElem in steps) {
            val stepObj = stepElem.jsonObject
            val stepType = stepObj["type"]?.jsonPrimitive?.contentOrNull
            if (stepType == "model_output") {
                val contentArray = stepObj["content"]?.jsonArray ?: continue
                for (itemElem in contentArray) {
                    val itemObj = itemElem.jsonObject
                    if (itemObj["type"]?.jsonPrimitive?.contentOrNull == "text") {
                        val txt = itemObj["text"]?.jsonPrimitive?.contentOrNull
                        if (!txt.isNullOrBlank()) {
                            textChunks.add(txt)
                        }
                    }
                }
            }
        }

        val combined = textChunks.joinToString("\n").trim()
        if (combined.isEmpty()) {
            throw IllegalStateException("Gemini returned no text output in model_output steps.")
        }

        return ParsedInteractionOutput(
            interactionId = interactionId,
            status = status,
            text = combined
        )
    }

    fun parseDiagnosticReport(rawText: String): DiagnosticReport {
        val cleaned = stripMarkdownCodeFences(rawText).trim()
        return json.decodeFromString<DiagnosticReport>(cleaned)
    }

    fun stripMarkdownCodeFences(raw: String): String {
        var text = raw.trim()
        if (text.startsWith("```")) {
            val firstNewline = text.indexOf('\n')
            if (firstNewline >= 0) {
                text = text.substring(firstNewline + 1)
            }
            val lastFence = text.lastIndexOf("```")
            if (lastFence >= 0) {
                text = text.substring(0, lastFence)
            }
        }
        return text.trim()
    }
}
