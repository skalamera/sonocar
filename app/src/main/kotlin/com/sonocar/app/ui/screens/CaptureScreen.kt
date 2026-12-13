package com.sonocar.app.ui.screens

import android.Manifest
import android.annotation.SuppressLint
import android.content.pm.PackageManager
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.video.FallbackStrategy
import androidx.camera.video.FileOutputOptions
import androidx.camera.video.Quality
import androidx.camera.video.QualitySelector
import androidx.camera.video.Recorder
import androidx.camera.video.Recording
import androidx.camera.video.VideoCapture
import androidx.camera.video.VideoRecordEvent
import androidx.camera.view.PreviewView
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.FlashOff
import androidx.compose.material.icons.rounded.FlashOn
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material.icons.rounded.UploadFile
import androidx.compose.material.icons.rounded.Videocam
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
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
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.sonocar.app.model.DiagnosticSession
import com.sonocar.app.model.RecordingZone
import com.sonocar.app.ui.components.CyanGradientButton
import com.sonocar.app.ui.components.GlassCard
import com.sonocar.app.ui.components.LiveMicMeter
import com.sonocar.app.ui.components.formatSeconds
import com.sonocar.app.ui.theme.CrimsonDanger
import com.sonocar.app.ui.theme.CyanPrimary
import com.sonocar.app.ui.theme.ElectricBlue
import com.sonocar.app.ui.theme.GlassSurface
import com.sonocar.app.ui.theme.HairlineBorder
import com.sonocar.app.ui.theme.OnCyan
import com.sonocar.app.ui.theme.TextPrimary
import com.sonocar.app.ui.theme.TextSecondary
import com.sonocar.app.ui.theme.VoidBlack
import kotlinx.coroutines.launch
import java.io.File

private const val MAX_RECORD_MS = 30_000L

