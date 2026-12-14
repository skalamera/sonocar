package com.sonocar.app

import android.app.Application
import android.net.Uri
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.sonocar.app.audio.AudioAnalyzer
import com.sonocar.app.audio.AudioWindFilter
import com.sonocar.app.audio.FftMath
import com.sonocar.app.audio.WindSeverity
import com.sonocar.app.data.SessionRepository
import com.sonocar.app.data.SettingsRepository
import com.sonocar.app.model.AcousticTelemetry
import com.sonocar.app.model.CaptureContext
import com.sonocar.app.model.ChatMessage
import com.sonocar.app.model.DiagnosticSession
import com.sonocar.app.model.MediaAttachment
import com.sonocar.app.model.RecordingZone
import com.sonocar.app.model.VehicleKnowledgeRegistry
import com.sonocar.app.model.VehicleProfile
import com.sonocar.app.model.isAudioAttachment
import com.sonocar.app.network.CharmManualMatch
import com.sonocar.app.network.DecodedVinResult
import com.sonocar.app.network.GeminiDiagnosticClient
import com.sonocar.app.network.NhtsaClient
import com.sonocar.app.network.UploadedMediaAttachment
import com.sonocar.app.network.VehicleRecall
import com.sonocar.app.network.WorkshopClient
import com.sonocar.app.network.WorkshopKeysResult
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.util.UUID

sealed interface AnalysisProgressState {
    data object Idle : AnalysisProgressState
    data class Running(
        val sessionId: String,
        val stepIndex: Int,
        val message: String,
        val mode: String = ""
    ) : AnalysisProgressState
    data class Error(
        val sessionId: String,
        val message: String
    ) : AnalysisProgressState
}

sealed interface KeyTestState {
    data object Idle : KeyTestState
    data object Testing : KeyTestState
    data object Success : KeyTestState
    data class Failure(val message: String) : KeyTestState
}

class MainViewModel(application: Application) : AndroidViewModel(application) {

    private val settingsRepo = SettingsRepository(application)
    private val sessionRepo = SessionRepository(application)
    private val geminiClient = GeminiDiagnosticClient()
    private val nhtsaClient = NhtsaClient()
    private val workshopClient = WorkshopClient()

    private val _sessions = MutableStateFlow(sessionRepo.loadSessions())
    val sessions: StateFlow<List<DiagnosticSession>> = _sessions.asStateFlow()

    private val _hasApiKey = MutableStateFlow(settingsRepo.hasApiKey())
    val hasApiKey: StateFlow<Boolean> = _hasApiKey.asStateFlow()

    private val _selectedModel = MutableStateFlow(settingsRepo.getSelectedModel())
    val selectedModel: StateFlow<String> = _selectedModel.asStateFlow()

    private val _garageVehicles = MutableStateFlow(settingsRepo.getGarageVehicles())
    val garageVehicles: StateFlow<List<VehicleProfile>> = _garageVehicles.asStateFlow()

    private val _activeVehicleId = MutableStateFlow(
        settingsRepo.getActiveVehicleId() ?: _garageVehicles.value.firstOrNull()?.id
    )
    val activeVehicleId: StateFlow<String?> = _activeVehicleId.asStateFlow()

    private val _defaultVehicle = MutableStateFlow(settingsRepo.getActiveVehicle())
    val defaultVehicle: StateFlow<VehicleProfile> = _defaultVehicle.asStateFlow()

    private val _analysisState = MutableStateFlow<AnalysisProgressState>(AnalysisProgressState.Idle)
    val analysisState: StateFlow<AnalysisProgressState> = _analysisState.asStateFlow()

    private val _chatBusySessionId = MutableStateFlow<String?>(null)
    val chatBusySessionId: StateFlow<String?> = _chatBusySessionId.asStateFlow()

    private val _chatStatus = MutableStateFlow<String?>(null)
    val chatStatus: StateFlow<String?> = _chatStatus.asStateFlow()

    private val _chatError = MutableStateFlow<String?>(null)
    val chatError: StateFlow<String?> = _chatError.asStateFlow()

    private val _keyTestState = MutableStateFlow<KeyTestState>(KeyTestState.Idle)
    val keyTestState: StateFlow<KeyTestState> = _keyTestState.asStateFlow()

    val shouldShowIntroInitially: Boolean = settingsRepo.shouldShowIntro()

    fun markIntroEntered() {
        settingsRepo.updateLastActiveMs()
    }

    fun recordAppActive() {
        if (settingsRepo.getLastActiveMs() > 0L) {
            settingsRepo.updateLastActiveMs()
        }
    }

