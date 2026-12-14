package com.sonocar.app.ui.screens

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.FileProvider
import com.sonocar.app.report.ReportPdfGenerator
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PagerState
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.AttachFile
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Build
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.ChevronLeft
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.GraphicEq
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.RadioButtonUnchecked
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.Videocam
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.sonocar.app.AnalysisProgressState
import com.sonocar.app.model.AcousticTelemetry
import com.sonocar.app.model.DiagnosticReport
import com.sonocar.app.model.DiagnosticSession
import com.sonocar.app.model.ProbableCause
import com.sonocar.app.model.TimelineMoment
import com.sonocar.app.model.TroubleshootingStep
import com.sonocar.app.model.formatSupplementalSummary
import com.sonocar.app.model.isAudioAttachment
import com.sonocar.app.model.resolveMomentClipIndex
import com.sonocar.app.ui.components.CyanGradientButton
import com.sonocar.app.ui.components.FormattedChatText
import com.sonocar.app.ui.components.GlassCard
import com.sonocar.app.ui.components.SectionEyebrow
import com.sonocar.app.ui.components.SleekTextFieldColors
import com.sonocar.app.ui.components.SpectrumChartCanvas
import com.sonocar.app.ui.components.VideoPlayerCard
import com.sonocar.app.ui.components.WaveformTimelineCanvas
import com.sonocar.app.ui.components.formatSeconds
import com.sonocar.app.ui.theme.AmberCaution
import com.sonocar.app.ui.theme.CrimsonDanger
import com.sonocar.app.ui.theme.CyanPrimary
import com.sonocar.app.ui.theme.ElectricBlue
import com.sonocar.app.ui.theme.EmeraldSafe
import com.sonocar.app.ui.theme.GlassSurface
import com.sonocar.app.ui.theme.GlassSurfaceElevated
import com.sonocar.app.ui.theme.HairlineBorder
import com.sonocar.app.ui.theme.OnCyan
import com.sonocar.app.ui.theme.TextMuted
import com.sonocar.app.ui.theme.TextPrimary
import com.sonocar.app.ui.theme.TextSecondary
import com.sonocar.app.ui.theme.VoidBlack
import kotlin.math.roundToInt

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ReportScreen(
    session: DiagnosticSession,
    hasApiKey: Boolean,
    analysisState: AnalysisProgressState,
    chatBusy: Boolean,
    chatStatusText: String?,
    chatError: String?,
    onBack: () -> Unit,
    onRetryAi: () -> Unit,
    onReanalyze: (String, List<Uri>) -> Unit,
    onOpenSettings: () -> Unit,
    onToggleStep: (Int) -> Unit,
    onSendChat: (String, List<Uri>) -> Unit,
    onRemoveAttachment: (String) -> Unit = {},
    onRemoveNote: (Int) -> Unit = {}
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val activeRun = (analysisState as? AnalysisProgressState.Running)?.takeIf { it.sessionId == session.id }
    val thisError = (analysisState as? AnalysisProgressState.Error)?.takeIf { it.sessionId == session.id }

    var selectedTab by remember { mutableIntStateOf(0) }
    var currentPosMs by remember { mutableLongStateOf(0L) }
    var seekRequest by remember { mutableStateOf<Triple<Long, Int, Double>?>(null) }
    var isExportingPdf by remember { mutableStateOf(false) }

    Scaffold(
        containerColor = VoidBlack,
        topBar = {
            TopAppBar(
                colors = TopAppBarDefaults.topAppBarColors(containerColor = VoidBlack),
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back", tint = TextPrimary)
                    }
                },
                title = {
                    Column {
                        Text(
                            text = session.vehicle.displayName(),
                            color = TextPrimary,
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold
                        )
                        Text(
                            text = session.context.zone.label,
                            color = CyanPrimary,
                            style = MaterialTheme.typography.bodySmall
                        )
                    }
                },
                actions = {
                    if (session.report != null || session.telemetry != null) {
                        IconButton(
                            enabled = !isExportingPdf,
                            onClick = {
                                if (isExportingPdf) return@IconButton
                                isExportingPdf = true
                                scope.launch {
                                    runCatching {
                                        val pdfFile = withContext(Dispatchers.IO) {
                                            ReportPdfGenerator.generatePdf(context, session)
                                        }
                                        val uri = FileProvider.getUriForFile(
                                            context,
                                            "${context.packageName}.fileprovider",
                                            pdfFile
                                        )
                                        val subjectTitle = session.report?.headline?.takeIf { it.isNotBlank() }
                                            ?: session.vehicle.displayName()
                                        val intent = Intent(Intent.ACTION_SEND).apply {
                                            type = "application/pdf"
                                            putExtra(Intent.EXTRA_STREAM, uri)
                                            putExtra(Intent.EXTRA_SUBJECT, "SonoCar Report: $subjectTitle")
                                            putExtra(
                                                Intent.EXTRA_TEXT,
                                                "Attached: SonoCar diagnostic report PDF for ${session.vehicle.displayName()}."
                                            )
                                            clipData = ClipData.newUri(
                                                context.contentResolver,
                                                "SonoCar Diagnostic Report",
                                                uri
                                            )
                                            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                                        }
                                        val chooser = Intent.createChooser(intent, "Share SonoCar PDF Report").apply {
                                            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                                        }
                                        context.startActivity(chooser)
                                    }.onFailure { err ->
                                        Toast.makeText(
                                            context,
                                            "Could not generate PDF: ${err.message ?: "Unknown error"}",
                                            Toast.LENGTH_SHORT
                                        ).show()
                                    }
                                    isExportingPdf = false
                                }
                            },
                            modifier = Modifier
                                .size(38.dp)
                                .clip(CircleShape)
                                .background(GlassSurfaceElevated.copy(alpha = 0.75f))
                                .border(1.dp, HairlineBorder, CircleShape)
                        ) {
                            if (isExportingPdf) {
                                CircularProgressIndicator(
                                    modifier = Modifier.size(16.dp),
                                    strokeWidth = 2.dp,
                                    color = CyanPrimary
                                )
                            } else {
                                Icon(
                                    Icons.Rounded.Share,
                                    contentDescription = "Share PDF Report",
                                    tint = CyanPrimary,
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                        }
                        Spacer(Modifier.width(8.dp))
                    }
                }
            )
        }
    ) { innerPadding ->
        val audioOnly = session.isAudioSession()
        val mediaClips = remember(session, audioOnly) {
            val clips = mutableListOf(
                ReportMediaClip(
                    id = session.id,
                    index = 0,
                    label = "Original",
                    sourceBadge = if (audioOnly) "ORIGINAL · AUDIO" else "ORIGINAL · VIDEO",
                    fileName = java.io.File(session.videoFilePath).name,
                    filePath = session.videoFilePath,
                    isAudio = audioOnly,
                    telemetry = session.telemetry,
                    isRemovable = false
                )
            )
            val seenIds = mutableSetOf(session.id)
            session.extraAttachments.forEachIndexed { idx, att ->
                seenIds.add(att.id)
                val isAttAudio = att.isAudioAttachment()
                clips += ReportMediaClip(
                    id = att.id,
                    index = clips.size,
                    label = "Clip ${idx + 2}",
                    sourceBadge = if (isAttAudio) "ADDED · AUDIO" else "ADDED · VIDEO",
                    fileName = att.fileName,
                    filePath = att.filePath,
                    isAudio = isAttAudio,
                    telemetry = att.telemetry,
                    isRemovable = true
                )
            }
            var chatNum = 0
            session.chatMessages.forEach { msg ->
                msg.attachments.forEach { att ->
                    if (seenIds.add(att.id)) {
                        chatNum++
                        val isAttAudio = att.isAudioAttachment()
                        clips += ReportMediaClip(
                            id = att.id,
                            index = clips.size,
                            label = "Chat $chatNum",
                            sourceBadge = if (isAttAudio) "CHAT · AUDIO" else "CHAT · VIDEO",
                            fileName = att.fileName,
                            filePath = att.filePath,
                            isAudio = isAttAudio,
                            telemetry = att.telemetry,
                            isRemovable = true
                        )
                    }
                }
            }
            clips
        }
        val hasVideoEvidence = mediaClips.any { !it.isAudio }
        val supplementalSummary = remember(session.extraAttachments, session.additionalNotes) {
            formatSupplementalSummary(session.extraAttachments, session.additionalNotes)
        }
        val pagerState = rememberPagerState(pageCount = { mediaClips.size.coerceAtLeast(1) })
        LaunchedEffect(mediaClips.size) {
            val maxIdx = mediaClips.lastIndex.coerceAtLeast(0)
            if (pagerState.currentPage > maxIdx) {
                pagerState.scrollToPage(maxIdx)
            }
        }
        val triggerSeek: (Int, Double) -> Unit = { targetClipIdx, sec ->
            val clampedIdx = targetClipIdx.coerceIn(0, mediaClips.lastIndex)
            seekRequest = Triple(System.nanoTime(), clampedIdx, sec)
            scope.launch {
                if (pagerState.currentPage != clampedIdx) {
                    pagerState.animateScrollToPage(clampedIdx)
                }
            }
        }

        if (activeRun != null) {
            AnalysisPipelineView(
                state = activeRun,
                audioOnly = audioOnly,
                modifier = Modifier
                    .fillMaxSize()
                    .padding(innerPadding)
            )
            return@Scaffold
        }

        val tabs = if (session.report != null) {
            listOf("Diagnosis", if (hasVideoEvidence) "Audio & Video" else "Audio Analysis", "Troubleshoot", "Ask AI")
        } else {
            listOf("Acoustic Telemetry")
        }

        val safeTab = selectedTab.coerceIn(0, tabs.lastIndex)

        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            if (thisError != null) {
                item {
                    ErrorBannerCard(
                        message = thisError.message,
                        onRetry = onRetryAi
                    )
                }
            }

            session.report?.let { report ->
                item {
                    UrgencyHeaderBanner(report = report)
                }
                if (hasApiKey) {
                    item {
                        RefineDiagnosisCard(
                            session = session,
                            onReanalyze = onReanalyze,
                            onRemoveAttachment = onRemoveAttachment,
                            onRemoveNote = onRemoveNote
                        )
                    }
                    if (session.needsReanalyze) {
                        item {
                            GlassCard(accentBorder = true, cornerRadius = 18.dp, contentPadding = 14.dp) {
                                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Text(
                                        text = "Evidence removed — Re-Analyze Now",
                                        style = MaterialTheme.typography.titleSmall,
                                        fontWeight = FontWeight.Bold,
                                        color = CyanPrimary
                                    )
                                    Text(
                                        text = "Re-analyze to refresh all tabs without the removed item(s).",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = TextSecondary
                                    )
                                    CyanGradientButton(
                                        text = "Re-Analyze Now",
                                        icon = Icons.Rounded.Refresh,
                                        onClick = { onReanalyze("", emptyList()) }
                                    )
                                }
                            }
                        }
                    }
                }
            }

            if (tabs.size > 1) {
                item {
                    SegmentedPillTabs(
                        tabs = tabs,
                        selectedIndex = safeTab,
                        onSelect = { selectedTab = it }
                    )
                }
            }

            item {
                MediaClipsCarousel(
                    mediaClips = mediaClips,
                    pagerState = pagerState,
                    seekRequest = seekRequest,
                    onSelectPage = { targetIdx ->
                        scope.launch { pagerState.animateScrollToPage(targetIdx) }
                    },
                    onPositionChanged = { clipIdx, posMs ->
                        if (pagerState.currentPage == clipIdx) {
                            currentPosMs = posMs
                        }
                    },
                    onRemoveAttachment = onRemoveAttachment
                )
            }

            val timeline = session.report?.timelineMoments.orEmpty()
            if (timeline.isNotEmpty()) {
                item {
                    TimelineMomentsStrip(
                        moments = timeline,
                        clipIsAudioFlags = mediaClips.map { it.isAudio },
                        onSeek = triggerSeek
                    )
                }
            }

            val report = session.report
            if (report == null) {
                item {
                    OfflineUpgradeBanner(
                        hasApiKey = hasApiKey,
                        audioOnly = audioOnly,
                        onRunAi = onRetryAi,
                        onOpenSettings = onOpenSettings
                    )
                }
                session.telemetry?.let { telemetry ->
                    item {
                        AcousticSectionContent(
                            telemetry = telemetry,
                            telemetryLabel = null,
                            report = null,
                            currentPosMs = currentPosMs,
                            onSeekSeconds = { sec -> triggerSeek(0, sec) }
                        )
                    }
                }
            } else {
                when (safeTab) {
                    0 -> {
                        if (supplementalSummary.isNotBlank()) {
                            item {
                                SupplementalUpdatePill("Updated with $supplementalSummary")
                            }
                        }
                        if (report.probableCauses.isEmpty()) {
                            item {
                                Text("No probable causes returned.", color = TextSecondary)
                            }
                        } else {
                            items(report.probableCauses) { cause ->
                                ProbableCauseCard(
                                    cause = cause,
                                    hasVideoEvidence = hasVideoEvidence
                                )
                            }
                        }
                    }
                    1 -> {
                        item {
                            val currentClip = mediaClips.getOrNull(pagerState.currentPage) ?: mediaClips.firstOrNull()
                            val telemetry = currentClip?.telemetry ?: session.telemetry
                            val telemetryClipIdx = if (currentClip?.telemetry != null) pagerState.currentPage else 0
                            val telemetryLabel = if (mediaClips.size > 1) {
                                if (currentClip?.telemetry != null) {
                                    "Acoustic Telemetry · ${currentClip.label} (${currentClip.fileName})"
                                } else {
                                    "Acoustic Telemetry · Original (${mediaClips.firstOrNull()?.fileName.orEmpty()})"
                                }
                            } else null
                            if (telemetry != null) {
                                AcousticSectionContent(
                                    telemetry = telemetry,
                                    telemetryLabel = telemetryLabel,
                                    report = report,
                                    currentPosMs = if (telemetryClipIdx == pagerState.currentPage) currentPosMs else 0L,
                                    onSeekSeconds = { sec -> triggerSeek(telemetryClipIdx, sec) }
                                )
                            } else {
                                AiAudioVisualOnlyCard(report = report)
                            }
                        }
                    }
                    2 -> {
                        if (report.troubleshootingSteps.isEmpty()) {
                            item {
                                Text("No troubleshooting steps provided.", color = TextSecondary)
                            }
                        } else {
                            items(report.troubleshootingSteps, key = { it.stepNumber }) { step ->
                                TroubleshootingStepCard(
                                    step = step,
                                    checked = session.checkedSteps.contains(step.stepNumber),
                                    onToggle = { onToggleStep(step.stepNumber) }
                                )
                            }
                        }
                    }
                    3 -> {
                        item {
                            AskMechanicSection(
                                session = session,
                                hasVideoEvidence = hasVideoEvidence,
                                totalClipCount = mediaClips.size,
                                supplementalSummary = supplementalSummary,
                                chatBusy = chatBusy,
                                chatStatusText = chatStatusText,
                                chatError = chatError,
                                hasApiKey = hasApiKey,
                                onSendChat = onSendChat,
                                onOpenSettings = onOpenSettings
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SegmentedPillTabs(
    tabs: List<String>,
    selectedIndex: Int,
    onSelect: (Int) -> Unit
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(GlassSurface)
            .border(1.dp, HairlineBorder, RoundedCornerShape(16.dp))
            .padding(4.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        tabs.forEachIndexed { idx, title ->
            val selected = idx == selectedIndex
            Box(
                modifier = Modifier
                    .weight(1f)
                    .clip(RoundedCornerShape(12.dp))
                    .background(
                        if (selected) Brush.horizontalGradient(listOf(CyanPrimary, ElectricBlue))
                        else Brush.horizontalGradient(listOf(Color.Transparent, Color.Transparent))
                    )
                    .clickable { onSelect(idx) }
                    .padding(vertical = 9.dp, horizontal = 4.dp),
                contentAlignment = Alignment.Center
            ) {
                Text(
                    text = title,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                    color = if (selected) OnCyan else TextSecondary
                )
            }
        }
    }
}

@Composable
private fun AnalysisPipelineView(
    state: AnalysisProgressState.Running,
    audioOnly: Boolean,
    modifier: Modifier = Modifier
) {
    val mode = state.mode.ifBlank { if (audioOnly) "audio" else "video" }
    val title = when (mode) {
        "reanalyze_video", "reanalyze_audio", "reanalyze_context" -> "Refining Diagnosis"
        "audio" -> "Analyzing Audio Recording"
        else -> "Analyzing Vehicle Clip"
    }
    val stages = when (mode) {
        "reanalyze_context" -> listOf(
            1 to "Preparing vehicle context & service manuals",
            4 to "Refining diagnosis & repair steps"
        )
        "reanalyze_video" -> listOf(
            1 to "Extracting audio track & FFT spectrum",
            2 to "Uploading additional video & audio to Gemini",
            3 to "Processing video frames & audio",
            4 to "Refining diagnosis & repair steps"
        )
        "reanalyze_audio" -> listOf(
            1 to "Decoding audio & computing FFT spectrum",
            2 to "Uploading additional audio to Gemini",
            3 to "Processing audio track",
            4 to "Refining diagnosis & repair steps"
        )
        "audio" -> listOf(
            1 to "Decoding audio & computing FFT spectrum",
            2 to "Uploading audio to Gemini",
            3 to "Processing audio track",
            4 to "Pinpointing car noise & repair steps"
        )
        else -> listOf(
            1 to "Extracting audio track & FFT spectrum",
            2 to "Uploading video & audio to Gemini",
            3 to "Processing video frames & audio",
            4 to "Pinpointing car noise & repair steps"
        )
    }
    Box(
        modifier = modifier.padding(24.dp),
        contentAlignment = Alignment.Center
    ) {
        GlassCard(
            cornerRadius = 24.dp,
            accentBorder = true,
            contentPadding = 22.dp
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(30.dp),
                        color = CyanPrimary,
                        strokeWidth = 3.dp
                    )
                    Spacer(Modifier.width(14.dp))
                    Column {
                        Text(
                            text = title,
                            style = MaterialTheme.typography.titleLarge,
                            fontWeight = FontWeight.Bold,
                            color = TextPrimary
                        )
                        Text(
                            text = state.message,
                            style = MaterialTheme.typography.bodySmall,
                            color = CyanPrimary
                        )
                    }
                }

                stages.forEach { (idx, label) ->
                    val done = state.stepIndex > idx
                    val active = state.stepIndex == idx
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(
                            imageVector = if (done) Icons.Rounded.CheckCircle else Icons.Rounded.RadioButtonUnchecked,
                            contentDescription = null,
                            tint = when {
                                done -> EmeraldSafe
                                active -> CyanPrimary
                                else -> TextMuted
                            },
                            modifier = Modifier.size(20.dp)
                        )
                        Spacer(Modifier.width(10.dp))
                        Text(
                            text = label,
                            style = MaterialTheme.typography.bodyMedium,
                            color = if (done || active) TextPrimary else TextMuted,
                            fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun ErrorBannerCard(
    message: String,
    onRetry: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(CrimsonDanger.copy(alpha = 0.14f))
            .border(1.dp, CrimsonDanger.copy(alpha = 0.5f), RoundedCornerShape(16.dp))
            .padding(14.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Rounded.ErrorOutline, contentDescription = null, tint = CrimsonDanger)
            Spacer(Modifier.width(8.dp))
            Text("AI Diagnosis Interrupted", color = CrimsonDanger, fontWeight = FontWeight.Bold)
        }
        Spacer(Modifier.height(6.dp))
        Text(message, color = TextPrimary, style = MaterialTheme.typography.bodySmall)
        Spacer(Modifier.height(10.dp))
        OutlinedButton(
            onClick = onRetry,
            shape = RoundedCornerShape(12.dp),
            border = androidx.compose.foundation.BorderStroke(1.dp, CrimsonDanger)
        ) {
            Icon(Icons.Rounded.Refresh, contentDescription = null, tint = TextPrimary)
            Spacer(Modifier.width(6.dp))
            Text("Retry AI Diagnosis", color = TextPrimary)
        }
    }
}

@Composable
private fun OfflineUpgradeBanner(
    hasApiKey: Boolean,
    audioOnly: Boolean,
    onRunAi: () -> Unit,
    onOpenSettings: () -> Unit
) {
    GlassCard(accentBorder = true) {
        SectionEyebrow("ACOUSTIC-ONLY MODE")
        Spacer(Modifier.height(8.dp))
        Text(
            text = if (hasApiKey) {
                if (audioOnly) "Run Gemini AI diagnosis to inspect this audio recording alongside its FFT spectrum and pinpoint the failing component."
                else "Run Gemini AI diagnosis to inspect video frames alongside this audio spectrum and pinpoint the failing component."
            } else {
                "Add a Gemini API key in Settings for a mechanic-level AI diagnosis."
            },
            style = MaterialTheme.typography.bodySmall,
            color = TextPrimary
        )
        Spacer(Modifier.height(12.dp))
        CyanGradientButton(
            text = if (hasApiKey) "Run AI Video + Audio Diagnosis" else "Add Gemini API Key",
            icon = Icons.Rounded.AutoAwesome,
            onClick = if (hasApiKey) onRunAi else onOpenSettings
        )
    }
}

private data class ReportMediaClip(
    val id: String,
    val index: Int,
    val label: String,
    val sourceBadge: String,
    val fileName: String,
    val filePath: String,
    val isAudio: Boolean,
    val telemetry: AcousticTelemetry?,
    val isRemovable: Boolean = false
)

@Composable
private fun SupplementalUpdatePill(text: String) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(CyanPrimary.copy(alpha = 0.1f))
            .border(1.dp, CyanPrimary.copy(alpha = 0.35f), RoundedCornerShape(14.dp))
            .padding(horizontal = 12.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Icon(Icons.Rounded.AutoAwesome, contentDescription = null, tint = CyanPrimary, modifier = Modifier.size(15.dp))
        Spacer(Modifier.width(8.dp))
        Text(
            text = text,
            style = MaterialTheme.typography.labelMedium,
            color = CyanPrimary,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
private fun MediaClipsCarousel(
    mediaClips: List<ReportMediaClip>,
    pagerState: PagerState,
    seekRequest: Triple<Long, Int, Double>?,
    onSelectPage: (Int) -> Unit,
    onPositionChanged: (Int, Long) -> Unit,
    onRemoveAttachment: (String) -> Unit
) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (mediaClips.size > 1) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Row(
                    modifier = Modifier
                        .weight(1f)
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    mediaClips.forEachIndexed { idx, clip ->
                        val selected = idx == pagerState.currentPage
                        Row(
                            modifier = Modifier
                                .clip(RoundedCornerShape(999.dp))
                                .background(if (selected) CyanPrimary.copy(alpha = 0.16f) else GlassSurface)
                                .border(
                                    1.dp,
                                    if (selected) CyanPrimary else HairlineBorder,
                                    RoundedCornerShape(999.dp)
                                )
                                .clickable { onSelectPage(idx) }
                                .padding(horizontal = 10.dp, vertical = 5.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(
                                imageVector = if (clip.isAudio) Icons.Rounded.Mic else Icons.Rounded.Videocam,
                                contentDescription = null,
                                tint = if (selected) CyanPrimary else TextSecondary,
                                modifier = Modifier.size(13.dp)
                            )
                            Spacer(Modifier.width(4.dp))
                            Text(
                                text = clip.label,
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = FontWeight.SemiBold,
                                color = if (selected) CyanPrimary else TextSecondary
                            )
                        }
                    }
                }
                Spacer(Modifier.width(6.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    IconButton(
                        enabled = pagerState.currentPage > 0,
                        onClick = { onSelectPage((pagerState.currentPage - 1).coerceAtLeast(0)) },
                        modifier = Modifier
                            .size(28.dp)
                            .clip(CircleShape)
                            .background(GlassSurface)
                            .border(1.dp, HairlineBorder, CircleShape)
                    ) {
                        Icon(
                            Icons.Rounded.ChevronLeft,
                            contentDescription = "Previous recording",
                            tint = if (pagerState.currentPage > 0) TextPrimary else TextMuted,
                            modifier = Modifier.size(16.dp)
                        )
                    }
                    IconButton(
                        enabled = pagerState.currentPage < mediaClips.lastIndex,
                        onClick = { onSelectPage((pagerState.currentPage + 1).coerceAtMost(mediaClips.lastIndex)) },
                        modifier = Modifier
                            .size(28.dp)
                            .clip(CircleShape)
                            .background(GlassSurface)
                            .border(1.dp, HairlineBorder, CircleShape)
                    ) {
                        Icon(
                            Icons.Rounded.ChevronRight,
                            contentDescription = "Next recording",
                            tint = if (pagerState.currentPage < mediaClips.lastIndex) TextPrimary else TextMuted,
                            modifier = Modifier.size(16.dp)
                        )
                    }
                }
            }
        }

        HorizontalPager(
            state = pagerState,
            modifier = Modifier.fillMaxWidth()
        ) { pageIdx ->
            val clip = mediaClips[pageIdx]
            val pageSeek = seekRequest?.takeIf { it.second == pageIdx }?.let { it.first to it.third }
            val counterSuffix = if (mediaClips.size > 1) " (${pageIdx + 1}/${mediaClips.size})" else ""
            VideoPlayerCard(
                videoPath = clip.filePath,
                seekRequest = pageSeek,
                onPositionChanged = { posMs -> onPositionChanged(pageIdx, posMs) },
                isAudioOnly = clip.isAudio,
                isActive = pagerState.currentPage == pageIdx,
                badgeLabel = "${clip.sourceBadge}$counterSuffix",
                displayFileName = clip.fileName,
                onDelete = if (clip.isRemovable) {
                    { onRemoveAttachment(clip.id) }
                } else null
            )
        }

        if (mediaClips.size > 1) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically
            ) {
                mediaClips.forEachIndexed { idx, _ ->
                    val active = idx == pagerState.currentPage
                    Box(
                        modifier = Modifier
                            .padding(horizontal = 3.dp)
                            .height(5.dp)
                            .width(if (active) 18.dp else 6.dp)
                            .clip(CircleShape)
                            .background(if (active) CyanPrimary else HairlineBorder)
                            .clickable { onSelectPage(idx) }
                    )
                }
            }
        }
    }
}

@Composable
private fun TimelineMomentsStrip(
    moments: List<TimelineMoment>,
    clipIsAudioFlags: List<Boolean>,
    onSeek: (Int, Double) -> Unit
) {
    val totalClipCount = clipIsAudioFlags.size
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        SectionEyebrow("KEY MOMENTS · TAP TO JUMP")
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            moments.forEach { moment ->
                val targetClip = resolveMomentClipIndex(moment.clipIndex, moment.modality, clipIsAudioFlags)
                val prefix = if (totalClipCount > 1) "C${targetClip + 1} · " else ""
                Row(
                    modifier = Modifier
                        .clip(RoundedCornerShape(20.dp))
                        .background(GlassSurfaceElevated)
                        .border(1.dp, CyanPrimary.copy(alpha = 0.45f), RoundedCornerShape(20.dp))
                        .clickable { onSeek(targetClip, moment.timestampSec) }
                        .padding(horizontal = 12.dp, vertical = 7.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        imageVector = Icons.Rounded.PlayArrow,
                        contentDescription = null,
                        tint = CyanPrimary,
                        modifier = Modifier.size(16.dp)
                    )
                    Spacer(Modifier.width(4.dp))
                    Text(
                        text = "$prefix${formatSeconds(moment.timestampSec)} · ${moment.label}",
                        style = MaterialTheme.typography.labelMedium,
                        color = TextPrimary,
                        fontWeight = FontWeight.SemiBold
                    )
                }
            }
        }
    }
}

@Composable
private fun UrgencyHeaderBanner(report: DiagnosticReport) {
    val uColor = urgencyColor(report.urgencyLevel)
    GlassCard(
        cornerRadius = 20.dp,
        contentPadding = 16.dp,
        modifier = Modifier.border(1.dp, uColor.copy(alpha = 0.45f), RoundedCornerShape(20.dp))
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            UrgencyDotPill(report.urgencyLevel)
            if (report.pinpointedSourceArea.isNotBlank()) {
                Text(
                    text = report.pinpointedSourceArea,
                    style = MaterialTheme.typography.labelMedium,
                    color = CyanPrimary,
                    fontWeight = FontWeight.SemiBold
                )
            }
        }
        Spacer(Modifier.height(10.dp))
        Text(
            text = report.headline,
            style = MaterialTheme.typography.titleLarge,
            fontWeight = FontWeight.Bold,
            color = TextPrimary
        )
        if (report.driveabilityVerdict.isNotBlank()) {
            Spacer(Modifier.height(6.dp))
            Text(
                text = report.driveabilityVerdict,
                style = MaterialTheme.typography.bodyMedium,
                color = TextSecondary
            )
        }
    }
}

@Composable
private fun ProbableCauseCard(
    cause: ProbableCause,
    hasVideoEvidence: Boolean
) {
    val pct = cause.likelihoodPercent.coerceIn(0, 100)
    GlassCard(cornerRadius = 18.dp, contentPadding = 16.dp) {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = cause.system.uppercase(),
                        style = MaterialTheme.typography.labelSmall,
                        color = CyanPrimary,
                        fontWeight = FontWeight.Bold
                    )
                    Spacer(Modifier.height(2.dp))
                    Text(
                        text = cause.name,
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                        color = TextPrimary
                    )
                }
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(10.dp))
                        .background(CyanPrimary.copy(alpha = 0.14f))
                        .border(1.dp, CyanPrimary.copy(alpha = 0.35f), RoundedCornerShape(10.dp))
                        .padding(horizontal = 10.dp, vertical = 5.dp)
                ) {
                    Text(
                        text = "$pct%",
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.Bold,
                        color = CyanPrimary
                    )
                }
            }

            // Sleek gradient likelihood bar
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(6.dp)
                    .clip(RoundedCornerShape(3.dp))
                    .background(GlassSurfaceElevated)
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth(pct / 100f)
                        .height(6.dp)
                        .clip(RoundedCornerShape(3.dp))
                        .background(Brush.horizontalGradient(listOf(CyanPrimary, ElectricBlue)))
                )
            }

            Text(
                text = cause.explanation,
                style = MaterialTheme.typography.bodyMedium,
                color = TextPrimary
            )

            if (cause.audioEvidence.isNotBlank()) {
                EvidenceLine(label = "Audio Evidence", text = cause.audioEvidence, accent = CyanPrimary)
            }
            if (hasVideoEvidence && cause.visualEvidence.isNotBlank() && !cause.visualEvidence.startsWith("N/A", ignoreCase = true)) {
                EvidenceLine(label = "Video Evidence", text = cause.visualEvidence, accent = ElectricBlue)
            }

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(GlassSurfaceElevated.copy(alpha = 0.7f))
                    .border(1.dp, HairlineBorder, RoundedCornerShape(12.dp))
                    .padding(horizontal = 12.dp, vertical = 9.dp),
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                CostStat("DIY Parts", cause.diyCostRange.ifBlank { "Varies" })
                CostStat("Shop Est.", cause.shopCostRange.ifBlank { "Varies" })
                CostStat("Difficulty", cause.difficulty.ifBlank { "Moderate" })
            }
        }
    }
}

