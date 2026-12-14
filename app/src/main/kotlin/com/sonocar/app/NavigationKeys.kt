package com.sonocar.app

import androidx.navigation3.runtime.NavKey
import kotlinx.serialization.Serializable

@Serializable data object LandingRoute : NavKey
@Serializable data object HomeRoute : NavKey
@Serializable data object GarageRoute : NavKey
@Serializable data class CaptureRoute(val initialAudioOnly: Boolean = false) : NavKey
@Serializable data class ContextRoute(val sessionId: String) : NavKey
@Serializable data class ReportRoute(val sessionId: String) : NavKey
@Serializable data object SettingsRoute : NavKey