    fun getCurrentApiKey(): String = settingsRepo.getApiKey()

    fun getSession(sessionId: String): DiagnosticSession? {
        return _sessions.value.firstOrNull { it.id == sessionId }
    }

    fun prepareNewRecording(): Pair<String, File> {
        val id = UUID.randomUUID().toString()
        val file = sessionRepo.createRecordingFile(id)
        return id to file
    }

    fun prepareNewAudioRecording(): Pair<String, File> {
        val id = UUID.randomUUID().toString()
        val file = sessionRepo.createAudioRecordingFile(id)
        return id to file
    }

    fun registerRecordedSession(
        sessionId: String,
        mediaFile: File,
        zone: RecordingZone,
        isAudioOnly: Boolean = false
    ) {
        val session = DiagnosticSession(
            id = sessionId,
            createdAtMs = System.currentTimeMillis(),
            videoFilePath = mediaFile.absolutePath,
            isAudioOnly = isAudioOnly,
            vehicle = settingsRepo.getActiveVehicle(),
            context = CaptureContext(zone = zone)
        )
        _sessions.value = sessionRepo.upsertSession(session)
        if (!isAudioOnly) {
            viewModelScope.launch(Dispatchers.IO) {
                val thumb = AudioAnalyzer.extractThumbnail(mediaFile, sessionRepo.createThumbnailFile(sessionId))
                if (thumb != null) {
                    val updated = getSession(sessionId)?.copy(thumbnailPath = thumb) ?: return@launch
                    _sessions.value = sessionRepo.upsertSession(updated)
                }
            }
        }
    }

    suspend fun importVideoUri(uri: Uri): Result<DiagnosticSession> = withContext(Dispatchers.IO) {
        runCatching {
            val id = UUID.randomUUID().toString()
            val (file, isAudio) = sessionRepo.importMediaUri(getApplication<Application>().contentResolver, uri, id)
            val thumb = if (isAudio) null else AudioAnalyzer.extractThumbnail(file, sessionRepo.createThumbnailFile(id))
            val session = DiagnosticSession(
                id = id,
                createdAtMs = System.currentTimeMillis(),
                videoFilePath = file.absolutePath,
                isAudioOnly = isAudio,
                thumbnailPath = thumb,
                vehicle = settingsRepo.getActiveVehicle(),
                context = CaptureContext(zone = RecordingZone.ENGINE_BAY)
            )
            _sessions.value = sessionRepo.upsertSession(session)
            session
        }
    }