@Composable
private fun EvidenceLine(label: String, text: String, accent: Color) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(GlassSurfaceElevated.copy(alpha = 0.55f))
            .border(1.dp, HairlineBorder, RoundedCornerShape(12.dp))
            .padding(10.dp)
    ) {
        Text(
            text = label.uppercase(),
            style = MaterialTheme.typography.labelSmall,
            color = accent,
            fontWeight = FontWeight.Bold
        )
        Spacer(Modifier.height(3.dp))
        Text(
            text = text,
            style = MaterialTheme.typography.bodySmall,
            color = TextSecondary
        )
    }
}

@Composable
private fun CostStat(title: String, value: String) {
    Column {
        Text(title, style = MaterialTheme.typography.bodySmall, color = TextMuted)
        Text(value, style = MaterialTheme.typography.labelMedium, color = TextPrimary, fontWeight = FontWeight.SemiBold)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AcousticSectionContent(
    telemetry: AcousticTelemetry,
    telemetryLabel: String?,
    report: DiagnosticReport?,
    currentPosMs: Long,
    onSeekSeconds: (Double) -> Unit
) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (!telemetryLabel.isNullOrBlank()) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(GlassSurface)
                    .border(1.dp, HairlineBorder, RoundedCornerShape(12.dp))
                    .padding(horizontal = 12.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(Icons.Rounded.GraphicEq, contentDescription = null, tint = CyanPrimary, modifier = Modifier.size(15.dp))
                Spacer(Modifier.width(8.dp))
                Text(
                    text = telemetryLabel,
                    style = MaterialTheme.typography.labelSmall,
                    color = TextSecondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
        if (telemetry.windFilterApplied || telemetry.windClippingDetected) {
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                if (telemetry.windFilterApplied) {
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(999.dp))
                            .background(CyanPrimary.copy(alpha = 0.14f))
                            .border(1.dp, CyanPrimary.copy(alpha = 0.45f), RoundedCornerShape(999.dp))
                            .padding(horizontal = 10.dp, vertical = 5.dp)
                    ) {
                        Text(
                            text = "Road / Wind Filter Applied",
                            style = MaterialTheme.typography.labelSmall,
                            fontWeight = FontWeight.Bold,
                            color = CyanPrimary
                        )
                    }
                }
                if (telemetry.windClippingDetected) {
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(999.dp))
                            .background(AmberCaution.copy(alpha = 0.14f))
                            .border(1.dp, AmberCaution.copy(alpha = 0.45f), RoundedCornerShape(999.dp))
                            .padding(horizontal = 10.dp, vertical = 5.dp)
                    ) {
                        Text(
                            text = "Wind Clipping Detected",
                            style = MaterialTheme.typography.labelSmall,
                            fontWeight = FontWeight.Bold,
                            color = AmberCaution
                        )
                    }
                }
            }
        }
        WaveformTimelineCanvas(
            envelope = telemetry.waveformEnvelope,
            peakEvents = telemetry.peakEvents,
            durationMs = telemetry.durationMs,
            currentPositionMs = currentPosMs,
            onSeekSeconds = onSeekSeconds
        )

        SpectrumChartCanvas(
            bands = telemetry.spectrumBands,
            dominantFreqHz = telemetry.dominantFrequencyHz,
            lowRatio = telemetry.lowBandRatio,
            midRatio = telemetry.midBandRatio,
            highRatio = telemetry.highBandRatio
        )

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            MetricTile(
                label = "Dominant Pitch",
                value = "${telemetry.dominantFrequencyHz.roundToInt()} Hz",
                sub = telemetry.secondaryPeakHz?.let { "2nd: ${it.roundToInt()} Hz" }
                    ?: "Centroid: ${telemetry.spectralCentroidHz.roundToInt()} Hz",
                modifier = Modifier.weight(1f)
            )
            MetricTile(
                label = "Cadence",
                value = if (telemetry.isRhythmic && telemetry.estimatedPulseHz != null) {
                    "${telemetry.estimatedPulseHz} Hz"
                } else {
                    "Continuous"
                },
                sub = if (telemetry.isRhythmic && telemetry.estimatedBpm != null) {
                    "~${telemetry.estimatedBpm.roundToInt()} pulses/min"
                } else {
                    "Peak ${telemetry.peakDbFs.roundToInt()} dBFS"
                },
                modifier = Modifier.weight(1f)
            )
        }

        if (report != null) {
            AiAudioVisualOnlyCard(report = report)
        } else if (telemetry.localAcousticHints.isNotEmpty()) {
            GlassCard {
                SectionEyebrow("ON-DEVICE ACOUSTIC OBSERVATIONS")
                Spacer(Modifier.height(8.dp))
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    telemetry.localAcousticHints.forEach { hint ->
                        Text("• $hint", style = MaterialTheme.typography.bodySmall, color = TextPrimary)
                    }
                }
            }
        }
    }
}

