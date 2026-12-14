package com.sonocar.app.ui.screens

import android.graphics.BitmapFactory
import android.media.MediaPlayer
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.GraphicEq
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material.icons.rounded.Videocam
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.sonocar.app.audio.AudioAnalyzer
import com.sonocar.app.audio.AudioQualityReport
import com.sonocar.app.audio.AudioWindFilter
import com.sonocar.app.audio.WindSeverity
import com.sonocar.app.model.CaptureContext
import com.sonocar.app.model.DiagnosticSession
import com.sonocar.app.model.DrivingCondition
import com.sonocar.app.model.RecordingZone
import com.sonocar.app.model.VehicleKnowledgeRegistry
import com.sonocar.app.model.VehicleProfile
import com.sonocar.app.ui.components.CyanGradientButton
import com.sonocar.app.ui.components.GlassCard
import com.sonocar.app.ui.components.SectionEyebrow
import com.sonocar.app.ui.components.SleekTextFieldColors
import com.sonocar.app.ui.components.formatSeconds
import com.sonocar.app.ui.theme.AmberCaution
import com.sonocar.app.ui.theme.CrimsonDanger
import com.sonocar.app.ui.theme.CyanPrimary
import com.sonocar.app.ui.theme.ElectricBlue
import com.sonocar.app.ui.theme.EmeraldSafe
import com.sonocar.app.ui.theme.GlassSurfaceElevated
import com.sonocar.app.ui.theme.HairlineBorder
import com.sonocar.app.ui.theme.TextMuted
import com.sonocar.app.ui.theme.TextPrimary
import com.sonocar.app.ui.theme.TextSecondary
import com.sonocar.app.ui.theme.VoidBlack
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