    fun startDiagnosis(
        sessionId: String,
        vehicle: VehicleProfile,
        context: CaptureContext,
        useAi: Boolean
    ) {
        val existing = getSession(sessionId) ?: return
        val baseSession = existing.copy(vehicle = vehicle, context = context)
        _sessions.value = sessionRepo.upsertSession(baseSession)

        // If the garage is empty and user typed vehicle details on Context screen, save it to Garage
        if (_garageVehicles.value.isEmpty() && vehicle.displayName() != "Unspecified Vehicle") {
            upsertGarageVehicle(vehicle, setActive = true)
        }

        viewModelScope.launch(Dispatchers.IO) {
            try {
                val videoFile = File(baseSession.videoFilePath)
                val isAudioPrimary = baseSession.isAudioSession()
                val runMode = if (isAudioPrimary) "audio" else "video"
                _analysisState.value = AnalysisProgressState.Running(
                    sessionId = sessionId,
                    stepIndex = 1,
                    message = "Extracting audio track & running FFT spectrum analysis...",
                    mode = runMode
                )

                val thumbPath = baseSession.thumbnailPath
                    ?: AudioAnalyzer.extractThumbnail(videoFile, sessionRepo.createThumbnailFile(sessionId))
                val pcm = AudioAnalyzer.extractMonoPcm(videoFile)
                val quality = AudioWindFilter.assessAudioQuality(pcm.samples, pcm.sampleRateHz)
                val windClipped = quality.severity == WindSeverity.SEVERE

                var filteredFile: File? = null
                val telemetry = if (context.windFilterEnabled && pcm.samples.isNotEmpty()) {
                    _analysisState.value = AnalysisProgressState.Running(
                        sessionId = sessionId,
                        stepIndex = 1,
                        message = "Isolating mechanical audio & removing road/wind noise...",
                        mode = runMode
                    )
                    val filteredSamples = AudioWindFilter.applyRoadWindFilter(pcm.samples, pcm.sampleRateHz)
                    val outWav = sessionRepo.createFilteredAudioFile(sessionId)
                    outWav.writeBytes(AudioWindFilter.encodeMonoWav16(filteredSamples, pcm.sampleRateHz))
                    filteredFile = outWav
                    FftMath.analyzePcm(filteredSamples, pcm.sampleRateHz).copy(
                        windFilterApplied = true,
                        windClippingDetected = windClipped
                    )
                } else {
                    FftMath.analyzePcm(pcm.samples, pcm.sampleRateHz).copy(
                        windFilterApplied = false,
                        windClippingDetected = windClipped
                    )
                }

                val withTelemetry = baseSession.copy(
                    thumbnailPath = thumbPath,
                    filteredAudioPath = filteredFile?.absolutePath,
                    telemetry = telemetry
                )
                _sessions.value = sessionRepo.upsertSession(withTelemetry)

                val apiKey = settingsRepo.getApiKey()
                if (!useAi || apiKey.isBlank()) {
                    _analysisState.value = AnalysisProgressState.Idle
                    return@launch
                }

                _analysisState.value = AnalysisProgressState.Running(
                    sessionId = sessionId,
                    stepIndex = 2,
                    message = if (isAudioPrimary) "Uploading audio to Gemini..." else "Uploading video & audio to Gemini...",
                    mode = runMode
                )

                val uploaded = geminiClient.uploadVideoAndAwaitActive(
                    videoFile = videoFile,
                    apiKey = apiKey,
                    onStage = { stageMsg ->
                        val step = if (stageMsg.contains("Processing", ignoreCase = true)) 3 else 2
                        _analysisState.value = AnalysisProgressState.Running(
                            sessionId = sessionId,
                            stepIndex = step,
                            message = stageMsg,
                            mode = runMode
                        )
                    }
                )

                val uploadedFilteredAudio = if (filteredFile != null && filteredFile.exists()) {
                    _analysisState.value = AnalysisProgressState.Running(
                        sessionId = sessionId,
                        stepIndex = 2,
                        message = "Uploading filtered audio track...",
                        mode = runMode
                    )
                    geminiClient.uploadVideoAndAwaitActive(
                        videoFile = filteredFile,
                        apiKey = apiKey,
                        onStage = { stageMsg ->
                            val step = if (stageMsg.contains("Processing", ignoreCase = true)) 3 else 2
                            _analysisState.value = AnalysisProgressState.Running(
                                sessionId = sessionId,
                                stepIndex = step,
                                message = "Filtered audio: $stageMsg",
                                mode = runMode
                            )
                        },
                        mimeTypeOverride = "audio/wav"
                    )
                } else {
                    null
                }

                val model = settingsRepo.getSelectedModel()
                val dossier = VehicleKnowledgeRegistry.match(vehicle)
                val coilConverted = VehicleKnowledgeRegistry.hasAbcCoilConversion(vehicle)
                val workshopKey = VehicleKnowledgeRegistry.resolveWorkshopKey(vehicle)
                val suspensionHint = if (
                    coilConverted &&
                    (context.zone == RecordingZone.WHEEL_BRAKES || context.zone == RecordingZone.UNDERBODY_EXHAUST)
                ) "control arm ball joint steering pump shock" else ""
                val workshopQuery = listOf(
                    context.zone.label,
                    context.conditions.joinToString(", ") { it.label },
                    telemetry.acousticCharacter,
                    "${telemetry.dominantFrequencyHz.toInt()} Hz",
                    context.notes,
                    if (coilConverted) "strutmasters abc delete" else "",
                    suspensionHint
                ).filter { it.isNotBlank() }.joinToString(" ")

                _analysisState.value = AnalysisProgressState.Running(
                    sessionId = sessionId,
                    stepIndex = 4,
                    message = "Fetching vehicle-specific data & diagnosing with $model...",
                    mode = runMode
                )

                val (recalls, workshopSnippets) = coroutineScope {
                    val recallsDeferred = async {
                        nhtsaClient.fetchRecalls(
                            vin = vehicle.vin,
                            make = vehicle.make,
                            model = vehicle.model,
                            year = vehicle.year
                        )
                    }
                    val workshopDeferred = async {
                        if (workshopKey.isNotEmpty()) {
                            workshopClient.searchChunks(workshopKey, workshopQuery, 6)
                        } else emptyList()
                    }
                    recallsDeferred.await() to workshopDeferred.await()
                }

                val result = geminiClient.diagnose(
                    uploadedFile = uploaded,
                    vehicle = vehicle,
                    context = context,
                    telemetry = telemetry,
                    apiKey = apiKey,
                    model = model,
                    filteredAudioFile = uploadedFilteredAudio,
                    dossier = dossier,
                    recalls = recalls,
                    workshopSnippets = workshopSnippets
                )

                val finalSession = (getSession(sessionId) ?: withTelemetry).copy(
                    telemetry = telemetry,
                    report = result.report,
                    interactionId = result.interactionId,
                    modelUsed = model,
                    checkedSteps = emptySet(),
                    needsReanalyze = false
                )
                _sessions.value = sessionRepo.upsertSession(finalSession)
                _analysisState.value = AnalysisProgressState.Idle
            } catch (e: Exception) {
                _analysisState.value = AnalysisProgressState.Error(
                    sessionId = sessionId,
                    message = e.message ?: "Diagnosis failed due to an unexpected error."
                )
            }
        }
    }