@Composable
private fun MetricTile(
    label: String,
    value: String,
    sub: String,
    modifier: Modifier = Modifier
) {
    GlassCard(
        modifier = modifier,
        cornerRadius = 16.dp,
        contentPadding = 12.dp
    ) {
        Text(label, style = MaterialTheme.typography.bodySmall, color = TextMuted)
        Spacer(Modifier.height(3.dp))
        Text(value, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, color = TextPrimary)
        Spacer(Modifier.height(2.dp))
        Text(sub, style = MaterialTheme.typography.labelMedium, color = CyanPrimary)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AiAudioVisualOnlyCard(report: DiagnosticReport) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        GlassCard {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.GraphicEq, contentDescription = null, tint = CyanPrimary, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text("AI AUDIO ANALYSIS", style = MaterialTheme.typography.labelSmall, color = CyanPrimary, fontWeight = FontWeight.Bold)
            }
            Spacer(Modifier.height(8.dp))
            Text(report.audioSummary, style = MaterialTheme.typography.bodyMedium, color = TextPrimary)
            if (report.audioCharacteristics.isNotEmpty()) {
                Spacer(Modifier.height(10.dp))
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    report.audioCharacteristics.forEach { tag ->
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(GlassSurfaceElevated)
                                .border(1.dp, HairlineBorder, RoundedCornerShape(8.dp))
                                .padding(horizontal = 9.dp, vertical = 4.dp)
                        ) {
                            Text(tag, style = MaterialTheme.typography.bodySmall, color = TextSecondary)
                        }
                    }
                }
            }
        }

        GlassCard {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.Videocam, contentDescription = null, tint = ElectricBlue, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text("AI VIDEO FRAME INSPECTION", style = MaterialTheme.typography.labelSmall, color = ElectricBlue, fontWeight = FontWeight.Bold)
            }
            Spacer(Modifier.height(8.dp))
            Text(report.visualSummary, style = MaterialTheme.typography.bodyMedium, color = TextPrimary)
            if (report.visualObservations.isNotEmpty()) {
                Spacer(Modifier.height(8.dp))
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    report.visualObservations.forEach { obs ->
                        Text("• $obs", style = MaterialTheme.typography.bodySmall, color = TextSecondary)
                    }
                }
            }
        }

        if (report.followUpRecordingTips.isNotEmpty()) {
            GlassCard {
                SectionEyebrow("NEXT CLIP TO FILM FOR MORE CERTAINTY")
                Spacer(Modifier.height(8.dp))
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    report.followUpRecordingTips.forEach { tip ->
                        Text("• $tip", style = MaterialTheme.typography.bodySmall, color = TextSecondary)
                    }
                }
            }
        }
    }
}

