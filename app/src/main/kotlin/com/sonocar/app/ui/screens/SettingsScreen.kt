package com.sonocar.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.PlayCircle
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.RadioButtonDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import com.sonocar.app.KeyTestState
import com.sonocar.app.data.SettingsRepository
import com.sonocar.app.model.VehicleProfile
import com.sonocar.app.ui.components.CyanGradientButton
import com.sonocar.app.ui.components.GlassCard
import com.sonocar.app.ui.components.SectionEyebrow
import com.sonocar.app.ui.components.SleekTextFieldColors
import com.sonocar.app.ui.theme.AmberCaution
import com.sonocar.app.ui.theme.CrimsonDanger
import com.sonocar.app.ui.theme.CyanPrimary
import com.sonocar.app.ui.theme.EmeraldSafe
import com.sonocar.app.ui.theme.GlassSurfaceElevated
import com.sonocar.app.ui.theme.HairlineBorder
import com.sonocar.app.ui.theme.TextPrimary
import com.sonocar.app.ui.theme.TextSecondary
import com.sonocar.app.ui.theme.VoidBlack

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(
    initialApiKey: String,
    initialModel: String,
    initialVehicle: VehicleProfile,
    keyTestState: KeyTestState,
    onBack: () -> Unit,
    onReplayIntro: () -> Unit,
    onSaveSettings: (apiKey: String, model: String, vehicle: VehicleProfile, verifyKey: Boolean) -> Unit,
    onResetKeyTest: () -> Unit
) {
    var apiKey by remember { mutableStateOf(initialApiKey) }
    var showKey by remember { mutableStateOf(false) }
    var selectedModel by remember { mutableStateOf(initialModel) }
    var year by remember { mutableStateOf(initialVehicle.year) }
    var make by remember { mutableStateOf(initialVehicle.make) }
    var modelName by remember { mutableStateOf(initialVehicle.model) }
    var engine by remember { mutableStateOf(initialVehicle.engine) }
    var mileage by remember { mutableStateOf(initialVehicle.mileage) }
    var savedToast by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        onResetKeyTest()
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
                title = {
                    Text("Settings", color = TextPrimary, fontWeight = FontWeight.Bold)
                }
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
            GlassCard(accentBorder = true) {
                SectionEyebrow("GEMINI API KEY · ON-DEVICE KEYSTORE")
                Spacer(Modifier.height(8.dp))
                Text(
                    text = "Your key stays encrypted locally with Android Keystore and connects directly to Google Gemini. Create a free key at aistudio.google.com/apikey.",
                    style = MaterialTheme.typography.bodySmall,
                    color = TextSecondary
                )
                Spacer(Modifier.height(12.dp))
                OutlinedTextField(
                    value = apiKey,
                    onValueChange = {
                        apiKey = it
                        savedToast = false
                    },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    label = { Text("Gemini API Key") },
                    placeholder = { Text("AQ... or AIza...") },
                    singleLine = true,
                    visualTransformation = if (showKey) VisualTransformation.None else PasswordVisualTransformation(),
                    trailingIcon = {
                        IconButton(onClick = { showKey = !showKey }) {
                            Icon(
                                imageVector = if (showKey) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility,
                                contentDescription = if (showKey) "Hide key" else "Show key",
                                tint = TextSecondary
                            )
                        }
                    },
                    colors = SleekTextFieldColors()
                )
                Spacer(Modifier.height(12.dp))
                OutlinedButton(
                    onClick = {
                        savedToast = false
                        onSaveSettings(
                            apiKey,
                            selectedModel,
                            VehicleProfile(year, make, modelName, engine, mileage),
                            true
                        )
                    },
                    enabled = keyTestState !is KeyTestState.Testing,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(46.dp),
                    shape = RoundedCornerShape(14.dp),
                    border = androidx.compose.foundation.BorderStroke(1.dp, CyanPrimary.copy(alpha = 0.65f)),
                    colors = ButtonDefaults.outlinedButtonColors(
                        containerColor = CyanPrimary.copy(alpha = 0.08f),
                        contentColor = CyanPrimary
                    )
                ) {
                    if (keyTestState is KeyTestState.Testing) {
                        CircularProgressIndicator(
                            modifier = Modifier.height(16.dp).width(16.dp),
                            strokeWidth = 2.dp,
                            color = CyanPrimary
                        )
                        Spacer(Modifier.width(8.dp))
                        Text("Verifying key...", color = CyanPrimary, fontWeight = FontWeight.SemiBold)
                    } else {
                        Text("Save & Test Key", color = CyanPrimary, fontWeight = FontWeight.SemiBold)
                    }
                }

                when (keyTestState) {
                    is KeyTestState.Success -> {
                        Spacer(Modifier.height(10.dp))
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Rounded.CheckCircle, contentDescription = null, tint = EmeraldSafe)
                            Spacer(Modifier.width(8.dp))
                            Text("API key verified and saved securely.", color = EmeraldSafe, style = MaterialTheme.typography.bodySmall)
                        }
                    }
                    is KeyTestState.Failure -> {
                        Spacer(Modifier.height(10.dp))
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Rounded.ErrorOutline, contentDescription = null, tint = CrimsonDanger)
                            Spacer(Modifier.width(8.dp))
                            Text(keyTestState.message, color = CrimsonDanger, style = MaterialTheme.typography.bodySmall)
                        }
                    }
                    else -> Unit
                }
            }

            GlassCard {
                SectionEyebrow("GEMINI DIAGNOSTIC MODEL")
                Spacer(Modifier.height(12.dp))
                ModelOptionRow(
                    title = "Gemini 4 Hydrogen",
                    badge = "FREE TIER",
                    badgeColor = EmeraldSafe,
                    subtitle = "Fast multimodal video + audio diagnosis (Recommended)",
                    selected = selectedModel == SettingsRepository.MODEL_HYDROGEN,
                    onSelect = { selectedModel = SettingsRepository.MODEL_HYDROGEN }
                )
                Spacer(Modifier.height(10.dp))
                ModelOptionRow(
                    title = "Gemini 4 Neon",
                    badge = "PAID TIER",
                    badgeColor = AmberCaution,
                    subtitle = "Deeper frontier reasoning for subtle or complex faults",
                    selected = selectedModel == SettingsRepository.MODEL_NEON,
                    onSelect = { selectedModel = SettingsRepository.MODEL_NEON }
                )
            }

            GlassCard {
                SectionEyebrow("DEFAULT VEHICLE PROFILE")
                Spacer(Modifier.height(6.dp))
                Text(
                    text = "Pre-filled automatically whenever you record or import a clip.",
                    style = MaterialTheme.typography.bodySmall,
                    color = TextSecondary
                )
                Spacer(Modifier.height(12.dp))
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
                        placeholder = { Text("Mercedes-Benz") },
                        singleLine = true,
                        colors = SleekTextFieldColors()
                    )
                }
                Spacer(Modifier.height(10.dp))
                OutlinedTextField(
                    value = modelName,
                    onValueChange = { modelName = it },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    label = { Text("Model") },
                    placeholder = { Text("CL 600") },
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
                        placeholder = { Text("5.5L V12") },
                        singleLine = true,
                        colors = SleekTextFieldColors()
                    )
                    OutlinedTextField(
                        value = mileage,
                        onValueChange = { mileage = it },
                        modifier = Modifier.weight(0.4f),
                        shape = RoundedCornerShape(14.dp),
                        label = { Text("Mileage") },
                        placeholder = { Text("133,000") },
                        singleLine = true,
                        colors = SleekTextFieldColors()
                    )
                }
            }

            CyanGradientButton(
                text = if (savedToast) "Settings Saved" else "Save Settings",
                icon = if (savedToast) Icons.Rounded.Check else null,
                onClick = {
                    onSaveSettings(
                        apiKey,
                        selectedModel,
                        VehicleProfile(year, make, modelName, engine, mileage),
                        false
                    )
                    savedToast = true
                }
            )
            OutlinedButton(
                onClick = onReplayIntro,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(46.dp),
                shape = RoundedCornerShape(14.dp),
                border = androidx.compose.foundation.BorderStroke(1.dp, HairlineBorder),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = TextSecondary)
            ) {
                Icon(Icons.Rounded.PlayCircle, contentDescription = null, tint = CyanPrimary)
                Spacer(Modifier.width(8.dp))
                Text("Replay Logo Reveal", color = TextSecondary, fontWeight = FontWeight.SemiBold)
            }
            Spacer(Modifier.height(12.dp))
        }
    }
}