    fun retryAiDiagnosis(sessionId: String) {
        val session = getSession(sessionId) ?: return
        startDiagnosis(
            sessionId = sessionId,
            vehicle = session.vehicle,
            context = session.context,
            useAi = true
        )
    }

    fun clearAnalysisError() {
        if (_analysisState.value is AnalysisProgressState.Error) {
            _analysisState.value = AnalysisProgressState.Idle
        }
    }

    fun toggleStepChecked(sessionId: String, stepNumber: Int) {
        val session = getSession(sessionId) ?: return
        val updatedSet = session.checkedSteps.toMutableSet().apply {
            if (contains(stepNumber)) remove(stepNumber) else add(stepNumber)
        }
        _sessions.value = sessionRepo.upsertSession(session.copy(checkedSteps = updatedSet))
    }

    private fun analyzeFileTelemetry(file: File): Pair<AcousticTelemetry?, String> {
        val pcm = AudioAnalyzer.extractMonoPcm(file)
        if (pcm.samples.isEmpty()) return null to ""
        val t = FftMath.analyzePcm(pcm.samples, pcm.sampleRateHz)
        val cadence = if (t.isRhythmic && t.estimatedPulseHz != null) "Rhythmic ${t.estimatedPulseHz} Hz" else "Continuous"
        val bands = "Bands L:${(t.lowBandRatio * 100).toInt()}% M:${(t.midBandRatio * 100).toInt()}% H:${(t.highBandRatio * 100).toInt()}%"
        val summary = "Peak ${t.dominantFrequencyHz.toInt()} Hz · $cadence · ${t.acousticCharacter} · $bands"
        return t to summary
    }

    fun removeSupplementalAttachment(sessionId: String, attachmentId: String) {
        val session = getSession(sessionId) ?: return
        val removedFiles = buildList {
            addAll(session.extraAttachments.filter { it.id == attachmentId }.map { it.filePath })
            session.chatMessages.forEach { msg ->
                addAll(msg.attachments.filter { it.id == attachmentId }.map { it.filePath })
            }
        }
        removedFiles.forEach { path ->
            if (path.isNotBlank()) runCatching { File(path).delete() }
        }
        val nextExtras = session.extraAttachments.filterNot { it.id == attachmentId }
        val nextMsgs = session.chatMessages.map { msg ->
            msg.copy(attachments = msg.attachments.filterNot { it.id == attachmentId })
        }
        _sessions.value = sessionRepo.upsertSession(
            session.copy(
                extraAttachments = nextExtras,
                chatMessages = nextMsgs,
                needsReanalyze = true
            )
        )
    }

    fun removeSupplementalNote(sessionId: String, noteIndex: Int) {
        val session = getSession(sessionId) ?: return
        if (noteIndex !in session.additionalNotes.indices) return
        val nextNotes = session.additionalNotes.filterIndexed { idx, _ -> idx != noteIndex }
        _sessions.value = sessionRepo.upsertSession(
            session.copy(
                additionalNotes = nextNotes,
                needsReanalyze = true
            )
        )
    }

