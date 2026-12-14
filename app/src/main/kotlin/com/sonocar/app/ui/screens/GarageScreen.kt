package com.sonocar.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.MenuBook
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.DirectionsCar
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Verified
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ButtonDefaults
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
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.sonocar.app.model.VehicleKnowledgeRegistry
import com.sonocar.app.model.VehicleProfile
import com.sonocar.app.network.CharmManualMatch
import com.sonocar.app.network.DecodedVinResult
import com.sonocar.app.network.VehicleRecall
import com.sonocar.app.network.WorkshopKeysResult
import com.sonocar.app.ui.components.CyanGradientButton
import com.sonocar.app.ui.components.GlassCard
import com.sonocar.app.ui.components.SectionEyebrow
import com.sonocar.app.ui.components.SleekTextFieldColors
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
import kotlinx.coroutines.launch
import java.util.UUID

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun GarageScreen(
    vehicles: List<VehicleProfile>,
    activeVehicleId: String?,
    onBack: () -> Unit,
    onSelectActive: (String) -> Unit,
    onSaveVehicle: (VehicleProfile, Boolean) -> Unit,
    onDeleteVehicle: (String) -> Unit,
    onDecodeVin: suspend (String) -> Result<DecodedVinResult>,
    onFetchRecalls: suspend (VehicleProfile) -> List<VehicleRecall>,
    onFetchWorkshopKeys: suspend () -> WorkshopKeysResult,
    onLookupCharmManuals: suspend (String, String, String) -> List<CharmManualMatch>
) {
    val scope = rememberCoroutineScope()
    var workshopKeysResult by remember { mutableStateOf<WorkshopKeysResult?>(null) }
    var editingVehicle by remember { mutableStateOf<VehicleProfile?>(null) }
    var editorOpen by remember { mutableStateOf(false) }
    var pendingDelete by remember { mutableStateOf<VehicleProfile?>(null) }

    LaunchedEffect(Unit) {
        workshopKeysResult = onFetchWorkshopKeys()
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
                    Column {
                        Text("My Garage", color = TextPrimary, fontWeight = FontWeight.Bold)
                        Text(
                            text = "${vehicles.size} saved · Active vehicle pre-fills new scans",
                            color = TextSecondary,
                            style = MaterialTheme.typography.bodySmall
                        )
                    }
                },
                actions = {
                    TextButton(
                        onClick = {
                            editingVehicle = null
                            editorOpen = true
                        }
                    ) {
                        Icon(Icons.Rounded.Add, contentDescription = null, tint = CyanPrimary, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("Add", color = CyanPrimary, fontWeight = FontWeight.Bold)
                    }
                }
            )
        }
    ) { innerPadding ->
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            item {
                val hasCl600 = vehicles.any { VehicleKnowledgeRegistry.match(it) != null }
                if (!hasCl600) {
                    GlassCard(accentBorder = true) {
                        SectionEyebrow("FEATURED MODEL PROFILE")
                        Spacer(Modifier.height(6.dp))
                        Text(
                            text = "2003 Mercedes-Benz CL 600 (C215 · M275)",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                            color = TextPrimary
                        )
                        Spacer(Modifier.height(4.dp))
                        Text(
                            text = "Includes live Operation CHARM factory service manual (WIS) retrieval, C215 ABC & M275 V12 acoustic signatures, and NHTSA VIN/recalls.",
                            style = MaterialTheme.typography.bodySmall,
                            color = TextSecondary
                        )
                        Spacer(Modifier.height(10.dp))
                        CyanGradientButton(
                            text = "Add 2003 CL 600 to Garage",
                            icon = Icons.Rounded.Add,
                            onClick = {
                                onSaveVehicle(
                                    VehicleKnowledgeRegistry.CL600_2003_PRESET.copy(
                                        id = UUID.randomUUID().toString()
                                    ),
                                    true
                                )
                            }
                        )
                    }
                }
            }

            if (vehicles.isEmpty()) {
                item {
                    GlassCard {
                        Column(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalAlignment = Alignment.CenterHorizontally
                        ) {
                            Icon(
                                Icons.Rounded.DirectionsCar,
                                contentDescription = null,
                                tint = CyanPrimary.copy(alpha = 0.8f),
                                modifier = Modifier.size(36.dp)
                            )
                            Spacer(Modifier.height(8.dp))
                            Text(
                                "Your Garage is Empty",
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold,
                                color = TextPrimary
                            )
                            Spacer(Modifier.height(4.dp))
                            Text(
                                "Save multiple vehicles with VINs, engines, and model-specific diagnostic profiles.",
                                style = MaterialTheme.typography.bodySmall,
                                color = TextSecondary
                            )
                            Spacer(Modifier.height(12.dp))
                            OutlinedButton(
                                onClick = {
                                    editingVehicle = null
                                    editorOpen = true
                                },
                                border = BorderStroke(1.dp, CyanPrimary),
                                shape = RoundedCornerShape(14.dp)
                            ) {
                                Icon(Icons.Rounded.Add, contentDescription = null, tint = CyanPrimary)
                                Spacer(Modifier.width(6.dp))
                                Text("Add Custom Vehicle", color = CyanPrimary, fontWeight = FontWeight.SemiBold)
                            }
                        }
                    }
                }
            } else {
                items(vehicles, key = { it.id }) { car ->
                    val isActive = car.id == activeVehicleId || (activeVehicleId == null && car == vehicles.first())
                    val dossier = VehicleKnowledgeRegistry.match(car)
                    var recallLoading by remember(car.id) { mutableStateOf(false) }
                    var recalls by remember(car.id) { mutableStateOf<List<VehicleRecall>?>(null) }
                    var recallsExpanded by remember(car.id) { mutableStateOf(false) }

                    GlassCard(
                        accentBorder = isActive,
                        cornerRadius = 18.dp,
                        contentPadding = 16.dp
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.Top
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = car.displayName(),
                                    style = MaterialTheme.typography.titleMedium,
                                    fontWeight = FontWeight.Bold,
                                    color = TextPrimary,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Spacer(Modifier.height(2.dp))
                                val subParts = listOfNotNull(
                                    car.engine.trim().takeIf { it.isNotEmpty() },
                                    car.mileage.trim().takeIf { it.isNotEmpty() }?.let { "$it mi" }
                                )
                                if (subParts.isNotEmpty()) {
                                    Text(
                                        text = subParts.joinToString(" · "),
                                        style = MaterialTheme.typography.bodySmall,
                                        color = TextSecondary
                                    )
                                }
                            }
                            if (isActive) {
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(999.dp))
                                        .background(EmeraldSafe.copy(alpha = 0.16f))
                                        .border(1.dp, EmeraldSafe.copy(alpha = 0.45f), RoundedCornerShape(999.dp))
                                        .padding(horizontal = 10.dp, vertical = 4.dp)
                                ) {
                                    Text(
                                        "ACTIVE",
                                        style = MaterialTheme.typography.labelSmall,
                                        fontWeight = FontWeight.Bold,
                                        color = EmeraldSafe
                                    )
                                }
                            }
                        }

                        Spacer(Modifier.height(10.dp))
                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            if (dossier != null) {
                                GaragePill("C215 / M275 Profile Active", CyanPrimary)
                            }
                            if (VehicleKnowledgeRegistry.hasAbcCoilConversion(car)) {
                                GaragePill("Coilover / ABC Delete", EmeraldSafe)
                            }
                            if (car.workshopLibraryKey.isNotBlank()) {
                                GaragePill(
                                    VehicleKnowledgeRegistry.formatWorkshopBadge(car.workshopLibraryKey),
                                    ElectricBlue
                                )
                            }
                            if (car.vin.isNotBlank()) {
                                GaragePill("VIN ${car.vin}", TextSecondary)
                            }
                        }

                        if (car.notes.isNotBlank()) {
                            Spacer(Modifier.height(8.dp))
                            Text(
                                text = car.notes,
                                style = MaterialTheme.typography.bodySmall,
                                color = TextMuted,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis
                            )
                        }

                        Spacer(Modifier.height(12.dp))
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            if (!isActive) {
                                OutlinedButton(
                                    onClick = { onSelectActive(car.id) },
                                    modifier = Modifier.weight(1f),
                                    shape = RoundedCornerShape(12.dp),
                                    border = BorderStroke(1.dp, CyanPrimary)
                                ) {
                                    Icon(Icons.Rounded.CheckCircle, contentDescription = null, tint = CyanPrimary, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.width(4.dp))
                                    Text("Set Active", color = CyanPrimary, style = MaterialTheme.typography.labelLarge)
                                }
                            }
                            OutlinedButton(
                                onClick = {
                                    if (recalls != null) {
                                        recallsExpanded = !recallsExpanded
                                    } else {
                                        recallLoading = true
                                        recallsExpanded = true
                                        scope.launch {
                                            recalls = onFetchRecalls(car)
                                            recallLoading = false
                                        }
                                    }
                                },
                                modifier = Modifier.weight(1f),
                                shape = RoundedCornerShape(12.dp),
                                border = BorderStroke(1.dp, HairlineBorder)
                            ) {
                                if (recallLoading) {
                                    CircularProgressIndicator(modifier = Modifier.size(14.dp), strokeWidth = 2.dp, color = ElectricBlue)
                                } else {
                                    Icon(Icons.Rounded.WarningAmber, contentDescription = null, tint = ElectricBlue, modifier = Modifier.size(16.dp))
                                }
                                Spacer(Modifier.width(4.dp))
                                val rCount = recalls?.size
                                Text(
                                    text = if (rCount != null) "Recalls ($rCount)" else "Recalls",
                                    color = TextPrimary,
                                    style = MaterialTheme.typography.labelLarge
                                )
                            }
                            IconButton(
                                onClick = {
                                    editingVehicle = car
                                    editorOpen = true
                                }
                            ) {
                                Icon(Icons.Rounded.Edit, contentDescription = "Edit Vehicle", tint = TextSecondary)
                            }
                            IconButton(onClick = { pendingDelete = car }) {
                                Icon(Icons.Rounded.DeleteOutline, contentDescription = "Delete Vehicle", tint = CrimsonDanger)
                            }
                        }

                        if (recallsExpanded && recalls != null) {
                            Spacer(Modifier.height(10.dp))
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(GlassSurfaceElevated.copy(alpha = 0.7f))
                                    .border(1.dp, HairlineBorder, RoundedCornerShape(12.dp))
                                    .padding(10.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                val list = recalls.orEmpty()
                                if (list.isEmpty()) {
                                    Text(
                                        "No NHTSA safety recalls returned for this vehicle.",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = EmeraldSafe
                                    )
                                } else {
                                    list.take(5).forEach { r ->
                                        Column {
                                            Text(
                                                text = "${r.campaignNumber} · ${r.component}",
                                                style = MaterialTheme.typography.labelMedium,
                                                fontWeight = FontWeight.Bold,
                                                color = AmberCaution
                                            )
                                            if (r.summary.isNotBlank()) {
                                                Text(
                                                    text = r.summary.take(240),
                                                    style = MaterialTheme.typography.bodySmall,
                                                    color = TextSecondary
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (editorOpen) {
        VehicleEditorDialog(
            initial = editingVehicle,
            workshopKeys = workshopKeysResult?.keys.orEmpty(),
            workshopConfigured = workshopKeysResult?.configured == true,
            onDismiss = { editorOpen = false },
            onDecodeVin = onDecodeVin,
            onLookupCharmManuals = onLookupCharmManuals,
            onSave = { saved ->
                onSaveVehicle(saved, true)
                editorOpen = false
            }
        )
    }

    pendingDelete?.let { target ->
        AlertDialog(
            onDismissRequest = { pendingDelete = null },
            containerColor = GlassSurfaceElevated,
            title = { Text("Remove ${target.displayName()}?", color = TextPrimary) },
            text = { Text("This removes the vehicle from your Garage (diagnostic history reports stay saved).", color = TextSecondary) },
            confirmButton = {
                TextButton(
                    onClick = {
                        onDeleteVehicle(target.id)
                        pendingDelete = null
                    }
                ) {
                    Text("Remove", color = CrimsonDanger, fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingDelete = null }) {
                    Text("Cancel", color = TextSecondary)
                }
            }
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun VehicleEditorDialog(
    initial: VehicleProfile?,
    workshopKeys: List<String>,
    workshopConfigured: Boolean,
    onDismiss: () -> Unit,
    onDecodeVin: suspend (String) -> Result<DecodedVinResult>,
    onLookupCharmManuals: suspend (String, String, String) -> List<CharmManualMatch>,
    onSave: (VehicleProfile) -> Unit
) {
    val scope = rememberCoroutineScope()
    var vin by remember(initial) { mutableStateOf(initial?.vin.orEmpty()) }
    var year by remember(initial) { mutableStateOf(initial?.year.orEmpty()) }
    var make by remember(initial) { mutableStateOf(initial?.make.orEmpty()) }
    var model by remember(initial) { mutableStateOf(initial?.model.orEmpty()) }
    var trim by remember(initial) { mutableStateOf(initial?.trim.orEmpty()) }
    var engine by remember(initial) { mutableStateOf(initial?.engine.orEmpty()) }
    var mileage by remember(initial) { mutableStateOf(initial?.mileage.orEmpty()) }
    var workshopKey by remember(initial) { mutableStateOf(initial?.workshopLibraryKey.orEmpty()) }
    var notes by remember(initial) { mutableStateOf(initial?.notes.orEmpty()) }

    var vinLoading by remember { mutableStateOf(false) }
    var vinMessage by remember { mutableStateOf<String?>(null) }
    var charmLoading by remember { mutableStateOf(false) }
    var charmMessage by remember { mutableStateOf<String?>(null) }
    var charmMatches by remember { mutableStateOf<List<CharmManualMatch>>(emptyList()) }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = GlassSurfaceElevated,
        title = {
            Text(
                text = if (initial == null) "Add Vehicle" else "Edit Vehicle",
                color = TextPrimary,
                fontWeight = FontWeight.Bold
            )
        },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                FilterChip(
                    selected = false,
                    onClick = {
                        val p = VehicleKnowledgeRegistry.CL600_2003_PRESET
                        year = p.year
                        make = p.make
                        model = p.model
                        trim = p.trim
                        engine = p.engine
                        if (workshopKey.isBlank()) workshopKey = p.workshopLibraryKey
                        if (notes.isBlank()) notes = p.notes
                    },
                    leadingIcon = {
                        Icon(Icons.Rounded.AutoAwesome, contentDescription = null, tint = CyanPrimary, modifier = Modifier.size(16.dp))
                    },
                    label = { Text("Fill 2003 CL 600 (M275)", color = CyanPrimary, fontWeight = FontWeight.SemiBold) },
                    colors = FilterChipDefaults.filterChipColors(containerColor = CyanPrimary.copy(alpha = 0.12f)),
                    border = FilterChipDefaults.filterChipBorder(enabled = true, selected = false, borderColor = CyanPrimary.copy(alpha = 0.5f))
                )

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    OutlinedTextField(
                        value = vin,
                        onValueChange = { vin = it.uppercase() },
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(12.dp),
                        label = { Text("VIN (17 chars)") },
                        singleLine = true,
                        colors = SleekTextFieldColors()
                    )
                    OutlinedButton(
                        enabled = !vinLoading && vin.trim().length >= 17,
                        onClick = {
                            vinLoading = true
                            vinMessage = null
                            scope.launch {
                                val res = onDecodeVin(vin)
                                vinLoading = false
                                res.fold(
                                    onSuccess = { d ->
                                        vin = d.vin
                                        if (d.year.isNotEmpty()) year = d.year
                                        if (d.make.isNotEmpty()) make = d.make
                                        if (d.model.isNotEmpty()) model = d.model
                                        if (d.trim.isNotEmpty()) trim = d.trim
                                        if (d.engine.isNotEmpty()) engine = d.engine
                                        vinMessage = "Decoded via NHTSA VPIC"
                                    },
                                    onFailure = { err ->
                                        vinMessage = err.message ?: "VIN decode failed"
                                    }
                                )
                            }
                        },
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, CyanPrimary.copy(alpha = 0.55f))
                    ) {
                        if (vinLoading) {
                            CircularProgressIndicator(modifier = Modifier.size(14.dp), strokeWidth = 2.dp, color = CyanPrimary)
                        } else {
                            Icon(Icons.Rounded.Search, contentDescription = null, tint = CyanPrimary, modifier = Modifier.size(16.dp))
                        }
                        Spacer(Modifier.width(4.dp))
                        Text("Decode", color = CyanPrimary)
                    }
                }
                vinMessage?.let { msg ->
                    Text(
                        text = msg,
                        style = MaterialTheme.typography.bodySmall,
                        color = if (msg.startsWith("Decoded")) EmeraldSafe else AmberCaution
                    )
                }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = year,
                        onValueChange = { year = it },
                        modifier = Modifier.weight(0.35f),
                        shape = RoundedCornerShape(12.dp),
                        label = { Text("Year") },
                        singleLine = true,
                        colors = SleekTextFieldColors()
                    )
                    OutlinedTextField(
                        value = make,
                        onValueChange = { make = it },
                        modifier = Modifier.weight(0.65f),
                        shape = RoundedCornerShape(12.dp),
                        label = { Text("Make") },
                        singleLine = true,
                        colors = SleekTextFieldColors()
                    )
                }
                OutlinedTextField(
                    value = model,
                    onValueChange = { model = it },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp),
                    label = { Text("Model") },
                    singleLine = true,
                    colors = SleekTextFieldColors()
                )
                OutlinedTextField(
                    value = trim,
                    onValueChange = { trim = it },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp),
                    label = { Text("Trim / Chassis (optional)") },
                    singleLine = true,
                    colors = SleekTextFieldColors()
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = engine,
                        onValueChange = { engine = it },
                        modifier = Modifier.weight(0.6f),
                        shape = RoundedCornerShape(12.dp),
                        label = { Text("Engine") },
                        singleLine = true,
                        colors = SleekTextFieldColors()
                    )
                    OutlinedTextField(
                        value = mileage,
                        onValueChange = { mileage = it },
                        modifier = Modifier.weight(0.4f),
                        shape = RoundedCornerShape(12.dp),
                        label = { Text("Mileage") },
                        singleLine = true,
                        colors = SleekTextFieldColors()
                    )
                }
                OutlinedTextField(
                    value = workshopKey,
                    onValueChange = { workshopKey = it },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp),
                    label = { Text("Factory Manual (CHARM URL / Key)") },
                    leadingIcon = { Icon(Icons.AutoMirrored.Rounded.MenuBook, contentDescription = null, tint = ElectricBlue) },
                    singleLine = true,
                    colors = SleekTextFieldColors()
                )
                OutlinedButton(
                    enabled = !charmLoading && make.trim().isNotEmpty() && year.trim().isNotEmpty(),
                    onClick = {
                        charmLoading = true
                        charmMessage = null
                        charmMatches = emptyList()
                        scope.launch {
                            val list = onLookupCharmManuals(make, year, model)
                            charmLoading = false
                            charmMatches = list
                            charmMessage = when {
                                list.isEmpty() -> "No Operation CHARM manual matched that Year/Make (covers 1982–2013)."
                                list.size == 1 -> {
                                    workshopKey = list.first().url
                                    "Linked: ${list.first().label}"
                                }
                                else -> "Tap a matching factory manual below:"
                            }
                        }
                    },
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, ElectricBlue.copy(alpha = 0.5f))
                ) {
                    if (charmLoading) {
                        CircularProgressIndicator(modifier = Modifier.size(14.dp), strokeWidth = 2.dp, color = ElectricBlue)
                    } else {
                        Icon(Icons.AutoMirrored.Rounded.MenuBook, contentDescription = null, tint = ElectricBlue, modifier = Modifier.size(16.dp))
                    }
                    Spacer(Modifier.width(6.dp))
                    Text("Find CHARM Manual (1982–2013)", color = ElectricBlue)
                }
                charmMessage?.let { msg ->
                    Text(
                        text = msg,
                        style = MaterialTheme.typography.bodySmall,
                        color = ElectricBlue
                    )
                }
                if (charmMatches.isNotEmpty()) {
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        charmMatches.forEach { m ->
                            FilterChip(
                                selected = workshopKey == m.url,
                                onClick = {
                                    workshopKey = m.url
                                    charmMessage = "Linked: ${m.label}"
                                },
                                label = { Text(m.label) }
                            )
                        }
                    }
                }
                if (workshopKeys.isNotEmpty()) {
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        workshopKeys.forEach { key ->
                            FilterChip(
                                selected = workshopKey == key,
                                onClick = { workshopKey = key },
                                label = { Text(VehicleKnowledgeRegistry.formatWorkshopBadge(key)) }
                            )
                        }
                    }
                } else {
                    Text(
                        text = if (workshopConfigured) {
                            "Paste any charm.li vehicle URL or tap Find CHARM Manual."
                        } else {
                            "Paste any charm.li URL (1982–2013) or tap Find CHARM Manual."
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = TextMuted
                    )
                }
                OutlinedTextField(
                    value = notes,
                    onValueChange = { notes = it },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp),
                    label = { Text("Vehicle Notes / Mods (optional)") },
                    minLines = 2,
                    maxLines = 3,
                    colors = SleekTextFieldColors()
                )
                if (make.contains("mercedes", ignoreCase = true) ||
                    model.contains("cl", ignoreCase = true) ||
                    notes.contains("abc", ignoreCase = true) ||
                    notes.contains("strutmasters", ignoreCase = true)
                ) {
                    val converted = VehicleKnowledgeRegistry.hasAbcCoilConversion(
                        VehicleProfile(make = make, model = model, trim = trim, notes = notes)
                    )
                    FilterChip(
                        selected = converted,
                        onClick = {
                            notes = if (converted) {
                                notes.replace(VehicleKnowledgeRegistry.STRUTMASTERS_NOTE_SNIPPET, "")
                                    .replace(Regex("\\s*·\\s*$"), "")
                                    .replace(Regex("^\\s*·\\s*"), "")
                                    .trim()
                            } else {
                                if (notes.isBlank()) VehicleKnowledgeRegistry.STRUTMASTERS_NOTE_SNIPPET
                                else "${notes.trim()} · ${VehicleKnowledgeRegistry.STRUTMASTERS_NOTE_SNIPPET}"
                            }
                        },
                        leadingIcon = {
                            Icon(
                                Icons.Rounded.CheckCircle,
                                contentDescription = null,
                                tint = if (converted) EmeraldSafe else TextSecondary,
                                modifier = Modifier.size(16.dp)
                            )
                        },
                        label = {
                            Text(
                                "Strutmasters / Coilover (ABC Deleted)",
                                color = if (converted) EmeraldSafe else TextSecondary
                            )
                        }
                    )
                }
            }
        },
        confirmButton = {
            TextButton(
                onClick = {
                    val saved = VehicleProfile(
                        id = initial?.id?.takeIf { it.isNotBlank() } ?: UUID.randomUUID().toString(),
                        year = year.trim(),
                        make = make.trim(),
                        model = model.trim(),
                        trim = trim.trim(),
                        engine = engine.trim(),
                        mileage = mileage.trim(),
                        vin = vin.trim().uppercase(),
                        workshopLibraryKey = workshopKey.trim(),
                        notes = notes.trim()
                    )
                    onSave(saved)
                }
            ) {
                Text("Save Vehicle", color = CyanPrimary, fontWeight = FontWeight.Bold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancel", color = TextSecondary)
            }
        }
    )
}

@Composable
private fun GaragePill(label: String, color: Color) {
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(999.dp))
            .background(color.copy(alpha = 0.14f))
            .border(1.dp, color.copy(alpha = 0.4f), RoundedCornerShape(999.dp))
            .padding(horizontal = 9.dp, vertical = 4.dp)
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall,
            fontWeight = FontWeight.SemiBold,
            color = color
        )
    }
}