private sealed interface AudioPreviewState {
    data object Loading : AudioPreviewState
    data object NoAudio : AudioPreviewState
    data class Ready(
        val quality: AudioQualityReport,
        val origWavFile: File,
        val filtWavFile: File
    ) : AudioPreviewState
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun ContextSetupScreen(
    session: DiagnosticSession,
    hasApiKey: Boolean,
    garageVehicles: List<VehicleProfile>,
    onBack: () -> Unit,
    onOpenSettings: () -> Unit,
    onOpenGarage: () -> Unit,
    onStartAnalysis: (vehicle: VehicleProfile, context: CaptureContext, useAi: Boolean) -> Unit
) {
    var selectedVehicleId by remember(session.id) { mutableStateOf(session.vehicle.id) }
    var year by remember(session.id) { mutableStateOf(session.vehicle.year) }
    var make by remember(session.id) { mutableStateOf(session.vehicle.make) }
    var model by remember(session.id) { mutableStateOf(session.vehicle.model) }
    var trim by remember(session.id) { mutableStateOf(session.vehicle.trim) }
    var engine by remember(session.id) { mutableStateOf(session.vehicle.engine) }
    var mileage by remember(session.id) { mutableStateOf(session.vehicle.mileage) }
    var vin by remember(session.id) { mutableStateOf(session.vehicle.vin) }
    var workshopLibraryKey by remember(session.id) { mutableStateOf(session.vehicle.workshopLibraryKey) }
    var vehicleNotes by remember(session.id) { mutableStateOf(session.vehicle.notes) }

    var selectedZone by remember(session.id) { mutableStateOf(session.context.zone) }
    var selectedConditions by remember(session.id) { mutableStateOf(session.context.conditions.toSet()) }
    var notes by remember(session.id) { mutableStateOf(session.context.notes) }
    var windFilterEnabled by remember(session.id) { mutableStateOf(session.context.windFilterEnabled) }

    val androidContext = LocalContext.current
    var previewState by remember(session.id) { mutableStateOf<AudioPreviewState>(AudioPreviewState.Loading) }
    var playingMode by remember(session.id) { mutableStateOf<String?>(null) }
    val activePlayer = remember(session.id) { arrayOfNulls<MediaPlayer>(1) }

    fun stopPreviewPlayback() {
        runCatching {
            activePlayer[0]?.apply {
                if (isPlaying) stop()
                release()
            }
        }
        activePlayer[0] = null
        playingMode = null
    }

    fun togglePreviewPlayback(mode: String, file: File) {
        if (playingMode == mode) {
            stopPreviewPlayback()
            return
        }
        stopPreviewPlayback()
        runCatching {
            val player = MediaPlayer().apply {
                setDataSource(file.absolutePath)
                prepare()
                setOnCompletionListener {
                    runCatching { it.release() }
                    if (activePlayer[0] === it) {
                        activePlayer[0] = null
                        playingMode = null
                    }
                }
                start()
            }
            activePlayer[0] = player
            playingMode = mode
        }.onFailure {
            stopPreviewPlayback()
        }
    }

    val videoFile = remember(session.videoFilePath) { File(session.videoFilePath) }
    val durationMs = remember(session.videoFilePath) { AudioAnalyzer.extractDurationMs(videoFile) }

    LaunchedEffect(session.id, session.videoFilePath) {
        previewState = AudioPreviewState.Loading
        val computed = withContext(Dispatchers.Default) {
            val pcm = AudioAnalyzer.extractMonoPcm(videoFile)
            if (pcm.samples.isEmpty()) {
                return@withContext AudioPreviewState.NoAudio
            }
            val quality = AudioWindFilter.assessAudioQuality(pcm.samples, pcm.sampleRateHz)
            val filtered = AudioWindFilter.applyRoadWindFilter(pcm.samples, pcm.sampleRateHz)
            val origFile = File(androidContext.cacheDir, "preview_orig_${session.id}.wav")
            val filtFile = File(androidContext.cacheDir, "preview_filt_${session.id}.wav")
            origFile.writeBytes(AudioWindFilter.encodeMonoWav16(pcm.samples, pcm.sampleRateHz))
            filtFile.writeBytes(AudioWindFilter.encodeMonoWav16(filtered, pcm.sampleRateHz))
            AudioPreviewState.Ready(quality = quality, origWavFile = origFile, filtWavFile = filtFile)
        }
        previewState = computed
    }

    DisposableEffect(session.id) {
        onDispose {
            stopPreviewPlayback()
            runCatching { File(androidContext.cacheDir, "preview_orig_${session.id}.wav").delete() }
            runCatching { File(androidContext.cacheDir, "preview_filt_${session.id}.wav").delete() }
        }
    }
    val fileMb = remember(session.videoFilePath) {
        if (videoFile.exists()) String.format("%.1f MB", videoFile.length() / (1024.0 * 1024.0)) else "--"
    }
    val thumbBitmap = remember(session.thumbnailPath) {
        session.thumbnailPath?.let { path ->
            val f = File(path)
            if (f.exists()) BitmapFactory.decodeFile(f.absolutePath)?.asImageBitmap() else null
        }
    }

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
                title = { Text("Diagnostic Context", color = TextPrimary, fontWeight = FontWeight.Bold) }
            )
        }
    ) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            GlassCard(cornerRadius = 18.dp, accentBorder = true, contentPadding = 12.dp) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        modifier = Modifier
                            .size(72.dp)
                            .clip(RoundedCornerShape(14.dp))
                            .background(GlassSurfaceElevated)
                            .border(1.dp, HairlineBorder, RoundedCornerShape(14.dp)),
                        contentAlignment = Alignment.Center
                    ) {
                        if (thumbBitmap != null) {
                            Image(
                                bitmap = thumbBitmap,
                                contentDescription = null,
                                modifier = Modifier.fillMaxSize(),
                                contentScale = ContentScale.Crop
                            )
                        } else if (session.isAudioSession()) {
                            Icon(Icons.Rounded.Mic, contentDescription = null, tint = CyanPrimary, modifier = Modifier.size(30.dp))
                        } else {
                            Icon(Icons.Rounded.Videocam, contentDescription = null, tint = TextMuted)
                        }
                    }
                    Spacer(Modifier.width(12.dp))
                    val audioOnly = session.isAudioSession()
                    Column {
                        Text(
                            text = if (audioOnly) "Audio Clip Ready for Analysis" else "Clip Ready for Analysis",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                            color = TextPrimary
                        )
                        Spacer(Modifier.height(3.dp))
                        Text(
                            text = "Duration: ${formatSeconds(durationMs / 1000.0)}  ·  Size: $fileMb",
                            style = MaterialTheme.typography.bodySmall,
                            color = CyanPrimary,
                            fontWeight = FontWeight.Medium
                        )
                        Text(
                            text = if (audioOnly) "On-Device FFT + AI Acoustic Diagnosis" else "On-Device FFT + Multimodal AI",
                            style = MaterialTheme.typography.bodySmall,
                            color = TextSecondary
                        )
                    }
                }
            }

            GlassCard {
                SectionEyebrow("AUDIO ISOLATION & PREVIEW")
                Spacer(Modifier.height(10.dp))

                when (val st = previewState) {
                    AudioPreviewState.Loading -> {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(18.dp),
                                strokeWidth = 2.dp,
                                color = CyanPrimary
                            )
                            Text(
                                text = "Checking clip for wind buffeting & preparing A/B preview...",
                                style = MaterialTheme.typography.bodySmall,
                                color = TextSecondary
                            )
                        }
                    }

                    AudioPreviewState.NoAudio -> {
                        Text(
                            text = "No local audio track decoded from this clip. Road / Wind Noise Filter is unavailable.",
                            style = MaterialTheme.typography.bodySmall,
                            color = TextMuted
                        )
                    }

                    is AudioPreviewState.Ready -> {
                        val q = st.quality
                        when (q.severity) {
                            WindSeverity.SEVERE -> {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(12.dp))
                                        .background(CrimsonDanger.copy(alpha = 0.14f))
                                        .border(1.dp, CrimsonDanger.copy(alpha = 0.45f), RoundedCornerShape(12.dp))
                                        .padding(10.dp),
                                    verticalAlignment = Alignment.Top,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    Icon(Icons.Rounded.WarningAmber, contentDescription = null, tint = CrimsonDanger, modifier = Modifier.size(18.dp))
                                    Column {
                                        Text(
                                            text = q.warningTitle ?: "Heavy Wind / Clipping Detected",
                                            style = MaterialTheme.typography.labelMedium,
                                            fontWeight = FontWeight.Bold,
                                            color = CrimsonDanger
                                        )
                                        Spacer(Modifier.height(2.dp))
                                        Text(
                                            text = q.warningMessage.orEmpty(),
                                            style = MaterialTheme.typography.bodySmall,
                                            color = TextPrimary
                                        )
                                    }
                                }
                                Spacer(Modifier.height(10.dp))
                            }

                            WindSeverity.MODERATE -> {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(12.dp))
                                        .background(AmberCaution.copy(alpha = 0.12f))
                                        .border(1.dp, AmberCaution.copy(alpha = 0.4f), RoundedCornerShape(12.dp))
                                        .padding(10.dp),
                                    verticalAlignment = Alignment.Top,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    Icon(Icons.Rounded.WarningAmber, contentDescription = null, tint = AmberCaution, modifier = Modifier.size(18.dp))
                                    Column {
                                        Text(
                                            text = q.warningTitle ?: "Noticeable Road / Wind Rumble",
                                            style = MaterialTheme.typography.labelMedium,
                                            fontWeight = FontWeight.Bold,
                                            color = AmberCaution
                                        )
                                        Spacer(Modifier.height(2.dp))
                                        Text(
                                            text = q.warningMessage.orEmpty(),
                                            style = MaterialTheme.typography.bodySmall,
                                            color = TextPrimary
                                        )
                                    }
                                }
                                Spacer(Modifier.height(10.dp))
                            }

                            WindSeverity.CLEAN -> {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(12.dp))
                                        .background(EmeraldSafe.copy(alpha = 0.10f))
                                        .border(1.dp, EmeraldSafe.copy(alpha = 0.35f), RoundedCornerShape(12.dp))
                                        .padding(horizontal = 10.dp, vertical = 8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    Icon(Icons.Rounded.CheckCircle, contentDescription = null, tint = EmeraldSafe, modifier = Modifier.size(16.dp))
                                    Text(
                                        text = "Clean mic signal — filter is optional",
                                        style = MaterialTheme.typography.bodySmall,
                                        fontWeight = FontWeight.Medium,
                                        color = EmeraldSafe
                                    )
                                }
                                Spacer(Modifier.height(10.dp))
                            }
                        }

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Column(modifier = Modifier.weight(1f).padding(end = 12.dp)) {
                                Text(
                                    text = "Road / Wind Noise Filter",
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.Bold,
                                    color = TextPrimary
                                )
                                Spacer(Modifier.height(2.dp))
                                Text(
                                    text = "Cuts wind & tire roar (<160 Hz) + steady road hiss to isolate rattles, squeals, whines, and knocks. Leave off for deep low-end drones.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = TextSecondary
                                )
                            }
                            Switch(
                                checked = windFilterEnabled,
                                onCheckedChange = { windFilterEnabled = it },
                                colors = SwitchDefaults.colors(
                                    checkedThumbColor = VoidBlack,
                                    checkedTrackColor = CyanPrimary,
                                    uncheckedThumbColor = TextSecondary,
                                    uncheckedTrackColor = GlassSurfaceElevated,
                                    uncheckedBorderColor = HairlineBorder
                                )
                            )
                        }

                        Spacer(Modifier.height(12.dp))

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            val origPlaying = playingMode == "orig"
                            val filtPlaying = playingMode == "filt"
                            OutlinedButton(
                                onClick = { togglePreviewPlayback("orig", st.origWavFile) },
                                modifier = Modifier.weight(1f),
                                shape = RoundedCornerShape(12.dp),
                                border = androidx.compose.foundation.BorderStroke(
                                    1.dp,
                                    if (origPlaying) ElectricBlue else HairlineBorder
                                )
                            ) {
                                Icon(
                                    imageVector = if (origPlaying) Icons.Rounded.Stop else Icons.Rounded.PlayArrow,
                                    contentDescription = null,
                                    tint = if (origPlaying) ElectricBlue else TextPrimary,
                                    modifier = Modifier.size(18.dp)
                                )
                                Spacer(Modifier.width(4.dp))
                                Text(
                                    text = if (origPlaying) "Stop Original" else "Play Original",
                                    color = if (origPlaying) ElectricBlue else TextPrimary,
                                    style = MaterialTheme.typography.labelLarge
                                )
                            }
                            OutlinedButton(
                                onClick = { togglePreviewPlayback("filt", st.filtWavFile) },
                                modifier = Modifier.weight(1f),
                                shape = RoundedCornerShape(12.dp),
                                border = androidx.compose.foundation.BorderStroke(
                                    1.dp,
                                    if (filtPlaying || windFilterEnabled) CyanPrimary else HairlineBorder
                                )
                            ) {
                                Icon(
                                    imageVector = if (filtPlaying) Icons.Rounded.Stop else Icons.Rounded.PlayArrow,
                                    contentDescription = null,
                                    tint = if (filtPlaying || windFilterEnabled) CyanPrimary else TextPrimary,
                                    modifier = Modifier.size(18.dp)
                                )
                                Spacer(Modifier.width(4.dp))
                                Text(
                                    text = if (filtPlaying) "Stop Filtered" else "Play Filtered",
                                    color = if (filtPlaying || windFilterEnabled) CyanPrimary else TextPrimary,
                                    style = MaterialTheme.typography.labelLarge
                                )
                            }
                        }
                    }
                }
            }

            GlassCard {
                SectionEyebrow("WHERE WAS THIS FILMED?")
                Spacer(Modifier.height(10.dp))
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    RecordingZone.entries.forEach { zone ->
                        val selected = zone == selectedZone
                        FilterChip(
                            selected = selected,
                            onClick = { selectedZone = zone },
                            label = { Text(zone.label) },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = CyanPrimary.copy(alpha = 0.18f),
                                selectedLabelColor = CyanPrimary,
                                containerColor = GlassSurfaceElevated.copy(alpha = 0.55f),
                                labelColor = TextSecondary
                            ),
                            border = FilterChipDefaults.filterChipBorder(
                                enabled = true,
                                selected = selected,
                                borderColor = HairlineBorder,
                                selectedBorderColor = CyanPrimary.copy(alpha = 0.6f)
                            )
                        )
                    }
                }
            }

            GlassCard {
                SectionEyebrow("WHEN DOES THE NOISE HAPPEN?", accentColor = ElectricBlue)
                Spacer(Modifier.height(10.dp))
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    DrivingCondition.entries.forEach { cond ->
                        val selected = selectedConditions.contains(cond)
                        FilterChip(
                            selected = selected,
                            onClick = {
                                selectedConditions = if (selected) selectedConditions - cond else selectedConditions + cond
                            },
                            label = { Text(cond.label) },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = ElectricBlue.copy(alpha = 0.18f),
                                selectedLabelColor = ElectricBlue,
                                containerColor = GlassSurfaceElevated.copy(alpha = 0.55f),
                                labelColor = TextSecondary
                            ),
                            border = FilterChipDefaults.filterChipBorder(
                                enabled = true,
                                selected = selected,
                                borderColor = HairlineBorder,
                                selectedBorderColor = ElectricBlue.copy(alpha = 0.6f)
                            )
                        )
                    }
                }
                Spacer(Modifier.height(12.dp))
                OutlinedTextField(
                    value = notes,
                    onValueChange = { notes = it },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    label = { Text("Symptom Notes (optional)") },
                    placeholder = { Text("e.g., Louder when turning or right after cold start") },
                    minLines = 2,
                    maxLines = 4,
                    colors = SleekTextFieldColors()
                )
            }

            GlassCard {
                val hasAnyVehicleData = selectedVehicleId.isNotBlank() ||
                    year.isNotBlank() || make.isNotBlank() || model.isNotBlank() ||
                    trim.isNotBlank() || engine.isNotBlank() || mileage.isNotBlank() ||
                    vin.isNotBlank() || workshopLibraryKey.isNotBlank() || vehicleNotes.isNotBlank()

                val clearVehicle = {
                    selectedVehicleId = ""
                    year = ""
                    make = ""
                    model = ""
                    trim = ""
                    engine = ""
                    mileage = ""
                    vin = ""
                    workshopLibraryKey = ""
                    vehicleNotes = ""
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    SectionEyebrow("VEHICLE DETAILS")
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        if (hasAnyVehicleData) {
                            Text(
                                text = "Clear",
                                style = MaterialTheme.typography.labelMedium,
                                fontWeight = FontWeight.SemiBold,
                                color = TextSecondary,
                                modifier = Modifier.clickable { clearVehicle() }
                            )
                        }
                        Text(
                            text = "Manage Garage",
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = FontWeight.SemiBold,
                            color = CyanPrimary,
                            modifier = Modifier.clickable { onOpenGarage() }
                        )
                    }
                }
                if (garageVehicles.isNotEmpty()) {
                    Spacer(Modifier.height(10.dp))
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        garageVehicles.forEach { gv ->
                            val selected = selectedVehicleId == gv.id &&
                                year == gv.year && make == gv.make && model == gv.model
                            FilterChip(
                                selected = selected,
                                onClick = {
                                    if (selected) {
                                        clearVehicle()
                                    } else {
                                        selectedVehicleId = gv.id
                                        year = gv.year
                                        make = gv.make
                                        model = gv.model
                                        trim = gv.trim
                                        engine = gv.engine
                                        mileage = gv.mileage
                                        vin = gv.vin
                                        workshopLibraryKey = gv.workshopLibraryKey
                                        vehicleNotes = gv.notes
                                    }
                                },
                                label = { Text(gv.displayName()) },
                                colors = FilterChipDefaults.filterChipColors(
                                    selectedContainerColor = CyanPrimary.copy(alpha = 0.18f),
                                    selectedLabelColor = CyanPrimary,
                                    containerColor = GlassSurfaceElevated.copy(alpha = 0.55f),
                                    labelColor = TextSecondary
                                ),
                                border = FilterChipDefaults.filterChipBorder(
                                    enabled = true,
                                    selected = selected,
                                    borderColor = HairlineBorder,
                                    selectedBorderColor = CyanPrimary.copy(alpha = 0.6f)
                                )
                            )
                        }
                        FilterChip(
                            selected = !hasAnyVehicleData,
                            onClick = { clearVehicle() },
                            label = { Text("None / Other") },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = CyanPrimary.copy(alpha = 0.18f),
                                selectedLabelColor = CyanPrimary,
                                containerColor = GlassSurfaceElevated.copy(alpha = 0.55f),
                                labelColor = TextSecondary
                            ),
                            border = FilterChipDefaults.filterChipBorder(
                                enabled = true,
                                selected = !hasAnyVehicleData,
                                borderColor = HairlineBorder,
                                selectedBorderColor = CyanPrimary.copy(alpha = 0.6f)
                            )
                        )
                    }
                }
                val previewVehicle = VehicleProfile(
                    id = selectedVehicleId,
                    year = year,
                    make = make,
                    model = model,
                    trim = trim,
                    engine = engine,
                    mileage = mileage,
                    vin = vin,
                    workshopLibraryKey = workshopLibraryKey,
                    notes = vehicleNotes
                )
                val matchedDossier = VehicleKnowledgeRegistry.match(previewVehicle)
                val coilConverted = VehicleKnowledgeRegistry.hasAbcCoilConversion(previewVehicle)
                if (matchedDossier != null || coilConverted || workshopLibraryKey.isNotBlank()) {
                    Spacer(Modifier.height(8.dp))
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        matchedDossier?.let { d ->
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(999.dp))
                                    .background(CyanPrimary.copy(alpha = 0.12f))
                                    .border(1.dp, CyanPrimary.copy(alpha = 0.4f), RoundedCornerShape(999.dp))
                                    .padding(horizontal = 9.dp, vertical = 4.dp)
                            ) {
                                Text(
                                    text = "${d.chassisCode} Diagnostic Profile Active",
                                    style = MaterialTheme.typography.labelSmall,
                                    fontWeight = FontWeight.SemiBold,
                                    color = CyanPrimary
                                )
                            }
                        }
                        if (coilConverted) {
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(999.dp))
                                    .background(EmeraldSafe.copy(alpha = 0.12f))
                                    .border(1.dp, EmeraldSafe.copy(alpha = 0.45f), RoundedCornerShape(999.dp))
                                    .padding(horizontal = 9.dp, vertical = 4.dp)
                            ) {
                                Text(
                                    text = "Coilover / ABC Delete",
                                    style = MaterialTheme.typography.labelSmall,
                                    fontWeight = FontWeight.SemiBold,
                                    color = EmeraldSafe
                                )
                            }
                        }
                        if (workshopLibraryKey.isNotBlank()) {
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(999.dp))
                                    .background(ElectricBlue.copy(alpha = 0.12f))
                                    .border(1.dp, ElectricBlue.copy(alpha = 0.4f), RoundedCornerShape(999.dp))
                                    .padding(horizontal = 9.dp, vertical = 4.dp)
                            ) {
                                Text(
                                    text = VehicleKnowledgeRegistry.formatWorkshopBadge(workshopLibraryKey),
                                    style = MaterialTheme.typography.labelSmall,
                                    fontWeight = FontWeight.SemiBold,
                                    color = ElectricBlue
                                )
                            }
                        }
                    }
                }
                Spacer(Modifier.height(10.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedTextField(
                        value = year,
                        onValueChange = { year = it },
                        modifier = Modifier.weight(0.35f),
                        shape = RoundedCornerShape(14.dp),
                        label = { Text("Year") },
                        singleLine = true,
                        colors = SleekTextFieldColors()
                    )
                    OutlinedTextField(
                        value = make,
                        onValueChange = { make = it },
                        modifier = Modifier.weight(0.65f),
                        shape = RoundedCornerShape(14.dp),
                        label = { Text("Make") },
                        singleLine = true,
                        colors = SleekTextFieldColors()
                    )
                }
                Spacer(Modifier.height(10.dp))
                OutlinedTextField(
                    value = model,
                    onValueChange = { model = it },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    label = { Text("Model") },
                    singleLine = true,
                    colors = SleekTextFieldColors()
                )
                Spacer(Modifier.height(10.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedTextField(
                        value = engine,
                        onValueChange = { engine = it },
                        modifier = Modifier.weight(0.6f),
                        shape = RoundedCornerShape(14.dp),
                        label = { Text("Engine") },
                        singleLine = true,
                        colors = SleekTextFieldColors()
                    )
                    OutlinedTextField(
                        value = mileage,
                        onValueChange = { mileage = it },
                        modifier = Modifier.weight(0.4f),
                        shape = RoundedCornerShape(14.dp),
                        label = { Text("Mileage") },
                        singleLine = true,
                        colors = SleekTextFieldColors()
                    )
                }
            }

            val vehicle = VehicleProfile(
                id = selectedVehicleId,
                year = year,
                make = make,
                model = model,
                trim = trim,
                engine = engine,
                mileage = mileage,
                vin = vin,
                workshopLibraryKey = workshopLibraryKey,
                notes = vehicleNotes
            )
            val captureContext = CaptureContext(
                zone = selectedZone,
                conditions = selectedConditions.toList(),
                notes = notes,
                windFilterEnabled = windFilterEnabled && previewState is AudioPreviewState.Ready
            )

            if (hasApiKey) {
                CyanGradientButton(
                    text = if (session.isAudioSession()) "Analyze Audio Recording" else "Analyze Audio & Video",
                    icon = Icons.Rounded.AutoAwesome,
                    onClick = {
                        stopPreviewPlayback()
                        onStartAnalysis(vehicle, captureContext, true)
                    }
                )
            } else {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(16.dp))
                        .background(CyanPrimary.copy(alpha = 0.10f))
                        .border(1.dp, CyanPrimary.copy(alpha = 0.35f), RoundedCornerShape(16.dp))
                        .clickable { onOpenSettings() }
                        .padding(14.dp)
                ) {
                    Text(
                        text = "Gemini API Key Not Set",
                        color = CyanPrimary,
                        fontWeight = FontWeight.Bold,
                        style = MaterialTheme.typography.titleSmall
                    )
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = "Tap here to add your Gemini API key for full AI video + audio diagnosis, or run Offline Acoustic FFT Analysis below.",
                        color = TextPrimary,
                        style = MaterialTheme.typography.bodySmall
                    )
                }
                OutlinedButton(
                    onClick = {
                        stopPreviewPlayback()
                        onStartAnalysis(vehicle, captureContext, false)
                    },
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(52.dp),
                    shape = RoundedCornerShape(16.dp),
                    border = androidx.compose.foundation.BorderStroke(1.dp, CyanPrimary)
                ) {
                    Icon(Icons.Rounded.GraphicEq, contentDescription = null, tint = CyanPrimary)
                    Spacer(Modifier.width(8.dp))
                    Text("Run Offline Acoustic Analysis", color = CyanPrimary, fontWeight = FontWeight.Bold)
                }
            }
            Spacer(Modifier.height(12.dp))
        }
    }
}