    fun reanalyzeSession(
        sessionId: String,
        additionalContext: String,
        attachmentUris: List<Uri>
    ) {
        val existing = getSession(sessionId) ?: return
        val trimmedContext = additionalContext.trim()
        val rebuildFresh = existing.needsReanalyze
        if (trimmedContext.isEmpty() && attachmentUris.isEmpty() && !rebuildFresh) return

        val apiKey = settingsRepo.getApiKey()
        if (apiKey.isBlank()) {
            _analysisState.value = AnalysisProgressState.Error(
                sessionId = sessionId,
                message = "Add your Gemini API key in Settings to re-analyze."
            )
            return
        }

        val remainingExtras = existing.extraAttachments
        val remainingNotes = existing.additionalNotes.map { it.trim() }.filter { it.isNotEmpty() }
        val combinedNotes = if (trimmedContext.isNotEmpty()) remainingNotes + trimmedContext else remainingNotes

        if (rebuildFresh && remainingExtras.isEmpty() && attachmentUris.isEmpty() && combinedNotes.isEmpty()) {
            _sessions.value = sessionRepo.upsertSession(
                existing.copy(needsReanalyze = false, checkedSteps = emptySet())
            )
            startDiagnosis(sessionId, existing.vehicle, existing.context, useAi = true)
            return
        }

        viewModelScope.launch(Dispatchers.IO) {
            try {
                val resolver = getApplication<Application>().contentResolver
                val uploadedAttachments = mutableListOf<UploadedMediaAttachment>()
                val attachmentMetas = mutableListOf<MediaAttachment>()
                val hasVideoInput = attachmentUris.any {
                    resolver.getType(it)?.lowercase()?.startsWith("video/") == true
                } || (rebuildFresh && (!existing.isAudioSession() || remainingExtras.any { !it.isAudioAttachment() }))
                var reanalyzeMode = when {
                    hasVideoInput -> "reanalyze_video"
                    attachmentUris.isNotEmpty() || rebuildFresh -> "reanalyze_audio"
                    else -> "reanalyze_context"
                }

                if (attachmentUris.isNotEmpty()) {
                    _analysisState.value = AnalysisProgressState.Running(
                        sessionId = sessionId,
                        stepIndex = 1,
                        message = "Preparing ${attachmentUris.size} new recording(s)...",
                        mode = reanalyzeMode
                    )
                    val imported = attachmentUris.map { uri ->
                        val attId = UUID.randomUUID().toString()
                        attId to sessionRepo.importAttachmentUri(resolver, uri, attId)
                    }
                    if (imported.any { !it.second.third }) {
                        reanalyzeMode = "reanalyze_video"
                    }
                    _analysisState.value = AnalysisProgressState.Running(
                        sessionId = sessionId,
                        stepIndex = 1,
                        message = "Analyzing ${imported.size} new recording(s)...",
                        mode = reanalyzeMode
                    )
                    imported.forEachIndexed { idx, (attId, triple) ->
                        val (file, displayName, isAudio) = triple
                        val (clipTelemetry, acousticSummary) = analyzeFileTelemetry(file)
                        val uploaded = geminiClient.uploadVideoAndAwaitActive(
                            videoFile = file,
                            apiKey = apiKey,
                            onStage = { stageMsg ->
                                val step = if (stageMsg.contains("Processing", ignoreCase = true)) 3 else 2
                                _analysisState.value = AnalysisProgressState.Running(
                                    sessionId = sessionId,
                                    stepIndex = step,
                                    message = if (imported.size > 1) "Clip ${idx + 1}/${imported.size}: $stageMsg" else stageMsg,
                                    mode = reanalyzeMode
                                )
                            }
                        )
                        val resolvedMime = uploaded.mimeType.ifBlank { if (isAudio) "audio/mp4" else "video/mp4" }
                        uploadedAttachments += UploadedMediaAttachment(
                            file = uploaded,
                            fileName = displayName,
                            acousticSummary = acousticSummary
                        )
                        attachmentMetas += MediaAttachment(
                            id = attId,
                            fileName = displayName,
                            filePath = file.absolutePath,
                            mimeType = resolvedMime,
                            fileSizeBytes = file.length(),
                            addedAtMs = System.currentTimeMillis(),
                            acousticSummary = acousticSummary,
                            telemetry = clipTelemetry
                        )
                    }
                }

                // Re-upload primary file when rebuilding fresh after removals or if prior interaction ID is absent
                val primaryUploaded = if (rebuildFresh || existing.interactionId.isNullOrBlank()) {
                    val primaryFile = File(existing.videoFilePath)
                    if (primaryFile.exists()) {
                        geminiClient.uploadVideoAndAwaitActive(
                            videoFile = primaryFile,
                            apiKey = apiKey,
                            onStage = { stageMsg ->
                                val step = if (stageMsg.contains("Processing", ignoreCase = true)) 3 else 2
                                _analysisState.value = AnalysisProgressState.Running(
                                    sessionId = sessionId,
                                    stepIndex = step,
                                    message = "Original recording: $stageMsg",
                                    mode = reanalyzeMode
                                )
                            }
                        )
                    } else null
                } else null

                val rebuiltExistingMedia = mutableListOf<UploadedMediaAttachment>()
                val uncachedRemaining = mutableListOf<MediaAttachment>()
                if (rebuildFresh && remainingExtras.isNotEmpty()) {
                    remainingExtras.forEach { att ->
                        val attFile = File(att.filePath)
                        if (!attFile.exists()) {
                            uncachedRemaining += att
                        } else {
                            val up = geminiClient.uploadVideoAndAwaitActive(
                                videoFile = attFile,
                                apiKey = apiKey,
                                onStage = { stageMsg ->
                                    val step = if (stageMsg.contains("Processing", ignoreCase = true)) 3 else 2
                                    _analysisState.value = AnalysisProgressState.Running(
                                        sessionId = sessionId,
                                        stepIndex = step,
                                        message = "${att.fileName}: $stageMsg",
                                        mode = reanalyzeMode
                                    )
                                }
                            )
                            rebuiltExistingMedia += UploadedMediaAttachment(
                                file = up,
                                fileName = att.fileName,
                                acousticSummary = att.acousticSummary
                            )
                        }
                    }
                }

                val model = existing.modelUsed ?: settingsRepo.getSelectedModel()
                val dossier = VehicleKnowledgeRegistry.match(existing.vehicle)
                val coilConverted = VehicleKnowledgeRegistry.hasAbcCoilConversion(existing.vehicle)
                val workshopKey = VehicleKnowledgeRegistry.resolveWorkshopKey(existing.vehicle)
                val workshopQuery = listOf(
                    existing.context.zone.label,
                    trimmedContext,
                    existing.additionalNotes.joinToString(" "),
                    (rebuiltExistingMedia + uploadedAttachments).joinToString(" ") { it.acousticSummary },
                    if (coilConverted) "strutmasters abc delete control arm steering pump" else ""
                ).filter { it.isNotBlank() }.joinToString(" ")

                _analysisState.value = AnalysisProgressState.Running(
                    sessionId = sessionId,
                    stepIndex = 4,
                    message = "Refining diagnosis with $model...",
                    mode = reanalyzeMode
                )

                val (recalls, workshopSnippets) = coroutineScope {
                    val recallsDeferred = async {
                        if (rebuildFresh || existing.interactionId.isNullOrBlank()) {
                            nhtsaClient.fetchRecalls(
                                vin = existing.vehicle.vin,
                                make = existing.vehicle.make,
                                model = existing.vehicle.model,
                                year = existing.vehicle.year
                            )
                        } else emptyList()
                    }
                    val workshopDeferred = async {
                        if (workshopKey.isNotEmpty()) {
                            workshopClient.searchChunks(workshopKey, workshopQuery, 6)
                        } else emptyList()
                    }
                    recallsDeferred.await() to workshopDeferred.await()
                }

                val priorSummary = if (rebuildFresh) "" else existing.report?.let {
                    "${it.headline} (${it.pinpointedSourceArea}): ${it.driveabilityVerdict}"
                }.orEmpty()

                val res = geminiClient.reanalyze(
                    previousInteractionId = if (rebuildFresh) null else existing.interactionId,
                    primaryFile = primaryUploaded,
                    additionalMedia = rebuiltExistingMedia + uploadedAttachments,
                    additionalContext = if (rebuildFresh) combinedNotes.joinToString("\n") else trimmedContext,
                    priorSummary = priorSummary,
                    vehicle = existing.vehicle,
                    context = existing.context,
                    telemetry = existing.telemetry,
                    apiKey = apiKey,
                    model = model,
                    primaryFileName = File(existing.videoFilePath).name,
                    primaryIsAudio = existing.isAudioSession(),
                    existingAttachments = if (rebuildFresh) uncachedRemaining else remainingExtras,
                    existingNotes = if (rebuildFresh) emptyList() else existing.additionalNotes,
                    dossier = dossier,
                    recalls = recalls,
                    workshopSnippets = workshopSnippets
                )

                val latest = getSession(sessionId) ?: existing
                val updatedNotes = if (trimmedContext.isNotEmpty()) {
                    latest.additionalNotes + trimmedContext
                } else latest.additionalNotes
                val updated = latest.copy(
                    report = res.report,
                    interactionId = res.interactionId,
                    modelUsed = model,
                    extraAttachments = latest.extraAttachments + attachmentMetas,
                    additionalNotes = updatedNotes,
                    checkedSteps = emptySet(),
                    needsReanalyze = false
                )
                _sessions.value = sessionRepo.upsertSession(updated)
                _analysisState.value = AnalysisProgressState.Idle
            } catch (e: Exception) {
                _analysisState.value = AnalysisProgressState.Error(
                    sessionId = sessionId,
                    message = e.message ?: "Re-analysis failed."
                )
            }
        }
    }