@Composable
private fun ModelOptionRow(
    title: String,
    badge: String,
    badgeColor: Color,
    subtitle: String,
    selected: Boolean,
    onSelect: () -> Unit
) {
    val shape = RoundedCornerShape(14.dp)
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(shape)
            .border(
                width = 1.dp,
                color = if (selected) CyanPrimary else HairlineBorder,
                shape = shape
            )
            .background(
                if (selected) CyanPrimary.copy(alpha = 0.09f)
                else GlassSurfaceElevated.copy(alpha = 0.45f)
            )
            .clickable { onSelect() }
            .padding(12.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        RadioButton(
            selected = selected,
            onClick = onSelect,
            colors = RadioButtonDefaults.colors(
                selectedColor = CyanPrimary,
                unselectedColor = TextSecondary
            )
        )
        Spacer(Modifier.width(6.dp))
        Column(modifier = Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    text = title,
                    color = TextPrimary,
                    fontWeight = FontWeight.SemiBold,
                    style = MaterialTheme.typography.bodyMedium
                )
                Spacer(Modifier.width(8.dp))
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .background(badgeColor.copy(alpha = 0.16f))
                        .padding(horizontal = 6.dp, vertical = 2.dp)
                ) {
                    Text(
                        text = badge,
                        style = MaterialTheme.typography.labelSmall,
                        color = badgeColor,
                        fontWeight = FontWeight.Bold
                    )
                }
            }
            Spacer(Modifier.height(2.dp))
            Text(subtitle, color = TextSecondary, style = MaterialTheme.typography.bodySmall)
        }
    }
}