@Composable
private fun TroubleshootingStepCard(
    step: TroubleshootingStep,
    checked: Boolean,
    onToggle: () -> Unit
) {
    GlassCard(
        modifier = Modifier
            .clickable { onToggle() }
            .then(
                if (checked) Modifier.border(1.dp, EmeraldSafe.copy(alpha = 0.55f), RoundedCornerShape(20.dp))
                else Modifier
            ),
        cornerRadius = 18.dp,
        contentPadding = 14.dp
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(
                    checked = checked,
                    onCheckedChange = { onToggle() },
                    colors = CheckboxDefaults.colors(
                        checkedColor = EmeraldSafe,
                        uncheckedColor = TextMuted
                    )
                )
                Spacer(Modifier.width(4.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "STEP ${step.stepNumber}",
                        style = MaterialTheme.typography.labelSmall,
                        color = if (checked) EmeraldSafe else CyanPrimary,
                        fontWeight = FontWeight.Bold
                    )
                    Text(
                        text = step.title,
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                        color = TextPrimary
                    )
                }
            }

            Text(step.instructions, style = MaterialTheme.typography.bodyMedium, color = TextPrimary)

            if (step.safetyNote.isNotBlank()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(AmberCaution.copy(alpha = 0.12f))
                        .border(1.dp, AmberCaution.copy(alpha = 0.35f), RoundedCornerShape(12.dp))
                        .padding(10.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(Icons.Rounded.WarningAmber, contentDescription = null, tint = AmberCaution, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text(step.safetyNote, style = MaterialTheme.typography.bodySmall, color = AmberCaution)
                }
            }

            if (step.ifConfirmed.isNotBlank()) {
                EvidenceLine(label = "If Confirmed", text = step.ifConfirmed, accent = EmeraldSafe)
            }
            if (step.ifRuledOut.isNotBlank()) {
                EvidenceLine(label = "If Ruled Out", text = step.ifRuledOut, accent = CyanPrimary)
            }
        }
    }
}