    fun sendFollowUpQuestion(
        sessionId: String,
        question: String,
        attachmentUris: List<Uri> = emptyList()
    ) {
        val trimmed = question.trim()
        if (trimmed.isEmpty() && attachmentUris.isEmpty()) return
        val session = getSession(sessionId) ?: return
        val interactionId = session.interactionId ?: return
        val apiKey = settingsRepo.getApiKey()
        if (apiKey.isBlank()) {
            _chatError.value = "Add your Gemini API key in Settings to ask follow-up questions."
            return
        }

        _chatError.value = null
        _chatBusySessionId.value = sessionId
        _chatStatus.value = if (attachmentUris.isNotEmpty()) "Preparing attached media..." else "SonoCar Mechanic is thinking..."

        viewModelScope.launch(Dispatchers.IO) {
            try {
                val resolver = getApplication<Application>().contentResolver
                val localAttachments = attachmentUris.map { uri ->
                    val attId = UUID.randomUUID().toString()
                    val (file, displayName, isAudio) = sessionRepo.importAttachmentUri(resolver, uri, attId)
                    val meta = MediaAttachment(
                        id = attId,
                        fileName = displayName,
                        filePath = file.absolutePath,
                        mimeType = if (isAudio) "audio/mp4" else "video/mp4",
                        fileSizeBytes = file.length(),
                        addedAtMs = System.currentTimeMillis()
                    )
                    file to meta
                }

                val displayQuestion = trimmed.ifEmpty {
                    if (localAttachments.size == 1) "Shared ${localAttachments.first().second.fileName}"
                    else "Shared ${localAttachments.size} attached recordings"
                }
                val userMsg = ChatMessage(
                    id = UUID.randomUUID().toString(),
                    role = "user",
                    text = displayQuestion,
                    timestampMs = System.currentTimeMillis(),
                    attachments = localAttachments.map { it.second }
                )
                val withUser = session.copy(chatMessages = session.chatMessages + userMsg)
                _sessions.value = sessionRepo.upsertSession(withUser)

                val uploadedAttachments = mutableListOf<UploadedMediaAttachment>()
                val enrichedMetas = mutableListOf<MediaAttachment>()
                for ((idx, pair) in localAttachments.withIndex()) {
                    val (file, meta) = pair
                    _chatStatus.value = "Extracting audio FFT for ${meta.fileName}..."
                    val (clipTelemetry, acousticSummary) = analyzeFileTelemetry(file)
                    enrichedMetas += meta.copy(
                        acousticSummary = acousticSummary,
                        telemetry = clipTelemetry
                    )
                    val uploaded = geminiClient.uploadVideoAndAwaitActive(
                        videoFile = file,
                        apiKey = apiKey,
                        onStage = { stageMsg ->
                            _chatStatus.value = if (localAttachments.size > 1) {
                                "Clip ${idx + 1}/${localAttachments.size}: $stageMsg"
                            } else stageMsg
                        }
                    )
                    uploadedAttachments += UploadedMediaAttachment(
                        file = uploaded,
                        fileName = meta.fileName,
                        acousticSummary = acousticSummary
                    )
                }

                _chatStatus.value = "SonoCar Mechanic is thinking..."
                val model = session.modelUsed ?: settingsRepo.getSelectedModel()
                val wKey = VehicleKnowledgeRegistry.resolveWorkshopKey(session.vehicle)
                val coilConverted = VehicleKnowledgeRegistry.hasAbcCoilConversion(session.vehicle)
                val queryBase = trimmed.ifEmpty { session.context.zone.label }
                val queryForCharm = if (coilConverted) "$queryBase strutmasters abc delete" else queryBase
                val snippets = if (wKey.isNotEmpty()) {
                    workshopClient.searchChunks(wKey, queryForCharm, 5)
                } else emptyList()

                val res = geminiClient.askFollowUp(
                    previousInteractionId = interactionId,
                    question = trimmed,
                    apiKey = apiKey,
                    model = model,
                    attachments = uploadedAttachments,
                    workshopLibraryKey = wKey,
                    workshopSnippets = snippets
                )
                val modelMsg = ChatMessage(
                    id = UUID.randomUUID().toString(),
                    role = "model",
                    text = res.replyText,
                    timestampMs = System.currentTimeMillis()
                )
                val latest = getSession(sessionId) ?: withUser
                val patchedMessages = if (enrichedMetas.isNotEmpty()) {
                    latest.chatMessages.map { m ->
                        if (m.id == userMsg.id) m.copy(attachments = enrichedMetas) else m
                    }
                } else {
                    latest.chatMessages
                }
                _sessions.value = sessionRepo.upsertSession(
                    latest.copy(
                        interactionId = res.interactionId,
                        chatMessages = patchedMessages + modelMsg
                    )
                )
            } catch (e: Exception) {
                _chatError.value = e.message ?: "Unable to reach Gemini right now."
            } finally {
                _chatBusySessionId.value = null
                _chatStatus.value = null
            }
        }
    }

