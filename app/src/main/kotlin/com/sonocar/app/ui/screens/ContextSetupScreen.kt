package com.sonocar.app.ui.screens

import android.graphics.BitmapFactory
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
import androidx.compose.material.icons.rounded.GraphicEq
import androidx.compose.material.icons.rounded.Videocam
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.sonocar.app.audio.AudioAnalyzer
import com.sonocar.app.model.CaptureContext
import com.sonocar.app.model.DiagnosticSession
import com.sonocar.app.model.DrivingCondition
import com.sonocar.app.model.RecordingZone
import com.sonocar.app.model.VehicleProfile
import com.sonocar.app.ui.components.CyanGradientButton
import com.sonocar.app.ui.components.GlassCard
import com.sonocar.app.ui.components.SectionEyebrow
import com.sonocar.app.ui.components.SleekTextFieldColors
import com.sonocar.app.ui.components.formatSeconds
import com.sonocar.app.ui.theme.CyanPrimary
import com.sonocar.app.ui.theme.ElectricBlue
import com.sonocar.app.ui.theme.GlassSurfaceElevated
import com.sonocar.app.ui.theme.HairlineBorder
import com.sonocar.app.ui.theme.TextMuted
import com.sonocar.app.ui.theme.TextPrimary
import com.sonocar.app.ui.theme.TextSecondary
import com.sonocar.app.ui.theme.VoidBlack
import java.io.File

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun ContextSetupScreen(
    session: DiagnosticSession,
    hasApiKey: Boolean,
    onBack: () -> Unit,
    onOpenSettings: () -> Unit,
    onStartAnalysis: (vehicle: VehicleProfile, context: CaptureContext, useAi: Boolean) -> Unit
) {
    var year by remember(session.id) { mutableStateOf(session.vehicle.year) }
    var make by remember(session.id) { mutableStateOf(session.vehicle.make) }
    var model by remember(session.id) { mutableStateOf(session.vehicle.model) }
    var engine by remember(session.id) { mutableStateOf(session.vehicle.engine) }
    var mileage by remember(session.id) { mutableStateOf(session.vehicle.mileage) }

    var selectedZone by remember(session.id) { mutableStateOf(session.context.zone) }
    var selectedConditions by remember(session.id) { mutableStateOf(session.context.conditions.toSet()) }
    var notes by remember(session.id) { mutableStateOf(session.context.notes) }

    val videoFile = remember(session.videoFilePath) { File(session.videoFilePath) }
    val durationMs = remember(session.videoFilePath) { AudioAnalyzer.extractDurationMs(videoFile) }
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
                        } else {
                            Icon(Icons.Rounded.Videocam, contentDescription = null, tint = TextMuted)
                        }
                    }
                    Spacer(Modifier.width(12.dp))
                    Column {
                        Text(
                            text = "Clip Ready for Analysis",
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
                            text = "On-Device FFT + Multimodal AI",
                            style = MaterialTheme.typography.bodySmall,
                            color = TextSecondary
                        )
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
                SectionEyebrow("VEHICLE DETAILS")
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

            val vehicle = VehicleProfile(year, make, model, engine, mileage)
            val captureContext = CaptureContext(
                zone = selectedZone,
                conditions = selectedConditions.toList(),
                notes = notes
            )

            if (hasApiKey) {
                CyanGradientButton(
                    text = "Analyze Audio & Video",
                    icon = Icons.Rounded.AutoAwesome,
                    onClick = { onStartAnalysis(vehicle, captureContext, true) }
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
                    onClick = { onStartAnalysis(vehicle, captureContext, false) },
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
