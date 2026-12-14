package com.sonocar.app.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class VehicleProfile(
    val id: String = "",
    val year: String = "",
    val make: String = "",
    val model: String = "",
    val trim: String = "",
    val engine: String = "",
    val mileage: String = "",
    val vin: String = "",
    val workshopLibraryKey: String = "",
    val notes: String = ""
) {
    fun displayName(): String {
        val baseModel = listOf(year, make, model).map { it.trim() }.filter { it.isNotEmpty() }
        val trimClean = trim.trim()
        val withTrim = if (
            trimClean.isNotEmpty() &&
            !model.contains(trimClean, ignoreCase = true)
        ) {
            baseModel + trimClean
        } else {
            baseModel
        }
        return if (withTrim.isEmpty()) "Unspecified Vehicle" else withTrim.joinToString(" ")
    }

    fun summaryLine(): String {
        val base = displayName()
        val extras = listOfNotNull(
            engine.trim().takeIf { it.isNotEmpty() },
            mileage.trim().takeIf { it.isNotEmpty() }?.let { "$it mi" }
        )
        return if (extras.isEmpty()) base else "$base • ${extras.joinToString(" • ")}"
    }
}

@Serializable
enum class RecordingZone(
    val label: String,
    val shortLabel: String,
    val filmingTip: String
) {
    ENGINE_BAY(
        label = "Engine Bay",
        shortLabel = "Engine",
        filmingTip = "Hold phone 1–2 ft above belts, pulleys, and valve cover. Sweep slowly across left, center, and right."
    ),
    WHEEL_BRAKES(
        label = "Wheel / Brakes",
        shortLabel = "Wheel",
        filmingTip = "Aim at the suspect wheel well, brake caliper, and CV boot. Turn wheel or roll slowly if safe."
    ),
    UNDERBODY_EXHAUST(
        label = "Underbody / Exhaust",
        shortLabel = "Exhaust",
        filmingTip = "Film along the exhaust pipe, heat shields, and catalytic converter from a safe clearance."
    ),
    CABIN_DASH(
        label = "Cabin / Dashboard",
        shortLabel = "Cabin",
        filmingTip = "Capture the instrument cluster warning lights, steering column, HVAC vents, or footwell."
    ),
    STARTUP_IDLE(
        label = "Startup / Idle",
        shortLabel = "Startup",
        filmingTip = "Start filming 2 seconds before turning the key or pressing Start, then hold steady for 10 seconds."
    ),
    DRIVING(
        label = "Driving / Road",
        shortLabel = "Driving",
        filmingTip = "Have a passenger film safely, or mount the phone securely while capturing speed/RPM context."
    )
}

@Serializable
enum class DrivingCondition(val label: String) {
    COLD_START("Cold Start"),
    WARM_IDLE("Warm Idle"),
    ACCELERATING("Accelerating"),
    DECELERATING("Decelerating"),
    BRAKING("Braking"),
    TURNING("Turning"),
    OVER_BUMPS("Over Bumps"),
    AC_ON("A/C On"),
    UPHILL_LOAD("Going Uphill / Load"),
    CONSTANT("Constant")
}

@Serializable
data class CaptureContext(
    val zone: RecordingZone = RecordingZone.ENGINE_BAY,
    val conditions: List<DrivingCondition> = emptyList(),
    val notes: String = "",
    val windFilterEnabled: Boolean = false
)

@Serializable
data class PeakAcousticEvent(
    @SerialName("timestamp_sec") val timestampSec: Double,
    @SerialName("peak_freq_hz") val peakFreqHz: Double,
    @SerialName("relative_intensity") val relativeIntensity: Float
)

@Serializable
data class AcousticTelemetry(
    val durationMs: Long = 0L,
    val sampleRateHz: Int = 44100,
    val peakDbFs: Float = -96f,
    val rmsDbFs: Float = -96f,
    val dominantFrequencyHz: Double = 0.0,
    val secondaryPeakHz: Double? = null,
    val spectralCentroidHz: Double = 0.0,
    val lowBandRatio: Float = 0f,
    val midBandRatio: Float = 0f,
    val highBandRatio: Float = 0f,
    val estimatedPulseHz: Double? = null,
    val estimatedBpm: Double? = null,
    val isRhythmic: Boolean = false,
    val acousticCharacter: String = "No audio signal detected",
    val waveformEnvelope: List<Float> = emptyList(),
    val spectrumBands: List<Float> = emptyList(),
    val peakEvents: List<PeakAcousticEvent> = emptyList(),
    val localAcousticHints: List<String> = emptyList(),
    val windFilterApplied: Boolean = false,
    val windClippingDetected: Boolean = false
)

@Serializable
enum class UrgencyLevel(val label: String) {
    SAFE_TO_DRIVE("Safe to Drive"),
    SERVICE_SOON("Service Soon"),
    DRIVE_WITH_CAUTION("Drive With Caution"),
    DO_NOT_DRIVE("Do Not Drive")
}

@Serializable
data class TimelineMoment(
    @SerialName("timestamp_sec") val timestampSec: Double = 0.0,
    @SerialName("clip_index") val clipIndex: Int? = null,
    val label: String = "",
    val modality: String = "audio_and_video",
    val detail: String = ""
)

