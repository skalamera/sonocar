package com.sonocar.app.network

import com.sonocar.app.model.AcousticTelemetry
import com.sonocar.app.model.CaptureContext
import com.sonocar.app.model.DiagnosticReport
import com.sonocar.app.model.MediaAttachment
import com.sonocar.app.model.VehicleDossier
import com.sonocar.app.model.VehicleKnowledgeRegistry
import com.sonocar.app.model.VehicleProfile
import com.sonocar.app.model.isAudioAttachment
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.File
import java.util.concurrent.TimeUnit
import kotlin.math.roundToInt

data class UploadedGeminiFile(
    val name: String,
    val uri: String,
    val mimeType: String
)

data class UploadedMediaAttachment(
    val file: UploadedGeminiFile,
    val fileName: String,
    val acousticSummary: String = ""
)

data class DiagnosisResult(
    val interactionId: String,
    val report: DiagnosticReport
)

data class FollowUpResult(
    val interactionId: String,
    val replyText: String
)

class GeminiDiagnosticClient {

    private val client = OkHttpClient.Builder()
        .connectTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(180, TimeUnit.SECONDS)
        .readTimeout(180, TimeUnit.SECONDS)
        .build()

    private val json = Json { ignoreUnknownKeys = true }

    suspend fun testApiKey(apiKey: String): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            val trimmed = apiKey.trim()
            require(trimmed.isNotEmpty()) { "API key cannot be empty." }
            val request = Request.Builder()
                .url("$BASE_URL/v1beta/models?pageSize=1")
                .addHeader("x-goog-api-key", trimmed)
                .get()
                .build()
            client.newCall(request).execute().use { resp ->
                if (!resp.isSuccessful) {
                    val body = resp.body?.string().orEmpty()
                    throw IllegalStateException("Key check failed (HTTP ${resp.code}): ${extractErrorMessage(body)}")
                }
            }
        }
    }

    suspend fun uploadVideoAndAwaitActive(
        videoFile: File,
        apiKey: String,
        onStage: (String) -> Unit,
        mimeTypeOverride: String? = null
    ): UploadedGeminiFile = withContext(Dispatchers.IO) {
        val trimmedKey = apiKey.trim()
        require(trimmedKey.isNotEmpty()) { "Gemini API key is missing." }
        require(videoFile.exists() && videoFile.length() > 0L) { "Recorded media file is missing or empty." }

        val mimeType = mimeTypeOverride ?: detectMediaMimeType(videoFile)
        val isAudio = mimeType.startsWith("audio/", ignoreCase = true)
        val mediaNoun = if (isAudio) "audio" else "video"
        val numBytes = videoFile.length()

        onStage("Starting resumable upload...")
        val startBody = buildJsonObject {
            putJsonObject("file") {
                put("display_name", videoFile.name)
            }
        }.toString()

        val startReq = Request.Builder()
            .url("$BASE_URL/upload/v1beta/files")
            .addHeader("x-goog-api-key", trimmedKey)
            .addHeader("X-Goog-Upload-Protocol", "resumable")
            .addHeader("X-Goog-Upload-Command", "start")
            .addHeader("X-Goog-Upload-Header-Content-Length", numBytes.toString())
            .addHeader("X-Goog-Upload-Header-Content-Type", mimeType)
            .post(startBody.toRequestBody(JSON_MEDIA_TYPE))
            .build()

        val uploadUrl = client.newCall(startReq).execute().use { resp ->
            if (!resp.isSuccessful) {
                val body = resp.body?.string().orEmpty()
                throw IllegalStateException("Failed to start upload (HTTP ${resp.code}): ${extractErrorMessage(body)}")
            }
            resp.header("x-goog-upload-url")
                ?: resp.header("X-Goog-Upload-URL")
                ?: throw IllegalStateException("Upload URL header missing from Gemini Files API response.")
        }

        onStage(if (isAudio) "Uploading audio (${formatMb(numBytes)})..." else "Uploading video & audio (${formatMb(numBytes)})...")
        val uploadReq = Request.Builder()
            .url(uploadUrl)
            .addHeader("X-Goog-Upload-Offset", "0")
            .addHeader("X-Goog-Upload-Command", "upload, finalize")
            .post(videoFile.asRequestBody(mimeType.toMediaType()))
            .build()

        val fileMeta = client.newCall(uploadReq).execute().use { resp ->
            val body = resp.body?.string().orEmpty()
            if (!resp.isSuccessful) {
                throw IllegalStateException("${mediaNoun.replaceFirstChar { it.uppercase() }} upload failed (HTTP ${resp.code}): ${extractErrorMessage(body)}")
            }
            val root = json.parseToJsonElement(body).jsonObject
            root["file"]?.jsonObject ?: throw IllegalStateException("Missing 'file' object in upload response.")
        }

        val fileName = fileMeta["name"]?.jsonPrimitive?.contentOrNull
            ?: throw IllegalStateException("Missing file.name in upload response.")
        var fileUri = fileMeta["uri"]?.jsonPrimitive?.contentOrNull
            ?: throw IllegalStateException("Missing file.uri in upload response.")
        var state = fileMeta["state"]?.jsonPrimitive?.contentOrNull ?: "PROCESSING"

        onStage(if (isAudio) "Processing audio track..." else "Processing video frames & audio track...")
        var attempts = 0
        while (state != "ACTIVE") {
            if (state == "FAILED") {
                throw IllegalStateException("Gemini failed to process this $mediaNoun file.")
            }
            if (attempts >= 48) {
                throw IllegalStateException("Timed out waiting for Gemini to process the $mediaNoun.")
            }
            delay(2500)
            attempts++

            val pollReq = Request.Builder()
                .url("$BASE_URL/v1beta/$fileName")
                .addHeader("x-goog-api-key", trimmedKey)
                .get()
                .build()

            client.newCall(pollReq).execute().use { resp ->
                val body = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) {
                    throw IllegalStateException("Failed checking file status (HTTP ${resp.code}): ${extractErrorMessage(body)}")
                }
                val polled = json.parseToJsonElement(body).jsonObject
                state = polled["state"]?.jsonPrimitive?.contentOrNull ?: state
                fileUri = polled["uri"]?.jsonPrimitive?.contentOrNull ?: fileUri
            }
        }

        UploadedGeminiFile(name = fileName, uri = fileUri, mimeType = mimeType)
    }

    suspend fun diagnose(
        uploadedFile: UploadedGeminiFile,
        vehicle: VehicleProfile,
        context: CaptureContext,
        telemetry: AcousticTelemetry,
        apiKey: String,
        model: String,
        filteredAudioFile: UploadedGeminiFile? = null,
        dossier: VehicleDossier? = null,
        recalls: List<VehicleRecall> = emptyList(),
        workshopSnippets: List<WorkshopSnippet> = emptyList()
    ): DiagnosisResult = withContext(Dispatchers.IO) {
        val isAudioOnly = uploadedFile.mimeType.startsWith("audio/", ignoreCase = true)
        val trimmedKey = apiKey.trim()
        val prompt = buildDiagnosisPrompt(
            vehicle = vehicle,
            context = context,
            telemetry = telemetry,
            isAudioOnly = isAudioOnly,
            hasFilteredAudio = filteredAudioFile != null,
            dossier = dossier,
            recalls = recalls,
            workshopSnippets = workshopSnippets
        )

        val requestPayload = buildJsonObject {
            put("model", model)
            put("system_instruction", SYSTEM_INSTRUCTION)
            putJsonArray("input") {
                add(buildJsonObject {
                    put("type", if (isAudioOnly) "audio" else "video")
                    put("uri", uploadedFile.uri)
                    put("mime_type", uploadedFile.mimeType)
                })
                if (filteredAudioFile != null) {
                    add(buildJsonObject {
                        put("type", "audio")
                        put("uri", filteredAudioFile.uri)
                        put("mime_type", filteredAudioFile.mimeType)
                    })
                }
                add(buildJsonObject {
                    put("type", "text")
                    put("text", prompt)
                })
            }
            putJsonObject("response_format") {
                put("type", "text")
                put("mime_type", "application/json")
                put("schema", buildDiagnosticReportSchema())
            }
        }.toString()

        val req = Request.Builder()
            .url("$BASE_URL/v1beta/interactions")
            .addHeader("x-goog-api-key", trimmedKey)
            .post(requestPayload.toRequestBody(JSON_MEDIA_TYPE))
            .build()

        val body = client.newCall(req).execute().use { resp ->
            val raw = resp.body?.string().orEmpty()
            if (!resp.isSuccessful) {
                throw IllegalStateException("Diagnosis failed (HTTP ${resp.code}): ${extractErrorMessage(raw)}")
            }
            raw
        }

        val parsed = GeminiResponseParser.parseInteractionResponse(body)
        val report = GeminiResponseParser.parseDiagnosticReport(parsed.text)
        DiagnosisResult(interactionId = parsed.interactionId, report = report)
    }

    suspend fun reanalyze(
        previousInteractionId: String?,
        primaryFile: UploadedGeminiFile?,
        additionalMedia: List<UploadedMediaAttachment>,
        additionalContext: String,
        priorSummary: String,
        vehicle: VehicleProfile,
        context: CaptureContext,
        telemetry: AcousticTelemetry?,
        apiKey: String,
        model: String,
        primaryFileName: String = "",
        primaryIsAudio: Boolean = false,
        existingAttachments: List<MediaAttachment> = emptyList(),
        existingNotes: List<String> = emptyList(),
        dossier: VehicleDossier? = null,
        recalls: List<VehicleRecall> = emptyList(),
        workshopSnippets: List<WorkshopSnippet> = emptyList()
    ): DiagnosisResult = withContext(Dispatchers.IO) {
        val trimmedKey = apiKey.trim()
        val trimmedContext = additionalContext.trim()
        val conditionsText = if (context.conditions.isEmpty()) "Not specified" else context.conditions.joinToString(", ") { it.label }
        val hasNewVideo = additionalMedia.any { !it.file.mimeType.startsWith("audio/", ignoreCase = true) }
        val hasAnyVideo = hasNewVideo || !primaryIsAudio || existingAttachments.any { !it.isAudioAttachment() }

        val dossierBlock = dossier?.let { "\n\n${VehicleKnowledgeRegistry.formatForPrompt(it)}" } ?: ""
        val recallsBlock = if (recalls.isNotEmpty()) {
            val lines = recalls.take(5).joinToString("\n") { r ->
                "- [${r.campaignNumber}] ${r.component}: ${r.summary.take(220)}"
            }
            "\n\nOFFICIAL NHTSA RECALLS ON FILE:\n$lines"
        } else ""
        val effectiveKey = VehicleKnowledgeRegistry.resolveWorkshopKey(vehicle)
        val workshopBlock = if (workshopSnippets.isNotEmpty()) {
            val lines = workshopSnippets.joinToString("\n") { s ->
                val urlPart = s.url?.takeIf { it.isNotBlank() }?.let { " | $it" }.orEmpty()
                "- [Source: ${s.sourcePath}$urlPart] ${s.content.take(680)}"
            }
            "\n\nFACTORY WORKSHOP MANUAL EXCERPTS (\"$effectiveKey\"):\n$lines"
        } else ""

        val primarySummary = telemetry?.let {
            val cadence = if (it.isRhythmic && it.estimatedPulseHz != null) "Rhythmic ${it.estimatedPulseHz} Hz" else "Continuous"
            val bands = "Bands L:${(it.lowBandRatio * 100).toInt()}% M:${(it.midBandRatio * 100).toInt()}% H:${(it.highBandRatio * 100).toInt()}%"
            " | On-device FFT: Peak ${it.dominantFrequencyHz.roundToInt()} Hz · $cadence · ${it.acousticCharacter} · $bands"
        }.orEmpty()
        val inventoryLines = mutableListOf<String>()
        inventoryLines += "- Clip 0 (Original): ${primaryFileName.ifBlank { "Original recording" }} (${if (primaryIsAudio) "Audio" else "Video"})$primarySummary"
        existingAttachments.forEachIndexed { idx, att ->
            val kind = if (att.isAudioAttachment()) "Audio" else "Video"
            val ac = att.acousticSummary.takeIf { it.isNotBlank() }?.let { " | On-device FFT: $it" }.orEmpty()
            inventoryLines += "- Clip ${idx + 1} (Previously Added): ${att.fileName.ifBlank { "clip-${idx + 1}" }} ($kind)$ac"
        }
        val newClipOffset = 1 + existingAttachments.size
        additionalMedia.forEachIndexed { idx, m ->
            val clipIdx = newClipOffset + idx
            val kind = if (m.file.mimeType.startsWith("audio/", ignoreCase = true)) "Audio" else "Video"
            val ac = m.acousticSummary.takeIf { it.isNotBlank() }?.let { " | On-device FFT: $it" }.orEmpty()
            inventoryLines += "- Clip $clipIdx (NEWLY ATTACHED NOW): ${m.fileName.ifBlank { "clip-$clipIdx" }} ($kind, ${m.file.mimeType})$ac"
        }

        val vehicleNotesLine = vehicle.notes.trim().takeIf { it.isNotEmpty() }
            ?.let { "\n- Vehicle History / Mod Notes: $it" }
            ?: ""
        val cleanPriorNotes = existingNotes.map { it.trim() }.filter { it.isNotEmpty() }
        val priorNotesLine = if (cleanPriorNotes.isNotEmpty()) {
            "\n- Earlier Added Notes: ${cleanPriorNotes.joinToString(" | ")}"
        } else ""
        val visualGuidanceBlock = if (hasAnyVideo) {
            """
CRITICAL — VIDEO FRAMES ARE PRESENT IN THIS SESSION:
- One or more recordings in this session include VIDEO FRAMES. Completely override and discard any earlier "Audio-only recording" or "N/A" visual placeholders from prior turns.
- Inspect the video frames of every attached video carefully (visible belts, pulleys, tensioners, hoses, fluid leaks, vibration/wobble, suspension/brake/exhaust components, warning lights, camera angle and movement).
- Populate `visual_summary` with a thorough synthesis of what is visible in the video recording(s).
- Populate `visual_observations` with concrete bullet points observed in the video frames (never output "Audio-only capture" or "N/A").
- On EVERY item in `probable_causes`, populate `visual_evidence` with specific visual observations from the attached video supporting, narrowing, or noting what is/isn't visible for that cause (NEVER write "N/A (audio-only recording)").
- Set `timeline_moments[].clip_index` (0-based matching the Session Media Inventory above) and set `timeline_moments[].modality` accurately ("audio", "video", or "audio_and_video").
            """.trimIndent()
        } else {
            "- Audio-only session (no video frames provided yet): keep audio-only placeholders in `visual_summary`, `visual_observations`, and `probable_causes[].visual_evidence`, and set `timeline_moments[].clip_index` (0-based matching the Session Media Inventory above)."
        }

        fun executeCall(useChain: Boolean): ResponseWrapper {
            val priorBlock = if (!useChain && priorSummary.isNotBlank()) {
                "\n\nPRIOR DIAGNOSTIC SUMMARY (update/refine based on ALL evidence below):\n$priorSummary"
            } else ""
            val prompt = """
Re-evaluate and completely refresh the vehicle noise diagnosis by synthesizing EVERY recording and owner finding across the entire session.

VEHICLE CONTEXT:
- Vehicle: ${vehicle.summaryLine()}$vehicleNotesLine
- Primary Placement: ${context.zone.label} | Conditions: $conditionsText
- Original Owner Notes: ${context.notes.trim().ifBlank { "None provided" }}$priorNotesLine$priorBlock

SESSION MEDIA INVENTORY (0-indexed; set timeline_moments[].clip_index to match):
${inventoryLines.joinToString("\n")}

NEW OWNER CONTEXT / TEST FINDINGS SUBMITTED NOW:
${trimmedContext.ifBlank { "None provided" }}$dossierBlock$recallsBlock$workshopBlock

$visualGuidanceBlock

INSTRUCTIONS:
1. Analyze EVERY newly attached audio/video recording above and correlate it with Clip 0 and earlier findings — synthesize all clips together rather than only repeating the initial clip.
2. Rewrite EVERY field of the diagnostic report (`headline`, `urgency_level`, `driveability_verdict`, `pinpointed_source_area`, `audio_summary`, `audio_characteristics`, `visual_summary`, `visual_observations`, `timeline_moments`, `probable_causes`, `troubleshooting_steps`, `follow_up_recording_tips`) so every tab reflects the complete updated evidence.
3. Re-rank `probable_causes` likelihood percentages honestly and cite multi-clip evidence in `audio_evidence` (referencing Clip numbers/names when comparing recordings) and `visual_evidence`.
4. Refresh `troubleshooting_steps` to reflect what new clips or owner test results already confirmed or ruled out, and refresh `follow_up_recording_tips` so you do not re-request angles already provided.
5. Strictly respect any aftermarket conversions, deletes, or modifications noted on the vehicle (e.g., if ABC hydraulics were converted to Strutmasters coil springs, NEVER suggest deleted ABC struts/accumulators/valve blocks), and cite matching factory workshop manual codes or TSBs.
            """.trimIndent()

            val payload = buildJsonObject {
                put("model", model)
                if (useChain && !previousInteractionId.isNullOrBlank()) {
                    put("previous_interaction_id", previousInteractionId)
                }
                put("system_instruction", SYSTEM_INSTRUCTION)
                putJsonArray("input") {
                    if (!useChain && primaryFile != null) {
                        add(buildJsonObject {
                            put("type", if (primaryFile.mimeType.startsWith("audio/", ignoreCase = true)) "audio" else "video")
                            put("uri", primaryFile.uri)
                            put("mime_type", primaryFile.mimeType)
                        })
                    }
                    additionalMedia.forEach { m ->
                        add(buildJsonObject {
                            put("type", if (m.file.mimeType.startsWith("audio/", ignoreCase = true)) "audio" else "video")
                            put("uri", m.file.uri)
                            put("mime_type", m.file.mimeType)
                        })
                    }
                    add(buildJsonObject {
                        put("type", "text")
                        put("text", prompt)
                    })
                }
                putJsonObject("response_format") {
                    put("type", "text")
                    put("mime_type", "application/json")
                    put("schema", buildDiagnosticReportSchema())
                }
            }.toString()

            val req = Request.Builder()
                .url("$BASE_URL/v1beta/interactions")
                .addHeader("x-goog-api-key", trimmedKey)
                .post(payload.toRequestBody(JSON_MEDIA_TYPE))
                .build()

            return client.newCall(req).execute().use { resp ->
                ResponseWrapper(resp.isSuccessful, resp.code, resp.body?.string().orEmpty())
            }
        }

        var resp = executeCall(!previousInteractionId.isNullOrBlank())
        if (!resp.ok && !previousInteractionId.isNullOrBlank() && (primaryFile != null || priorSummary.isNotBlank())) {
            resp = executeCall(false)
        }
        if (!resp.ok) {
            throw IllegalStateException("Re-analysis failed (HTTP ${resp.code}): ${extractErrorMessage(resp.body)}")
        }
        val parsed = GeminiResponseParser.parseInteractionResponse(resp.body)
        val report = GeminiResponseParser.parseDiagnosticReport(parsed.text)
        DiagnosisResult(
            interactionId = parsed.interactionId.ifBlank { previousInteractionId.orEmpty() },
            report = report
        )
    }

    private data class ResponseWrapper(val ok: Boolean, val code: Int, val body: String)

    suspend fun askFollowUp(
        previousInteractionId: String,
        question: String,
        apiKey: String,
        model: String,
        attachments: List<UploadedMediaAttachment> = emptyList(),
        workshopLibraryKey: String = "",
        workshopSnippets: List<WorkshopSnippet> = emptyList()
    ): FollowUpResult = withContext(Dispatchers.IO) {
        val trimmedKey = apiKey.trim()
        val trimmedQ = question.trim().ifBlank {
            "Please analyze the attached recording(s) in the context of our diagnosis."
        }
        val attachmentNotes = if (attachments.isNotEmpty()) {
            val lines = attachments.mapIndexed { idx, att ->
                val kind = if (att.file.mimeType.startsWith("audio/", ignoreCase = true)) "Audio" else "Video"
                val ac = att.acousticSummary.takeIf { it.isNotBlank() }?.let { " | On-device FFT: $it" }.orEmpty()
                "- Attachment ${idx + 1}: ${att.fileName} ($kind, ${att.file.mimeType})$ac"
            }.joinToString("\n")
            "\n\nATTACHED FOLLOW-UP RECORDINGS:\n$lines"
        } else ""
        val combinedQ = "$trimmedQ$attachmentNotes"
        val finalInput = if (workshopSnippets.isNotEmpty()) {
            val excerpts = workshopSnippets.joinToString("\n") { s ->
                val urlPart = s.url?.takeIf { it.isNotBlank() }?.let { " | $it" }.orEmpty()
                "- [${s.sourcePath}$urlPart] ${s.content.take(650)}"
            }
            "RELEVANT FACTORY WORKSHOP MANUAL EXCERPTS (\"${workshopLibraryKey.trim()}\"):\n$excerpts\n\nOWNER FOLLOW-UP QUESTION:\n$combinedQ"
        } else {
            combinedQ
        }
        val requestPayload = buildJsonObject {
            put("model", model)
            put("previous_interaction_id", previousInteractionId)
            put("system_instruction", FOLLOW_UP_SYSTEM_INSTRUCTION)
            if (attachments.isNotEmpty()) {
                putJsonArray("input") {
                    attachments.forEach { att ->
                        add(buildJsonObject {
                            put("type", if (att.file.mimeType.startsWith("audio/", ignoreCase = true)) "audio" else "video")
                            put("uri", att.file.uri)
                            put("mime_type", att.file.mimeType)
                        })
                    }
                    add(buildJsonObject {
                        put("type", "text")
                        put("text", finalInput)
                    })
                }
            } else {
                put("input", finalInput)
            }
        }.toString()

        val req = Request.Builder()
            .url("$BASE_URL/v1beta/interactions")
            .addHeader("x-goog-api-key", trimmedKey)
            .post(requestPayload.toRequestBody(JSON_MEDIA_TYPE))
            .build()

        val body = client.newCall(req).execute().use { resp ->
            val raw = resp.body?.string().orEmpty()
            if (!resp.isSuccessful) {
                throw IllegalStateException("Follow-up failed (HTTP ${resp.code}): ${extractErrorMessage(raw)}")
            }
            raw
        }

        val parsed = GeminiResponseParser.parseInteractionResponse(body)
        FollowUpResult(
            interactionId = parsed.interactionId.ifBlank { previousInteractionId },
            replyText = parsed.text
        )
    }

    private fun buildDiagnosisPrompt(
        vehicle: VehicleProfile,
        context: CaptureContext,
        telemetry: AcousticTelemetry,
        isAudioOnly: Boolean = false,
        hasFilteredAudio: Boolean = false,
        dossier: VehicleDossier? = null,
        recalls: List<VehicleRecall> = emptyList(),
        workshopSnippets: List<WorkshopSnippet> = emptyList()
    ): String {
        val conditionsText = if (context.conditions.isEmpty()) {
            "Not specified"
        } else {
            context.conditions.joinToString(", ") { it.label }
        }
        val peakEventsText = if (telemetry.peakEvents.isEmpty()) {
            "None isolated"
        } else {
            telemetry.peakEvents.joinToString("; ") {
                "${it.timestampSec}s (~${it.peakFreqHz.roundToInt()} Hz, ${(it.relativeIntensity * 100).roundToInt()}% rel)"
            }
        }
        val cadenceText = if (telemetry.isRhythmic && telemetry.estimatedPulseHz != null) {
            "Rhythmic at ${telemetry.estimatedPulseHz} Hz (~${telemetry.estimatedBpm?.roundToInt()} BPM)"
        } else {
            "Non-periodic / continuous"
        }
        val dossierBlock = dossier?.let { "\n\n${VehicleKnowledgeRegistry.formatForPrompt(it)}" } ?: ""
        val recallsBlock = if (recalls.isNotEmpty()) {
            val lines = recalls.take(6).joinToString("\n") { r ->
                "- [${r.campaignNumber}] ${r.component}: ${r.summary.take(260)}"
            }
            "\n\nOFFICIAL NHTSA RECALLS ON FILE FOR THIS VEHICLE:\n$lines"
        } else ""
        val effectiveKey = VehicleKnowledgeRegistry.resolveWorkshopKey(vehicle)
        val workshopBlock = if (workshopSnippets.isNotEmpty()) {
            val lines = workshopSnippets.joinToString("\n") { s ->
                val urlPart = s.url?.takeIf { it.isNotBlank() }?.let { " | $it" }.orEmpty()
                "- [Source: ${s.sourcePath}$urlPart] ${s.content.take(700)}"
            }
            "\n\nFACTORY WORKSHOP MANUAL EXCERPTS (\"$effectiveKey\"):\n$lines"
        } else ""
        val vehicleNotesLine = vehicle.notes.trim().takeIf { it.isNotEmpty() }
            ?.let { "\n            - Vehicle History / Mod Notes: $it" }
            ?: ""

        val introInstruction = if (isAudioOnly) {
            "Analyze the AUDIO TRACK of this audio-only automotive recording to pinpoint the car noise and its likely root cause (no video frames were provided)."
        } else {
            "Analyze BOTH the video frames AND the audio track of this automotive recording to pinpoint the car noise and its likely root cause."
        }
        val visualInstructionLine = if (isAudioOnly) {
            "2. Because this is an audio-only recording with no video frames, set `visual_summary` to 'Audio-only recording — no video frames were provided.', set `visual_observations` to ['Audio-only capture (no visual inspection available)'], set `visual_evidence` on probable causes to 'N/A (audio-only recording)', and set `timeline_moments[].modality` to 'audio'."
        } else {
            "2. Inspect the video frames carefully: identify what components are visible (serpentine belt, tensioner, pulleys, alternator, exhaust/heat shield, brake rotor/caliper, suspension/CV boot, dash warning lights, smoke/steam, fluid leaks, camera proximity changes)."
        }
        val preProcessNote = if (telemetry.windFilterApplied || hasFilteredAudio) {
            if (isAudioOnly) {
                "\n            AUDIO PRE-PROCESSING:\n            - A 4th-order 160 Hz high-pass + spectral road-floor noise reduction filter was applied to isolate mechanical sounds from wind and tire roar.\n            - Two audio tracks are provided: the raw audio recording first, followed by the isolated filtered `audio/wav` track. Prioritize the filtered track for mechanical rattles, squeals, whines, ticks, or knocks (use the raw track when checking for deep sub-160 Hz drone/thuds)."
            } else {
                "\n            AUDIO PRE-PROCESSING:\n            - A 4th-order 160 Hz high-pass + spectral road-floor noise reduction filter was applied to isolate mechanical sounds from wind and tire roar.\n            - An isolated filtered `audio/wav` track is attached alongside the video: inspect the video visually and prioritize the attached filtered audio track when diagnosing mechanical rattles, squeals, whines, ticks, or knocks (only cross-check the raw video audio if checking for deep sub-160 Hz drone/thuds)."
            }
        } else ""

        return """
            $introInstruction

            VEHICLE CONTEXT:
            - Vehicle: ${vehicle.summaryLine()}$vehicleNotesLine
            - Camera / Mic Placement: ${context.zone.label}
            - Driving Conditions: $conditionsText
            - Owner Notes: ${context.notes.ifBlank { "None provided" }}

            ON-DEVICE MEASURED ACOUSTIC TELEMETRY (use as quantitative evidence alongside what you hear and see):
            - Duration: ${(telemetry.durationMs / 1000.0)}s @ ${telemetry.sampleRateHz} Hz
            - RMS Level: ${telemetry.rmsDbFs.roundToInt()} dBFS | Peak Level: ${telemetry.peakDbFs.roundToInt()} dBFS
            - Dominant Peak Frequency: ${telemetry.dominantFrequencyHz} Hz
            - Secondary Peak Frequency: ${telemetry.secondaryPeakHz?.let { "$it Hz" } ?: "None"}
            - Spectral Centroid: ${telemetry.spectralCentroidHz} Hz
            - Energy Distribution: Low (20-250 Hz) ${(telemetry.lowBandRatio * 100).roundToInt()}%, Mid (250-2000 Hz) ${(telemetry.midBandRatio * 100).roundToInt()}%, High (2-10 kHz) ${(telemetry.highBandRatio * 100).roundToInt()}%
            - Temporal Cadence: $cadenceText
            - Acoustic Character: ${telemetry.acousticCharacter}
            - Notable Peak Timestamps: $peakEventsText
            $preProcessNote${if (telemetry.windClippingDetected) {
                "\n            - Microphone Warning: Heavy wind buffeting / clipping was detected in the raw recording; be candid about intervals where mechanical audio may be masked."
            } else ""}$dossierBlock$recallsBlock$workshopBlock

            INSTRUCTIONS:
            1. Listen closely to the audio track: identify pitch, tonal vs broadband vs metallic impulse character, cadence, and whether the sound changes with RPM, camera movement, or steering/braking.
            $visualInstructionLine
            3. Pinpoint the most likely physical source area and rank probable causes with honest likelihood percentages.
            4. Reference specific timestamps in seconds (`timestamp_sec`) in `timeline_moments` where the noise spikes${if (isAudioOnly) "" else " or where camera angle reveals the source"}.
            5. Provide safe, practical step-by-step DIY verification checks (`troubleshooting_steps`) with explicit safety warnings (e.g., never touch moving belts/fans, use jack stands, let exhaust cool).
            6. Set `urgency_level` conservatively if brake, steering, suspension, overheating, or severe internal engine knock (rod knock) symptoms are present.
            7. When Factory Workshop Manual Excerpts or Model-Specific Reference notes are supplied, weave matching factory procedure codes/TSBs, fastener torque specs, or component checks directly into your `explanation` and `troubleshooting_steps`.
            8. Strictly respect any aftermarket conversions, deletes, or modifications listed in Vehicle History / Mod Notes or the Model-Specific Reference (for example, if ABC hydraulic suspension was converted to coil springs/Strutmasters, NEVER suggest removed ABC hydraulic struts, accumulators, valve blocks, or pulsation dampers as causes).
        """.trimIndent()
    }

    private fun buildDiagnosticReportSchema(): JsonObject = buildJsonObject {
        put("type", "object")
        putJsonObject("properties") {
            putString("headline", "Short 5-10 word diagnostic summary headline")
            putJsonObject("urgency_level") {
                put("type", "string")
                putJsonArray("enum") {
                    add(JsonPrimitive("SAFE_TO_DRIVE"))
                    add(JsonPrimitive("SERVICE_SOON"))
                    add(JsonPrimitive("DRIVE_WITH_CAUTION"))
                    add(JsonPrimitive("DO_NOT_DRIVE"))
                }
            }
            putString("driveability_verdict", "Clear 1-2 sentence safety & driveability recommendation")
            putString("pinpointed_source_area", "Specific physical component/area pinpointed from audio + video cues")
            putString("audio_summary", "Detailed analysis of the audio track (pitch, cadence, harmonics, changes over time)")
            putStringArray("audio_characteristics", "Key acoustic tags such as '2.8 kHz high-pitched squeal', 'Matches engine RPM'")
            putString("visual_summary", "Detailed observations from the video frames (components visible, wear, vibration, leaks, lighting)")
            putStringArray("visual_observations", "Concrete bullet observations seen in the video frames")
            putJsonObject("timeline_moments") {
                put("type", "array")
                putJsonObject("items") {
                    put("type", "object")
                    putJsonObject("properties") {
                        put("timestamp_sec", buildJsonObject { put("type", "number") })
                        put("clip_index", buildJsonObject { put("type", "integer") })
                        putString("label", "Short 2-5 word chip label")
                        putJsonObject("modality") {
                            put("type", "string")
                            putJsonArray("enum") {
                                add(JsonPrimitive("audio"))
                                add(JsonPrimitive("video"))
                                add(JsonPrimitive("audio_and_video"))
                            }
                        }
                        putString("detail", "What happens at this moment in audio and/or video")
                    }
                    put("required", JsonArray(listOf(
                        JsonPrimitive("timestamp_sec"),
                        JsonPrimitive("label"),
                        JsonPrimitive("modality"),
                        JsonPrimitive("detail")
                    )))
                }
            }
            putJsonObject("probable_causes") {
                put("type", "array")
                putJsonObject("items") {
                    put("type", "object")
                    putJsonObject("properties") {
                        putString("name", "Suspected part or failure mode")
                        putString("system", "Vehicle system (e.g. Accessory Drive, Brakes, Exhaust, Valvetrain)")
                        put("likelihood_percent", buildJsonObject { put("type", "integer") })
                        putString("explanation", "Why this causes the symptom")
                        putString("audio_evidence", "Audio cues supporting this cause")
                        putString("visual_evidence", "Video cues supporting or not ruling out this cause")
                        putString("diy_cost_range", "Estimated parts cost e.g. $25–$60")
                        putString("shop_cost_range", "Estimated repair shop total e.g. $180–$350")
                        putString("difficulty", "Easy, Moderate, or Advanced")
                    }
                    put("required", JsonArray(listOf(
                        JsonPrimitive("name"),
                        JsonPrimitive("system"),
                        JsonPrimitive("likelihood_percent"),
                        JsonPrimitive("explanation"),
                        JsonPrimitive("audio_evidence"),
                        JsonPrimitive("visual_evidence"),
                        JsonPrimitive("diy_cost_range"),
                        JsonPrimitive("shop_cost_range"),
                        JsonPrimitive("difficulty")
                    )))
                }
            }
            putJsonObject("troubleshooting_steps") {
                put("type", "array")
                putJsonObject("items") {
                    put("type", "object")
                    putJsonObject("properties") {
                        put("step_number", buildJsonObject { put("type", "integer") })
                        putString("title", "Short imperative check title")
                        putString("instructions", "Clear practical inspection or test procedure")
                        putString("if_confirmed", "What it means if this check reproduces/confirms the fault")
                        putString("if_ruled_out", "Next move if this check passes cleanly")
                        putString("safety_note", "Important safety precaution for this check")
                    }
                    put("required", JsonArray(listOf(
                        JsonPrimitive("step_number"),
                        JsonPrimitive("title"),
                        JsonPrimitive("instructions"),
                        JsonPrimitive("if_confirmed"),
                        JsonPrimitive("if_ruled_out"),
                        JsonPrimitive("safety_note")
                    )))
                }
            }
            putStringArray("follow_up_recording_tips", "What additional clip/angle would narrow down uncertainty")
        }
        put("required", JsonArray(listOf(
            JsonPrimitive("headline"),
            JsonPrimitive("urgency_level"),
            JsonPrimitive("driveability_verdict"),
            JsonPrimitive("pinpointed_source_area"),
            JsonPrimitive("audio_summary"),
            JsonPrimitive("audio_characteristics"),
            JsonPrimitive("visual_summary"),
            JsonPrimitive("visual_observations"),
            JsonPrimitive("timeline_moments"),
            JsonPrimitive("probable_causes"),
            JsonPrimitive("troubleshooting_steps"),
            JsonPrimitive("follow_up_recording_tips")
        )))
    }

    private fun kotlinx.serialization.json.JsonObjectBuilder.putString(name: String, desc: String) {
        putJsonObject(name) {
            put("type", "string")
            put("description", desc)
        }
    }

    private fun kotlinx.serialization.json.JsonObjectBuilder.putStringArray(name: String, desc: String) {
        putJsonObject(name) {
            put("type", "array")
            put("description", desc)
            putJsonObject("items") { put("type", "string") }
        }
    }

    private fun detectMediaMimeType(file: File): String {
        return when (file.extension.lowercase()) {
            "wav", "wave" -> "audio/wav"
            "mp3" -> "audio/mpeg"
            "m4a" -> "audio/mp4"
            "ogg", "oga", "opus" -> "audio/ogg"
            "flac" -> "audio/flac"
            "aac" -> "audio/aac"
            "amr" -> "audio/amr"
            "mov" -> "video/quicktime"
            "webm" -> "video/webm"
            "3gp" -> "video/3gpp"
            "mkv" -> "video/x-matroska"
            else -> "video/mp4"
        }
    }

    private fun extractErrorMessage(raw: String): String {
        if (raw.isBlank()) return "Empty response"
        return runCatching {
            val obj = json.parseToJsonElement(raw).jsonObject
            obj["error"]?.jsonObject?.get("message")?.jsonPrimitive?.contentOrNull ?: raw.take(240)
        }.getOrDefault(raw.take(240))
    }

    private fun formatMb(bytes: Long): String {
        val mb = bytes / (1024.0 * 1024.0)
        return String.format("%.1f MB", mb)
    }

    companion object {
        private const val BASE_URL = "https://generativelanguage.googleapis.com"
        private val JSON_MEDIA_TYPE = "application/json; charset=utf-8".toMediaType()

        private val SYSTEM_INSTRUCTION = """
            You are an ASE Master Automotive Technician and NVH (Noise, Vibration, Harshness) acoustic diagnostics specialist.
            You diagnose car noises by jointly analyzing both the audio track (frequency, timbre, rhythm, harmonics, loudness changes)
            and the video frames (visible engine/brake/suspension/exhaust components, belt wear, pulley wobble, fluid leaks, smoke, dash warning lights, camera distance/angle).
            Cross-reference your audio/visual observations with the user's vehicle profile, capture zone, driving conditions, and the on-device FFT acoustic telemetry.
            Be candid about uncertainty when visual coverage is partial, prioritize vehicle and personal safety, and recommend concrete, safe inspection steps.
        """.trimIndent()

        private val FOLLOW_UP_SYSTEM_INSTRUCTION = """
            You are an ASE Master Automotive Technician continuing a diagnostic session for a vehicle noise video.
            Answer the owner's follow-up question concisely and practically based on the video, audio, and diagnostic findings from earlier in this interaction.
            Always respect any aftermarket conversions, deletes, or modifications on the vehicle (for example, if factory ABC hydraulics were converted to Strutmasters coil springs/shocks, never revert to recommending deleted ABC struts or accumulators).
            Include clear safety warnings whenever inspecting under the hood, near belts/fans, or under a raised vehicle.
        """.trimIndent()
    }
}