private fun resolveUriDisplayName(context: Context, uri: Uri): String {
    var name = ""
    runCatching {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) {
                val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (idx >= 0) name = cursor.getString(idx).orEmpty()
            }
        }
    }
    return name.ifBlank { uri.lastPathSegment ?: "media clip" }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun RefineDiagnosisCard(
    session: DiagnosticSession,
    onReanalyze: (String, List<Uri>) -> Unit,
    onRemoveAttachment: (String) -> Unit,
    onRemoveNote: (Int) -> Unit
) {
    val context = LocalContext.current
    var expanded by remember { mutableStateOf(false) }
    var extraNotes by remember { mutableStateOf("") }
    var queuedUris by remember { mutableStateOf<List<Pair<Uri, String>>>(emptyList()) }

    val mediaPicker = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenMultipleDocuments()
    ) { uris ->
        if (uris.isNotEmpty()) {
            val mapped = uris.map { u -> u to resolveUriDisplayName(context, u) }
            queuedUris = queuedUris + mapped
        }
    }

    val summaryText = remember(session.extraAttachments, session.additionalNotes) {
        formatSupplementalSummary(session.extraAttachments, session.additionalNotes)
    }

    GlassCard(cornerRadius = 18.dp, contentPadding = 14.dp) {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { expanded = !expanded },
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    modifier = Modifier.weight(1f),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Box(
                        modifier = Modifier
                            .size(30.dp)
                            .clip(RoundedCornerShape(9.dp))
                            .background(CyanPrimary.copy(alpha = 0.14f))
                            .border(1.dp, CyanPrimary.copy(alpha = 0.35f), RoundedCornerShape(9.dp)),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(Icons.Rounded.Add, contentDescription = null, tint = CyanPrimary, modifier = Modifier.size(17.dp))
                    }
                    Spacer(Modifier.width(10.dp))
                    Column {
                        Text(
                            text = "Add Video, Audio, or Context & Re-Analyze",
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.Bold,
                            color = TextPrimary
                        )
                        Text(
                            text = if (summaryText.isNotEmpty()) "$summaryText · Tap to add or remove"
                            else "Attach another angle, cold-start audio, or test results",
                            style = MaterialTheme.typography.bodySmall,
                            color = TextSecondary
                        )
                    }
                }
                Icon(
                    imageVector = if (expanded) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                    contentDescription = null,
                    tint = TextSecondary
                )
            }

            if (expanded) {
                if (session.extraAttachments.isNotEmpty()) {
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        session.extraAttachments.forEach { att ->
                            Row(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(999.dp))
                                    .background(GlassSurfaceElevated)
                                    .border(1.dp, HairlineBorder, RoundedCornerShape(999.dp))
                                    .padding(horizontal = 9.dp, vertical = 4.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = if (att.isAudioAttachment()) Icons.Rounded.Mic else Icons.Rounded.Videocam,
                                    contentDescription = null,
                                    tint = CyanPrimary,
                                    modifier = Modifier.size(13.dp)
                                )
                                Spacer(Modifier.width(4.dp))
                                Text(
                                    text = att.fileName,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = TextSecondary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Spacer(Modifier.width(5.dp))
                                Icon(
                                    imageVector = Icons.Rounded.Close,
                                    contentDescription = "Remove ${att.fileName}",
                                    tint = TextMuted,
                                    modifier = Modifier
                                        .size(13.dp)
                                        .clickable { onRemoveAttachment(att.id) }
                                )
                            }
                        }
                    }
                }

                if (session.additionalNotes.isNotEmpty()) {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        session.additionalNotes.forEachIndexed { idx, note ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(GlassSurfaceElevated.copy(alpha = 0.6f))
                                    .border(1.dp, HairlineBorder, RoundedCornerShape(10.dp))
                                    .padding(horizontal = 10.dp, vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = "Note ${idx + 1}: $note",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = TextSecondary,
                                    modifier = Modifier.weight(1f)
                                )
                                Spacer(Modifier.width(8.dp))
                                Icon(
                                    imageVector = Icons.Rounded.Close,
                                    contentDescription = "Remove note ${idx + 1}",
                                    tint = TextMuted,
                                    modifier = Modifier
                                        .size(15.dp)
                                        .clickable { onRemoveNote(idx) }
                                )
                            }
                        }
                    }
                }

                OutlinedTextField(
                    value = extraNotes,
                    onValueChange = { extraNotes = it },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    label = { Text("Additional observations or test results") },
                    minLines = 2,
                    maxLines = 4,
                    colors = SleekTextFieldColors()
                )

                OutlinedButton(
                    onClick = { mediaPicker.launch(arrayOf("video/*", "audio/*")) },
                    shape = RoundedCornerShape(12.dp),
                    border = androidx.compose.foundation.BorderStroke(1.dp, CyanPrimary.copy(alpha = 0.5f))
                ) {
                    Icon(Icons.Rounded.AttachFile, contentDescription = null, tint = CyanPrimary, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Add Video or Audio Files", color = CyanPrimary, style = MaterialTheme.typography.labelLarge)
                }

                if (queuedUris.isNotEmpty()) {
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        queuedUris.forEachIndexed { idx, (_, label) ->
                            Row(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(999.dp))
                                    .background(CyanPrimary.copy(alpha = 0.14f))
                                    .border(1.dp, CyanPrimary.copy(alpha = 0.45f), RoundedCornerShape(999.dp))
                                    .padding(horizontal = 10.dp, vertical = 5.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = label,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = TextPrimary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Spacer(Modifier.width(6.dp))
                                Icon(
                                    imageVector = Icons.Rounded.Close,
                                    contentDescription = "Remove",
                                    tint = TextSecondary,
                                    modifier = Modifier
                                        .size(14.dp)
                                        .clickable {
                                            queuedUris = queuedUris.filterIndexed { i, _ -> i != idx }
                                        }
                                )
                            }
                        }
                    }
                }

                val canSubmit = extraNotes.isNotBlank() || queuedUris.isNotEmpty() || session.needsReanalyze
                CyanGradientButton(
                    text = if (session.needsReanalyze && extraNotes.isBlank() && queuedUris.isEmpty()) {
                        "Re-Analyze with Updated Evidence"
                    } else {
                        "Re-Analyze with New Evidence"
                    },
                    icon = Icons.Rounded.AutoAwesome,
                    enabled = canSubmit,
                    onClick = {
                        val notesToSend = extraNotes.trim()
                        val urisToSend = queuedUris.map { it.first }
                        extraNotes = ""
                        queuedUris = emptyList()
                        expanded = false
                        onReanalyze(notesToSend, urisToSend)
                    }
                )
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AskMechanicSection(
    session: DiagnosticSession,
    hasVideoEvidence: Boolean,
    totalClipCount: Int,
    supplementalSummary: String,
    chatBusy: Boolean,
    chatStatusText: String?,
    chatError: String?,
    hasApiKey: Boolean,
    onSendChat: (String, List<Uri>) -> Unit,
    onOpenSettings: () -> Unit
) {
    val context = LocalContext.current
    var draft by remember { mutableStateOf("") }
    var pendingAttachments by remember { mutableStateOf<List<Pair<Uri, String>>>(emptyList()) }
    val chatPicker = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenMultipleDocuments()
    ) { uris ->
        if (uris.isNotEmpty()) {
            val mapped = uris.map { u -> u to resolveUriDisplayName(context, u) }
            pendingAttachments = pendingAttachments + mapped
        }
    }
    val quickPrompts = listOf(
        "Can I drive this safely for a few days?",
        "What tools do I need to check this myself?",
        "What happens if I ignore this noise?"
    )

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (!hasApiKey || session.interactionId.isNullOrBlank()) {
            GlassCard {
                Text(
                    text = if (!hasApiKey) "Add a Gemini API key in Settings to chat with the AI mechanic."
                    else "Follow-up chat requires an AI diagnosis session.",
                    color = TextSecondary,
                    style = MaterialTheme.typography.bodySmall
                )
                if (!hasApiKey) {
                    Spacer(Modifier.height(10.dp))
                    OutlinedButton(
                        onClick = onOpenSettings,
                        shape = RoundedCornerShape(12.dp),
                        border = androidx.compose.foundation.BorderStroke(1.dp, CyanPrimary)
                    ) {
                        Text("Open Settings", color = CyanPrimary)
                    }
                }
            }
            return
        }

        if (supplementalSummary.isNotBlank() && session.chatMessages.isNotEmpty()) {
            SupplementalUpdatePill("Context synced · $supplementalSummary")
        }

        if (session.chatMessages.isEmpty()) {
            GlassCard(accentBorder = true) {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Rounded.Build, contentDescription = null, tint = CyanPrimary, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text("Ask a Follow-Up Question", color = TextPrimary, fontWeight = FontWeight.Bold)
                    }
                        Text(
                            text = when {
                                totalClipCount > 1 -> "Gemini has the full context of all $totalClipCount recordings (${if (hasVideoEvidence) "audio & video" else "audio"}), FFT telemetry, and your updated diagnosis — and you can attach additional video or audio clips right here."
                                hasVideoEvidence -> "Gemini still has the full context of your video, audio spectrum, and diagnosis — and you can attach additional video or audio clips right here."
                                else -> "Gemini still has the full context of your audio recording, FFT spectrum, and diagnosis — and you can attach new audio or video clips right here."
                            },
                            style = MaterialTheme.typography.bodySmall,
                            color = TextSecondary
                        )
                        quickPrompts.forEach { q ->
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(GlassSurfaceElevated.copy(alpha = 0.75f))
                                    .border(1.dp, CyanPrimary.copy(alpha = 0.25f), RoundedCornerShape(12.dp))
                                    .clickable(enabled = !chatBusy) { onSendChat(q, emptyList()) }
                                    .padding(horizontal = 12.dp, vertical = 10.dp)
                            ) {
                                Text(q, style = MaterialTheme.typography.bodySmall, color = CyanPrimary)
                            }
                        }
                    }
                }
            } else {
                session.chatMessages.forEach { msg ->
                    val isUser = msg.role == "user"
                    if (isUser) {
                        Box(
                            modifier = Modifier.fillMaxWidth(),
                            contentAlignment = Alignment.CenterEnd
                        ) {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth(0.84f)
                                    .clip(RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp, bottomStart = 16.dp, bottomEnd = 4.dp))
                                    .background(CyanPrimary.copy(alpha = 0.14f))
                                    .border(1.dp, CyanPrimary.copy(alpha = 0.38f), RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp, bottomStart = 16.dp, bottomEnd = 4.dp))
                                    .padding(horizontal = 14.dp, vertical = 10.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                if (msg.attachments.isNotEmpty()) {
                                    FlowRow(
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                        verticalArrangement = Arrangement.spacedBy(4.dp)
                                    ) {
                                        msg.attachments.forEach { att ->
                                            Row(
                                                modifier = Modifier
                                                    .clip(RoundedCornerShape(999.dp))
                                                    .background(VoidBlack.copy(alpha = 0.65f))
                                                    .border(1.dp, CyanPrimary.copy(alpha = 0.4f), RoundedCornerShape(999.dp))
                                                    .padding(horizontal = 8.dp, vertical = 3.dp),
                                                verticalAlignment = Alignment.CenterVertically
                                            ) {
                                                Icon(
                                                    imageVector = if (att.mimeType.startsWith("audio/")) Icons.Rounded.Mic else Icons.Rounded.Videocam,
                                                    contentDescription = null,
                                                    tint = CyanPrimary,
                                                    modifier = Modifier.size(12.dp)
                                                )
                                                Spacer(Modifier.width(4.dp))
                                                Text(
                                                    text = att.fileName,
                                                    style = MaterialTheme.typography.labelSmall,
                                                    color = CyanPrimary,
                                                    maxLines = 1,
                                                    overflow = TextOverflow.Ellipsis
                                                )
                                            }
                                        }
                                    }
                                }
                                Text(msg.text, style = MaterialTheme.typography.bodyMedium, color = TextPrimary)
                            }
                        }
                    } else {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(topStart = 4.dp, topEnd = 18.dp, bottomStart = 18.dp, bottomEnd = 18.dp))
                            .background(GlassSurfaceElevated)
                            .border(1.dp, HairlineBorder, RoundedCornerShape(topStart = 4.dp, topEnd = 18.dp, bottomStart = 18.dp, bottomEnd = 18.dp))
                            .padding(14.dp)
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Box(
                                modifier = Modifier
                                    .size(22.dp)
                                    .clip(CircleShape)
                                    .background(CyanPrimary.copy(alpha = 0.18f))
                                    .border(1.dp, CyanPrimary.copy(alpha = 0.45f), CircleShape),
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.AutoAwesome,
                                    contentDescription = null,
                                    tint = CyanPrimary,
                                    modifier = Modifier.size(13.dp)
                                )
                            }
                            Spacer(Modifier.width(8.dp))
                            Text(
                                text = "SonoCar Mechanic",
                                style = MaterialTheme.typography.labelMedium,
                                color = TextPrimary,
                                fontWeight = FontWeight.Bold
                            )
                        }
                        Spacer(Modifier.height(10.dp))
                        FormattedChatText(text = msg.text)
                    }
                }
            }
            if (chatBusy) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(16.dp))
                        .background(GlassSurfaceElevated.copy(alpha = 0.65f))
                        .border(1.dp, HairlineBorder, RoundedCornerShape(16.dp))
                        .padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    CircularProgressIndicator(modifier = Modifier.size(14.dp), strokeWidth = 2.dp, color = CyanPrimary)
                    Spacer(Modifier.width(10.dp))
                    Text(
                        text = chatStatusText ?: "SonoCar Mechanic is thinking...",
                        style = MaterialTheme.typography.bodySmall,
                        color = TextSecondary
                    )
                }
            }
        }

        if (chatError != null) {
            Text(chatError, color = CrimsonDanger, style = MaterialTheme.typography.bodySmall)
        }

        if (pendingAttachments.isNotEmpty()) {
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                pendingAttachments.forEachIndexed { idx, (_, label) ->
                    Row(
                        modifier = Modifier
                            .clip(RoundedCornerShape(999.dp))
                            .background(CyanPrimary.copy(alpha = 0.14f))
                            .border(1.dp, CyanPrimary.copy(alpha = 0.45f), RoundedCornerShape(999.dp))
                            .padding(horizontal = 10.dp, vertical = 5.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = label,
                            style = MaterialTheme.typography.labelSmall,
                            color = TextPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        Spacer(Modifier.width(6.dp))
                        Icon(
                            imageVector = Icons.Rounded.Close,
                            contentDescription = "Remove attachment",
                            tint = TextSecondary,
                            modifier = Modifier
                                .size(14.dp)
                                .clickable {
                                    pendingAttachments = pendingAttachments.filterIndexed { i, _ -> i != idx }
                                }
                        )
                    }
                }
            }
        }

        val canSendChat = (draft.isNotBlank() || pendingAttachments.isNotEmpty()) && !chatBusy
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically
        ) {
            IconButton(
                enabled = !chatBusy,
                onClick = { chatPicker.launch(arrayOf("video/*", "audio/*")) },
                modifier = Modifier
                    .size(44.dp)
                    .clip(RoundedCornerShape(14.dp))
                    .background(GlassSurfaceElevated.copy(alpha = 0.75f))
                    .border(1.dp, HairlineBorder, RoundedCornerShape(14.dp))
            ) {
                Icon(
                    imageVector = Icons.Rounded.AttachFile,
                    contentDescription = "Attach audio or video",
                    tint = CyanPrimary,
                    modifier = Modifier.size(19.dp)
                )
            }
            Spacer(Modifier.width(8.dp))
            OutlinedTextField(
                value = draft,
                onValueChange = { draft = it },
                modifier = Modifier.weight(1f),
                shape = RoundedCornerShape(16.dp),
                placeholder = { Text("Ask or attach a follow-up clip...") },
                singleLine = false,
                maxLines = 3,
                colors = SleekTextFieldColors()
            )
            Spacer(Modifier.width(8.dp))
            IconButton(
                onClick = {
                    if (canSendChat) {
                        val q = draft.trim()
                        val urisToSend = pendingAttachments.map { it.first }
                        draft = ""
                        pendingAttachments = emptyList()
                        onSendChat(q, urisToSend)
                    }
                },
                enabled = canSendChat,
                modifier = Modifier
                    .size(48.dp)
                    .clip(CircleShape)
                    .background(
                        if (canSendChat) Brush.linearGradient(listOf(CyanPrimary, ElectricBlue))
                        else Brush.linearGradient(listOf(GlassSurfaceElevated, GlassSurfaceElevated))
                    )
            ) {
                if (chatBusy) {
                    CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp, color = CyanPrimary)
                } else {
                    Icon(
                        imageVector = Icons.AutoMirrored.Rounded.Send,
                        contentDescription = "Send",
                        tint = if (canSendChat) OnCyan else TextMuted
                    )
                }
            }
        }
    }
}