@Serializable
data class ProbableCause(
    val name: String = "",
    val system: String = "",
    @SerialName("likelihood_percent") val likelihoodPercent: Int = 50,
    val explanation: String = "",
    @SerialName("audio_evidence") val audioEvidence: String = "",
    @SerialName("visual_evidence") val visualEvidence: String = "",
    @SerialName("diy_cost_range") val diyCostRange: String = "",
    @SerialName("shop_cost_range") val shopCostRange: String = "",
    val difficulty: String = "Moderate"
)

@Serializable
data class TroubleshootingStep(
    @SerialName("step_number") val stepNumber: Int = 1,
    val title: String = "",
    val instructions: String = "",
    @SerialName("if_confirmed") val ifConfirmed: String = "",
    @SerialName("if_ruled_out") val ifRuledOut: String = "",
    @SerialName("safety_note") val safetyNote: String = ""
)

@Serializable
data class DiagnosticReport(
    val headline: String = "",
    @SerialName("urgency_level") val urgencyLevel: UrgencyLevel = UrgencyLevel.SERVICE_SOON,
    @SerialName("driveability_verdict") val driveabilityVerdict: String = "",
    @SerialName("pinpointed_source_area") val pinpointedSourceArea: String = "",
    @SerialName("audio_summary") val audioSummary: String = "",
    @SerialName("audio_characteristics") val audioCharacteristics: List<String> = emptyList(),
    @SerialName("visual_summary") val visualSummary: String = "",
    @SerialName("visual_observations") val visualObservations: List<String> = emptyList(),
    @SerialName("timeline_moments") val timelineMoments: List<TimelineMoment> = emptyList(),
    @SerialName("probable_causes") val probableCauses: List<ProbableCause> = emptyList(),
    @SerialName("troubleshooting_steps") val troubleshootingSteps: List<TroubleshootingStep> = emptyList(),
    @SerialName("follow_up_recording_tips") val followUpRecordingTips: List<String> = emptyList()
)

@Serializable
data class MediaAttachment(
    val id: String,
    val fileName: String,
    val filePath: String = "",
    val mimeType: String,
    val fileSizeBytes: Long,
    val addedAtMs: Long,
    val acousticSummary: String = "",
    val telemetry: AcousticTelemetry? = null
)

@Serializable
data class ChatMessage(
    val id: String,
    val role: String,
    val text: String,
    val timestampMs: Long,
    val attachments: List<MediaAttachment> = emptyList()
)

@Serializable
data class DiagnosticSession(
    val id: String,
    val createdAtMs: Long,
    val videoFilePath: String,
    val isAudioOnly: Boolean = false,
    val filteredAudioPath: String? = null,
    val thumbnailPath: String? = null,
    val vehicle: VehicleProfile = VehicleProfile(),
    val context: CaptureContext = CaptureContext(),
    val telemetry: AcousticTelemetry? = null,
    val report: DiagnosticReport? = null,
    val interactionId: String? = null,
    val modelUsed: String? = null,
    val checkedSteps: Set<Int> = emptySet(),
    val chatMessages: List<ChatMessage> = emptyList(),
    val extraAttachments: List<MediaAttachment> = emptyList(),
    val additionalNotes: List<String> = emptyList(),
    val needsReanalyze: Boolean = false
) {
    fun isAudioSession(): Boolean = isAudioOnly || isAudioFilePath(videoFilePath)
}

private val AUDIO_EXTENSIONS = setOf("m4a", "mp3", "wav", "wave", "ogg", "oga", "opus", "flac", "aac", "amr", "weba")

fun isAudioFilePath(path: String): Boolean {
    val ext = path.substringAfterLast('.', "").lowercase()
    return ext in AUDIO_EXTENSIONS
}

fun MediaAttachment.isAudioAttachment(): Boolean =
    mimeType.startsWith("audio/", ignoreCase = true) || isAudioFilePath(fileName)

fun formatSupplementalSummary(
    attachments: List<MediaAttachment>,
    notes: List<String>
): String {
    val nonEmptyNotes = notes.count { it.isNotBlank() }
    if (attachments.isEmpty() && nonEmptyNotes == 0) return ""
    val parts = mutableListOf<String>()
    when (attachments.size) {
        0 -> Unit
        1 -> parts += if (attachments.first().isAudioAttachment()) "1 audio clip" else "1 video"
        else -> {
            val allAudio = attachments.all { it.isAudioAttachment() }
            val allVideo = attachments.none { it.isAudioAttachment() }
            parts += when {
                allAudio -> "${attachments.size} audio clips"
                allVideo -> "${attachments.size} videos"
                else -> "${attachments.size} clips"
            }
        }
    }
    if (nonEmptyNotes > 0) {
        parts += if (nonEmptyNotes == 1) "1 note" else "$nonEmptyNotes notes"
    }
    return "${parts.joinToString(" · ")} added"
}

fun resolveMomentClipIndex(
    clipIndex: Int?,
    modality: String,
    clipIsAudioFlags: List<Boolean>
): Int {
    if (clipIsAudioFlags.size <= 1) return 0
    if (clipIndex != null) {
        return clipIndex.coerceIn(0, clipIsAudioFlags.lastIndex)
    }
    if ((modality == "video" || modality == "audio_and_video") && clipIsAudioFlags.firstOrNull() == true) {
        val firstVideoIdx = clipIsAudioFlags.indexOfFirst { !it }
        if (firstVideoIdx >= 0) return firstVideoIdx
    }
    return 0
}
