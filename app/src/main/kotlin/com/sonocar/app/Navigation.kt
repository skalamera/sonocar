package com.sonocar.app

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation3.runtime.entryProvider
import androidx.navigation3.runtime.rememberNavBackStack
import androidx.navigation3.ui.NavDisplay
import com.sonocar.app.ui.screens.CaptureScreen
import com.sonocar.app.ui.screens.ContextSetupScreen
import com.sonocar.app.ui.screens.GarageScreen
import com.sonocar.app.ui.screens.HomeScreen
import com.sonocar.app.ui.screens.LandingRevealScreen
import com.sonocar.app.ui.screens.ReportScreen
import com.sonocar.app.ui.screens.SettingsScreen

@Composable
fun MainNavigation(
    viewModel: MainViewModel = viewModel()
) {
    val startRoute = if (viewModel.shouldShowIntroInitially) LandingRoute else HomeRoute
    val backStack = rememberNavBackStack(startRoute)

    val sessions by viewModel.sessions.collectAsStateWithLifecycle()
    val hasApiKey by viewModel.hasApiKey.collectAsStateWithLifecycle()
    val selectedModel by viewModel.selectedModel.collectAsStateWithLifecycle()
    val garageVehicles by viewModel.garageVehicles.collectAsStateWithLifecycle()
    val activeVehicleId by viewModel.activeVehicleId.collectAsStateWithLifecycle()
    val defaultVehicle by viewModel.defaultVehicle.collectAsStateWithLifecycle()
    val analysisState by viewModel.analysisState.collectAsStateWithLifecycle()
    val chatBusySessionId by viewModel.chatBusySessionId.collectAsStateWithLifecycle()
    val chatStatus by viewModel.chatStatus.collectAsStateWithLifecycle()
    val chatError by viewModel.chatError.collectAsStateWithLifecycle()
    val keyTestState by viewModel.keyTestState.collectAsStateWithLifecycle()

    NavDisplay(
        backStack = backStack,
        onBack = { backStack.removeLastOrNull() },
        entryProvider = entryProvider {
            entry<LandingRoute> {
                LandingRevealScreen(
                    onEnterApp = {
                        viewModel.markIntroEntered()
                        backStack.removeLastOrNull()
                        if (backStack.lastOrNull() != HomeRoute) {
                            backStack.add(HomeRoute)
                        }
                    }
                )
            }

            entry<HomeRoute> {
                HomeScreen(
                    sessions = sessions,
                    hasApiKey = hasApiKey,
                    defaultVehicle = defaultVehicle,
                    garageCount = garageVehicles.size,
                    onRecordClick = { backStack.add(CaptureRoute(initialAudioOnly = false)) },
                    onRecordAudioClick = { backStack.add(CaptureRoute(initialAudioOnly = true)) },
                    onImportVideo = { uri -> viewModel.importVideoUri(uri) },
                    onImportedReady = { sessionId -> backStack.add(ContextRoute(sessionId)) },
                    onSessionClick = { session ->
                        if (session.telemetry == null && session.report == null) {
                            backStack.add(ContextRoute(session.id))
                        } else {
                            backStack.add(ReportRoute(session.id))
                        }
                    },
                    onDeleteSession = { sessionId -> viewModel.deleteSession(sessionId) },
                    onGarageClick = { backStack.add(GarageRoute) },
                    onSettingsClick = { backStack.add(SettingsRoute) }
                )
            }

            entry<GarageRoute> {
                GarageScreen(
                    vehicles = garageVehicles,
                    activeVehicleId = activeVehicleId,
                    onBack = { backStack.removeLastOrNull() },
                    onSelectActive = { id -> viewModel.selectActiveVehicle(id) },
                    onSaveVehicle = { vehicle, setActive -> viewModel.upsertGarageVehicle(vehicle, setActive) },
                    onDeleteVehicle = { id -> viewModel.deleteGarageVehicle(id) },
                    onDecodeVin = { vin -> viewModel.decodeVin(vin) },
                    onFetchRecalls = { vehicle -> viewModel.fetchRecalls(vehicle) },
                    onFetchWorkshopKeys = { viewModel.fetchWorkshopKeys() },
                    onLookupCharmManuals = { make, year, model ->
                        viewModel.lookupCharmManuals(make, year, model)
                    }
                )
            }

            entry<CaptureRoute> { key ->
                CaptureScreen(
                    initialAudioOnly = key.initialAudioOnly,
                    onBack = { backStack.removeLastOrNull() },
                    onPrepareRecording = { viewModel.prepareNewRecording() },
                    onPrepareAudioRecording = { viewModel.prepareNewAudioRecording() },
                    onVideoCaptured = { sessionId, file, zone, isAudioOnly ->
                        viewModel.registerRecordedSession(sessionId, file, zone, isAudioOnly)
                        backStack.removeLastOrNull()
                        backStack.add(ContextRoute(sessionId))
                    },
                    onImportVideo = { uri -> viewModel.importVideoUri(uri) },
                    onImportedReady = { sessionId ->
                        backStack.removeLastOrNull()
                        backStack.add(ContextRoute(sessionId))
                    }
                )
            }

            entry<ContextRoute> { key ->
                val session = sessions.firstOrNull { it.id == key.sessionId }
                if (session == null) {
                    backStack.removeLastOrNull()
                } else {
                    ContextSetupScreen(
                        session = session,
                        hasApiKey = hasApiKey,
                        garageVehicles = garageVehicles,
                        onBack = { backStack.removeLastOrNull() },
                        onOpenSettings = { backStack.add(SettingsRoute) },
                        onOpenGarage = { backStack.add(GarageRoute) },
                        onStartAnalysis = { vehicle, captureContext, useAi ->
                            viewModel.startDiagnosis(
                                sessionId = session.id,
                                vehicle = vehicle,
                                context = captureContext,
                                useAi = useAi
                            )
                            backStack.removeLastOrNull()
                            backStack.add(ReportRoute(session.id))
                        }
                    )
                }
            }

            entry<ReportRoute> { key ->
                val session = sessions.firstOrNull { it.id == key.sessionId }
                if (session == null) {
                    backStack.removeLastOrNull()
                } else {
                    ReportScreen(
                        session = session,
                        hasApiKey = hasApiKey,
                        analysisState = analysisState,
                        chatBusy = chatBusySessionId == session.id,
                        chatStatusText = if (chatBusySessionId == session.id) chatStatus else null,
                        chatError = chatError,
                        onBack = {
                            viewModel.clearAnalysisError()
                            backStack.removeLastOrNull()
                        },
                        onRetryAi = { viewModel.retryAiDiagnosis(session.id) },
                        onReanalyze = { extraContext, uris ->
                            viewModel.reanalyzeSession(session.id, extraContext, uris)
                        },
                        onOpenSettings = { backStack.add(SettingsRoute) },
                        onToggleStep = { stepNum -> viewModel.toggleStepChecked(session.id, stepNum) },
                        onSendChat = { question, uris ->
                            viewModel.sendFollowUpQuestion(session.id, question, uris)
                        },
                        onRemoveAttachment = { attachmentId ->
                            viewModel.removeSupplementalAttachment(session.id, attachmentId)
                        },
                        onRemoveNote = { noteIdx ->
                            viewModel.removeSupplementalNote(session.id, noteIdx)
                        }
                    )
                }
            }

            entry<SettingsRoute> {
                SettingsScreen(
                    initialApiKey = viewModel.getCurrentApiKey(),
                    initialModel = selectedModel,
                    keyTestState = keyTestState,
                    onBack = { backStack.removeLastOrNull() },
                    onReplayIntro = { backStack.add(LandingRoute) },
                    onSaveSettings = { apiKey, model, verifyKey ->
                        viewModel.saveSettings(apiKey, model, verifyKey)
                    },
                    onResetKeyTest = { viewModel.resetKeyTestState() }
                )
            }
        }
    )
}