    fun deleteSession(sessionId: String) {
        _sessions.value = sessionRepo.deleteSession(sessionId)
    }

    fun upsertGarageVehicle(vehicle: VehicleProfile, setActive: Boolean = true) {
        val current = _garageVehicles.value.toMutableList()
        val normalizedId = vehicle.id.ifBlank { UUID.randomUUID().toString() }
        val updatedVehicle = vehicle.copy(id = normalizedId)
        val idx = current.indexOfFirst { it.id == normalizedId }
        if (idx >= 0) {
            current[idx] = updatedVehicle
        } else {
            current.add(0, updatedVehicle)
        }
        settingsRepo.saveGarageVehicles(current)
        _garageVehicles.value = current
        if (setActive || _activeVehicleId.value == null || current.size == 1) {
            settingsRepo.saveActiveVehicleId(normalizedId)
            _activeVehicleId.value = normalizedId
        }
        _defaultVehicle.value = settingsRepo.getActiveVehicle()
    }

    fun deleteGarageVehicle(vehicleId: String) {
        val remaining = _garageVehicles.value.filterNot { it.id == vehicleId }
        settingsRepo.saveGarageVehicles(remaining)
        _garageVehicles.value = remaining
        val currentActive = _activeVehicleId.value
        val nextActive = if (currentActive == vehicleId || remaining.none { it.id == currentActive }) {
            remaining.firstOrNull()?.id
        } else {
            currentActive
        }
        settingsRepo.saveActiveVehicleId(nextActive)
        _activeVehicleId.value = nextActive
        _defaultVehicle.value = settingsRepo.getActiveVehicle()
    }

