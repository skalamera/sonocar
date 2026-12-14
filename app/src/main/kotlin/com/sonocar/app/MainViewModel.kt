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
import com.sonocar.app.model.CaptureContext
import com.sonocar.app.model.ChatMessage
import com.sonocar.app.model.DiagnosticSession
import com.sonocar.app.model.RecordingZone
import com.sonocar.app.model.VehicleKnowledgeRegistry
import com.sonocar.app.model.VehicleProfile
import com.sonocar.app.network.CharmManualMatch
import com.sonocar.app.network.DecodedVinResult
import com.sonocar.app.network.GeminiDiagnosticClient
import com.sonocar.app.network.NhtsaClient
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
        val message: String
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
                _analysisState.value = AnalysisProgressState.Running(
                    sessionId = sessionId,
                    stepIndex = 1,
                    message = "Extracting audio track & running FFT spectrum analysis..."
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
                        message = "Isolating mechanical audio & removing road/wind noise..."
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

                val isAudioPrimary = baseSession.isAudioSession()
                _analysisState.value = AnalysisProgressState.Running(
                    sessionId = sessionId,
                    stepIndex = 2,
                    message = if (isAudioPrimary) "Uploading audio to Gemini..." else "Uploading video & audio to Gemini..."
                )

                val uploaded = geminiClient.uploadVideoAndAwaitActive(
                    videoFile = videoFile,
                    apiKey = apiKey,
                    onStage = { stageMsg ->
                        val step = if (stageMsg.contains("Processing", ignoreCase = true)) 3 else 2
                        _analysisState.value = AnalysisProgressState.Running(
                            sessionId = sessionId,
                            stepIndex = step,
                            message = stageMsg
                        )
                    }
                )

                val uploadedFilteredAudio = if (filteredFile != null && filteredFile.exists()) {
                    _analysisState.value = AnalysisProgressState.Running(
                        sessionId = sessionId,
                        stepIndex = 2,
                        message = "Uploading filtered audio track..."
                    )
                    geminiClient.uploadVideoAndAwaitActive(
                        videoFile = filteredFile,
                        apiKey = apiKey,
                        onStage = { stageMsg ->
                            val step = if (stageMsg.contains("Processing", ignoreCase = true)) 3 else 2
                            _analysisState.value = AnalysisProgressState.Running(
                                sessionId = sessionId,
                                stepIndex = step,
                                message = "Filtered audio: $stageMsg"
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
                    message = "Fetching vehicle-specific data & diagnosing with $model..."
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
                    modelUsed = model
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

    fun sendFollowUpQuestion(sessionId: String, question: String) {
        val trimmed = question.trim()
        if (trimmed.isEmpty()) return
        val session = getSession(sessionId) ?: return
        val interactionId = session.interactionId ?: return
        val apiKey = settingsRepo.getApiKey()
        if (apiKey.isBlank()) {
            _chatError.value = "Add your Gemini API key in Settings to ask follow-up questions."
            return
        }

        _chatError.value = null
        _chatBusySessionId.value = sessionId

        val userMsg = ChatMessage(
            id = UUID.randomUUID().toString(),
            role = "user",
            text = trimmed,
            timestampMs = System.currentTimeMillis()
        )
        val withUser = session.copy(chatMessages = session.chatMessages + userMsg)
        _sessions.value = sessionRepo.upsertSession(withUser)

        viewModelScope.launch(Dispatchers.IO) {
            try {
                val model = session.modelUsed ?: settingsRepo.getSelectedModel()
                val wKey = VehicleKnowledgeRegistry.resolveWorkshopKey(session.vehicle)
                val coilConverted = VehicleKnowledgeRegistry.hasAbcCoilConversion(session.vehicle)
                val queryForCharm = if (coilConverted) "$trimmed strutmasters abc delete" else trimmed
                val snippets = if (wKey.isNotEmpty()) {
                    workshopClient.searchChunks(wKey, queryForCharm, 5)
                } else emptyList()
                val res = geminiClient.askFollowUp(
                    previousInteractionId = interactionId,
                    question = trimmed,
                    apiKey = apiKey,
                    model = model,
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
                _sessions.value = sessionRepo.upsertSession(
                    latest.copy(
                        interactionId = res.interactionId,
                        chatMessages = latest.chatMessages + modelMsg
                    )
                )
            } catch (e: Exception) {
                _chatError.value = e.message ?: "Unable to reach Gemini right now."
            } finally {
                _chatBusySessionId.value = null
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