@SuppressLint("MissingPermission")
@Composable
fun CaptureScreen(
    onBack: () -> Unit,
    onPrepareRecording: () -> Pair<String, File>,
    onVideoCaptured: (sessionId: String, file: File, zone: RecordingZone) -> Unit,
    onImportVideo: suspend (Uri) -> Result<DiagnosticSession>,
    onImportedReady: (String) -> Unit
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val scope = rememberCoroutineScope()

    var hasPermissions by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED &&
                ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        )
    }

    val permissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestMultiplePermissions()
    ) { grants ->
        hasPermissions = grants[Manifest.permission.CAMERA] == true &&
            grants[Manifest.permission.RECORD_AUDIO] == true
    }

    val importPicker = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.GetContent()
    ) { uri: Uri? ->
        if (uri != null) {
            scope.launch {
                onImportVideo(uri).onSuccess { session ->
                    onImportedReady(session.id)
                }
            }
        }
    }

    LaunchedEffect(Unit) {
        if (!hasPermissions) {
            permissionLauncher.launch(
                arrayOf(Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO)
            )
        }
    }

    var selectedZone by remember { mutableStateOf(RecordingZone.ENGINE_BAY) }
    var isRecording by remember { mutableStateOf(false) }
    var torchEnabled by remember { mutableStateOf(false) }
    var elapsedMs by remember { mutableLongStateOf(0L) }
    var micAmplitude by remember { mutableDoubleStateOf(0.0) }
    var errorText by remember { mutableStateOf<String?>(null) }

    var camera by remember { mutableStateOf<Camera?>(null) }
    var videoCapture by remember { mutableStateOf<VideoCapture<Recorder>?>(null) }
    var activeRecording by remember { mutableStateOf<Recording?>(null) }

    if (!hasPermissions) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(VoidBlack)
                .safeDrawingPadding()
                .padding(24.dp),
            contentAlignment = Alignment.Center
        ) {
            GlassCard(
                cornerRadius = 24.dp,
                accentBorder = true,
                contentPadding = 22.dp
            ) {
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Box(
                        modifier = Modifier
                            .size(56.dp)
                            .clip(CircleShape)
                            .background(CyanPrimary.copy(alpha = 0.14f))
                            .border(1.dp, CyanPrimary.copy(alpha = 0.35f), CircleShape),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Videocam,
                            contentDescription = null,
                            tint = CyanPrimary,
                            modifier = Modifier.size(28.dp)
                        )
                    }
                    Spacer(Modifier.height(14.dp))
                    Text(
                        text = "Camera & Microphone Needed",
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.Bold,
                        color = TextPrimary,
                        textAlign = TextAlign.Center
                    )
                    Spacer(Modifier.height(8.dp))
                    Text(
                        text = "SonoCar needs camera access to inspect visible components and microphone access to capture the acoustic spectrum.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = TextSecondary,
                        textAlign = TextAlign.Center
                    )
                    Spacer(Modifier.height(18.dp))
                    CyanGradientButton(
                        text = "Grant Camera & Mic",
                        onClick = {
                            permissionLauncher.launch(
                                arrayOf(Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO)
                            )
                        }
                    )
                    Spacer(Modifier.height(10.dp))
                    OutlinedButton(
                        onClick = { importPicker.launch("video/*") },
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(48.dp),
                        shape = RoundedCornerShape(16.dp),
                        border = androidx.compose.foundation.BorderStroke(1.dp, HairlineBorder)
                    ) {
                        Icon(Icons.Rounded.UploadFile, contentDescription = null, tint = CyanPrimary)
                        Spacer(Modifier.width(8.dp))
                        Text("Import Video Instead", color = TextPrimary)
                    }
                    Spacer(Modifier.height(8.dp))
                    OutlinedButton(
                        onClick = onBack,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(46.dp),
                        shape = RoundedCornerShape(16.dp),
                        border = androidx.compose.foundation.BorderStroke(1.dp, HairlineBorder)
                    ) {
                        Text("Back", color = TextSecondary)
                    }
                }
            }
        }
        return
    }

    val previewView = remember { PreviewView(context) }

    DisposableEffect(lifecycleOwner) {
        val cameraProviderFuture = ProcessCameraProvider.getInstance(context)
        val executor = ContextCompat.getMainExecutor(context)
        var providerRef: ProcessCameraProvider? = null

        cameraProviderFuture.addListener({
            runCatching {
                val cameraProvider = cameraProviderFuture.get()
                providerRef = cameraProvider
                val preview = Preview.Builder().build().apply {
                    surfaceProvider = previewView.surfaceProvider
                }
                val qualitySelector = QualitySelector.fromOrderedList(
                    listOf(Quality.HD, Quality.SD),
                    FallbackStrategy.lowerQualityOrHigherThan(Quality.SD)
                )
                val recorder = Recorder.Builder()
                    .setQualitySelector(qualitySelector)
                    .build()
                val vc = VideoCapture.withOutput(recorder)

                cameraProvider.unbindAll()
                val boundCamera = cameraProvider.bindToLifecycle(
                    lifecycleOwner,
                    CameraSelector.DEFAULT_BACK_CAMERA,
                    preview,
                    vc
                )
                camera = boundCamera
                videoCapture = vc
            }.onFailure { err ->
                errorText = err.message ?: "Unable to start camera preview."
            }
        }, executor)

        onDispose {
            runCatching { activeRecording?.stop() }
            runCatching { providerRef?.unbindAll() }
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
    ) {
        AndroidView(
            factory = { previewView },
            modifier = Modifier.fillMaxSize()
        )

        // Frosted Top HUD
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .align(Alignment.TopCenter)
                .background(VoidBlack.copy(alpha = 0.72f))
                .safeDrawingPadding()
                .padding(horizontal = 12.dp, vertical = 10.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                IconButton(
                    onClick = {
                        if (isRecording) activeRecording?.stop()
                        onBack()
                    },
                    modifier = Modifier
                        .size(40.dp)
                        .clip(CircleShape)
                        .background(GlassSurface.copy(alpha = 0.7f))
                        .border(1.dp, HairlineBorder, CircleShape)
                ) {
                    Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back", tint = Color.White)
                }

                if (isRecording) {
                    Row(
                        modifier = Modifier
                            .clip(RoundedCornerShape(20.dp))
                            .background(CrimsonDanger.copy(alpha = 0.92f))
                            .padding(horizontal = 14.dp, vertical = 7.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Box(
                            modifier = Modifier
                                .size(8.dp)
                                .clip(CircleShape)
                                .background(Color.White)
                        )
                        Spacer(Modifier.width(7.dp))
                        Text(
                            text = "REC ${formatSeconds(elapsedMs / 1000.0)} / 0:30",
                            color = Color.White,
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = FontWeight.Bold
                        )
                    }
                } else {
                    Text(
                        text = "Record Car Noise",
                        color = Color.White,
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold
                    )
                }

                IconButton(
                    onClick = {
                        val next = !torchEnabled
                        val ok = runCatching {
                            camera?.cameraControl?.enableTorch(next)
                            true
                        }.getOrDefault(false)
                        if (ok) torchEnabled = next
                    },
                    modifier = Modifier
                        .size(40.dp)
                        .clip(CircleShape)
                        .background(
                            if (torchEnabled) CyanPrimary.copy(alpha = 0.22f)
                            else GlassSurface.copy(alpha = 0.7f)
                        )
                        .border(
                            1.dp,
                            if (torchEnabled) CyanPrimary else HairlineBorder,
                            CircleShape
                        )
                ) {
                    Icon(
                        imageVector = if (torchEnabled) Icons.Rounded.FlashOn else Icons.Rounded.FlashOff,
                        contentDescription = "Toggle Flashlight",
                        tint = if (torchEnabled) CyanPrimary else Color.White
                    )
                }
            }

            Spacer(Modifier.height(10.dp))
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                RecordingZone.entries.forEach { zone ->
                    val selected = zone == selectedZone
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(18.dp))
                            .background(
                                if (selected) CyanPrimary else GlassSurface.copy(alpha = 0.75f)
                            )
                            .border(
                                1.dp,
                                if (selected) CyanPrimary else HairlineBorder,
                                RoundedCornerShape(18.dp)
                            )
                            .clickable(enabled = !isRecording) { selectedZone = zone }
                            .padding(horizontal = 13.dp, vertical = 7.dp)
                    ) {
                        Text(
                            text = zone.label,
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = FontWeight.SemiBold,
                            color = if (selected) OnCyan else Color.White
                        )
                    }
                }
            }
        }

        // Frosted Bottom HUD
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .align(Alignment.BottomCenter)
                .background(VoidBlack.copy(alpha = 0.76f))
                .safeDrawingPadding()
                .padding(horizontal = 16.dp, vertical = 14.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            if (errorText != null) {
                Text(
                    text = errorText!!,
                    color = CrimsonDanger,
                    style = MaterialTheme.typography.bodySmall,
                    textAlign = TextAlign.Center
                )
                Spacer(Modifier.height(8.dp))
            }

            Text(
                text = selectedZone.filmingTip,
                style = MaterialTheme.typography.bodySmall,
                color = TextPrimary.copy(alpha = 0.9f),
                textAlign = TextAlign.Center
            )

            Spacer(Modifier.height(10.dp))
            LiveMicMeter(amplitude = if (isRecording) micAmplitude else 0.0)
            Spacer(Modifier.height(14.dp))

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceEvenly,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Box(modifier = Modifier.size(48.dp))

                // Sleek Cyan / Recording shutter button
                Box(
                    modifier = Modifier
                        .size(78.dp)
                        .clip(CircleShape)
                        .border(
                            width = 3.5.dp,
                            brush = Brush.linearGradient(
                                colors = if (isRecording) listOf(CrimsonDanger, CrimsonDanger)
                                else listOf(CyanPrimary, ElectricBlue)
                            ),
                            shape = CircleShape
                        )
                        .padding(6.dp)
                        .clip(CircleShape)
                        .background(
                            if (isRecording) Brush.linearGradient(listOf(CrimsonDanger, CrimsonDanger))
                            else Brush.linearGradient(listOf(CyanPrimary, ElectricBlue))
                        )
                        .clickable {
                            val vc = videoCapture ?: return@clickable
                            if (isRecording) {
                                activeRecording?.stop()
                                isRecording = false
                            } else {
                                errorText = null
                                elapsedMs = 0L
                                val (sessionId, file) = onPrepareRecording()
                                val outputOptions = FileOutputOptions.Builder(file).build()
                                isRecording = true
                                activeRecording = vc.output
                                    .prepareRecording(context, outputOptions)
                                    .withAudioEnabled()
                                    .start(ContextCompat.getMainExecutor(context)) { event ->
                                        when (event) {
                                            is VideoRecordEvent.Status -> {
                                                elapsedMs = event.recordingStats.recordedDurationNanos / 1_000_000L
                                                micAmplitude = event.recordingStats.audioStats.audioAmplitude
                                                if (elapsedMs >= MAX_RECORD_MS) {
                                                    activeRecording?.stop()
                                                }
                                            }
                                            is VideoRecordEvent.Finalize -> {
                                                isRecording = false
                                                micAmplitude = 0.0
                                                activeRecording = null
                                                if (!event.hasError()) {
                                                    onVideoCaptured(sessionId, file, selectedZone)
                                                } else {
                                                    runCatching { file.delete() }
                                                    errorText = "Recording error (${event.error}). Try again or import a video."
                                                }
                                            }
                                        }
                                    }
                            }
                        },
                    contentAlignment = Alignment.Center
                ) {
                    if (isRecording) {
                        Icon(
                            imageVector = Icons.Rounded.Stop,
                            contentDescription = "Stop Recording",
                            tint = Color.White,
                            modifier = Modifier.size(34.dp)
                        )
                    }
                }

                IconButton(
                    onClick = { if (!isRecording) importPicker.launch("video/*") },
                    modifier = Modifier
                        .size(48.dp)
                        .clip(CircleShape)
                        .background(GlassSurface.copy(alpha = 0.85f))
                        .border(1.dp, HairlineBorder, CircleShape)
                ) {
                    Icon(
                        imageVector = Icons.Rounded.UploadFile,
                        contentDescription = "Import Video",
                        tint = CyanPrimary
                    )
                }
            }
        }
    }
}