    fun selectActiveVehicle(vehicleId: String) {
        if (_garageVehicles.value.none { it.id == vehicleId }) return
        settingsRepo.saveActiveVehicleId(vehicleId)
        _activeVehicleId.value = vehicleId
        _defaultVehicle.value = settingsRepo.getActiveVehicle()
    }

    suspend fun decodeVin(vin: String): Result<DecodedVinResult> = nhtsaClient.decodeVin(vin)

    suspend fun fetchRecalls(vehicle: VehicleProfile): List<VehicleRecall> =
        nhtsaClient.fetchRecalls(
            vin = vehicle.vin,
            make = vehicle.make,
            model = vehicle.model,
            year = vehicle.year
        )

    suspend fun fetchWorkshopKeys(): WorkshopKeysResult = workshopClient.listLibraryKeys()

    suspend fun lookupCharmManuals(
        make: String,
        year: String,
        model: String
    ): List<CharmManualMatch> = workshopClient.lookupCharmManuals(make, year, model)

    fun saveSettings(
        apiKey: String,
        model: String,
        verifyKey: Boolean
    ) {
        settingsRepo.saveApiKey(apiKey)
        settingsRepo.saveSelectedModel(model)

        _hasApiKey.value = settingsRepo.hasApiKey()
        _selectedModel.value = model

        if (!verifyKey) {
            _keyTestState.value = KeyTestState.Idle
            return
        }
        if (apiKey.isBlank()) {
            _keyTestState.value = KeyTestState.Failure("Enter a Gemini API key to test.")
            return
        }
        _keyTestState.value = KeyTestState.Testing
        viewModelScope.launch(Dispatchers.IO) {
            val result = geminiClient.testApiKey(apiKey)
            _keyTestState.value = result.fold(
                onSuccess = { KeyTestState.Success },
                onFailure = { KeyTestState.Failure(it.message ?: "Key verification failed") }
            )
        }
    }

    fun resetKeyTestState() {
        _keyTestState.value = KeyTestState.Idle
    }
}
