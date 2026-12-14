package com.sonocar.app.model

import java.net.URL
import java.net.URLDecoder
import java.nio.charset.StandardCharsets

data class KnownAcousticSignature(
    val symptom: String,
    val frequencyOrCadence: String,
    val likelyComponent: String,
    val distinguishingCheck: String
)

data class VehicleDossier(
    val id: String,
    val displayName: String,
    val chassisCode: String,
    val engineCode: String,
    val transmissionCode: String,
    val suspensionSystem: String,
    val diagnosticGuidance: List<String>,
    val knownAcousticSignatures: List<KnownAcousticSignature>
)

object VehicleKnowledgeRegistry {

    const val CL600_2003_CHARM_URL =
        "https://charm.li/Mercedes%20Benz/2003/CL%20600%20%28215.376%29%20V12-5.5L%20Turbo%20%28275.950%29/"

    val CL600_2003_PRESET = VehicleProfile(
        id = "preset-2003-cl600-c215",
        year = "2003",
        make = "Mercedes-Benz",
        model = "CL 600",
        trim = "C215 V12 Biturbo",
        engine = "5.5L Biturbo V12 (M275)",
        mileage = "",
        vin = "",
        workshopLibraryKey = CL600_2003_CHARM_URL,
        notes = "C215 chassis · M275 V12 Biturbo · 722.6 5-speed auto · ABC Active Body Control hydraulic suspension"
    )

    private val cl600C215M275Dossier = VehicleDossier(
        id = "mercedes-c215-cl600-m275",
        displayName = "Mercedes-Benz CL 600 (C215 · M275 Biturbo V12)",
        chassisCode = "C215 (MY2003–2006)",
        engineCode = "M275.950 5.5L SOHC 36V Twin-Turbo V12",
        transmissionCode = "722.649 5G-Tronic 5-Speed Automatic",
        suspensionSystem = "ABC (Active Body Control — ~2,900 PSI / ~200 bar hydraulic tandem pump + struts + nitrogen accumulators)",
        diagnosticGuidance = listOf(
            "ABC vs. Engine Accessories: Always check if a cabin/firewall whine (300–1,200 Hz, peaking 1,800–2,500 RPM) tracks ABC line pressure — a failed ABC pulsation damper (A2203270215) resonates right through the bulkhead and mimics a supercharger/alternator whine.",
            "Uphill / Load Faults on M275: High-load uphill hesitation, metallic ping, or low-frequency shudder often points to M275 ignition coil pack rails (left/right bank), ignition voltage transformer (~180V), Bosch 010 charge-air intercooler pump heat-soak, or collapsed hydraulic motor mounts.",
            "Water-Cooled Alternator & Serpentine Drive: M275 uses a liquid-cooled alternator and plastic idler/deflection pulleys on a single serpentine belt; bearing chirp/squeal should be isolated with belt briefly removed.",
            "Safety Warning (ABC): Active Body Control operates near 2,900 PSI (~200 bar); NEVER loosen hydraulic banjo bolts or accumulator fittings without depressurizing the system and safely supporting the body on jack stands."
        ),
        knownAcousticSignatures = listOf(
            KnownAcousticSignature(
                symptom = "High-pitched whir, drone, or electric whine peaking at 1,800–2,500 RPM",
                frequencyOrCadence = "300–1,200 Hz harmonic hum/whir varying with engine RPM",
                likelyComponent = "ABC Pulsation Damper (A2203270215) or ABC Tandem Hydraulic Pump",
                distinguishingCheck = "Have an assistant press the ABC Sport/Raise button at ~2,000 RPM or grab the ABC damper body carefully from above — pitch/volume change or line vibration confirms pulsation damper failure."
            ),
            KnownAcousticSignature(
                symptom = "Sharp clunk, thump, or bottoming knock over sharp bumps",
                frequencyOrCadence = "Low-frequency single/double impulse over road joints",
                likelyComponent = "Ruptured ABC Nitrogen Accumulators (front/rear spheres) or ABC Strut Lower Ball Joints",
                distinguishingCheck = "Check for white ABC warning on cluster over dips and inspect Pentosin CHF 11S fluid level/frothing in the ABC reservoir."
            ),
            KnownAcousticSignature(
                symptom = "Metallic rattle or flutter on throttle tip-in, uphill load, or decel",
                frequencyOrCadence = "1.5–4.0 kHz metallic rattle / buzz",
                likelyComponent = "M275 Turbocharger Wastegate Linkage, Heat Shields, or Secondary Air Injection Check Valves",
                distinguishingCheck = "Note if rattle happens right on off-throttle decel at 1,500–2,200 RPM (classic wastegate flapper/linkage play) vs constant uphill RPM band (exhaust heat shield)."
            ),
            KnownAcousticSignature(
                symptom = "Deep body/cabin tremor, thud, or drivetrain drone climbing hills at 1,500–2,200 RPM",
                frequencyOrCadence = "20–120 Hz vibration / shudder under load",
                likelyComponent = "Collapsed Hydraulic Motor/Transmission Mounts, Worn 722.6 Driveshaft Giubo Flex Discs / Center Bearing, or Torque Converter Clutch (TCC) Shudder",
                distinguishingCheck = "Inspect front engine mounts for leaking hydraulic fluid and check engine rock when power-braking briefly; check if shifting manually from D to 3rd changes pitch."
            ),
            KnownAcousticSignature(
                symptom = "Rhythmic cold-start screech, squeal, or dry bearing chirp at front of engine",
                frequencyOrCadence = "1.8–4.5 kHz tonal chirp/squeal scaling linearly with RPM",
                likelyComponent = "Serpentine Idler Pulley, Belt Tensioner, or Delphi Water-Cooled Alternator Bearing",
                distinguishingCheck = "Look visually for belt glaze/wobble at the grooved idler or tensioner pulley; use a mechanic's stethoscope on stationary bracket bolts away from spinning belt."
            ),
            KnownAcousticSignature(
                symptom = "Jet-turbine high-pitched air whine for 45–90s on cold start only",
                frequencyOrCadence = "800–2,500 Hz continuous blower whine fading out once warm",
                likelyComponent = "Secondary Air Injection (SAI) Blower Motor / Pump Bearings",
                distinguishingCheck = "Confirm whether it cuts off completely once idle drops below 800 RPM after ~60 seconds."
            )
        )
    )

    private val cl600C215M137Dossier = cl600C215M275Dossier.copy(
        id = "mercedes-c215-cl600-m137",
        displayName = "Mercedes-Benz CL 600 (C215 · M137 Naturally Aspirated V12)",
        chassisCode = "C215 (MY2001–2002)",
        engineCode = "M137.970 5.8L SOHC 36V V12 (Naturally Aspirated)",
        diagnosticGuidance = cl600C215M275Dossier.diagnosticGuidance.map {
            it.replace("M275", "M137")
        }
    )

    fun match(vehicle: VehicleProfile): VehicleDossier? {
        val makeNorm = vehicle.make.trim().lowercase()
        val modelNorm = vehicle.model.trim().lowercase()
        val trimNorm = vehicle.trim.trim().lowercase()
        val engineNorm = vehicle.engine.trim().lowercase()
        val combined = "$makeNorm $modelNorm $trimNorm $engineNorm"

        val looksMercedes = makeNorm.isEmpty() ||
            makeNorm.contains("mercedes") ||
            makeNorm == "mb" ||
            makeNorm == "benz"
        val looksCl600 = Regex("""\bcl\s*600\b""").containsMatchIn(combined) ||
            combined.contains("c215") ||
            combined.contains("m275")

        if (!looksMercedes || !looksCl600) return null

        val yearInt = vehicle.year.trim().toIntOrNull()
        return if (yearInt != null && yearInt in 2000..2002 && !engineNorm.contains("275") && !engineNorm.contains("biturbo")) {
            cl600C215M137Dossier
        } else {
            cl600C215M275Dossier
        }
    }

    fun formatWorkshopBadge(key: String): String {
        val trimmed = key.trim()
        if (trimmed.isEmpty()) return ""
        if (trimmed.lowercase().startsWith("https://charm.li/")) {
            return runCatching {
                val path = URL(trimmed).path
                    .split("/")
                    .filter { it.isNotBlank() }
                    .map { URLDecoder.decode(it, StandardCharsets.UTF_8.name()) }
                when {
                    path.size >= 3 -> "CHARM: ${path[1]} ${path[2]}"
                    path.isNotEmpty() -> "CHARM: ${path.last()}"
                    else -> "Operation CHARM Manual"
                }
            }.getOrDefault("Operation CHARM Manual")
        }
        return trimmed
    }

    fun resolveWorkshopKey(vehicle: VehicleProfile): String {
        val explicit = vehicle.workshopLibraryKey.trim()
        if (explicit.isNotEmpty()) return explicit
        val dossier = match(vehicle)
        if (dossier?.id == cl600C215M275Dossier.id) {
            return CL600_2003_CHARM_URL
        }
        return ""
    }

    fun formatForPrompt(dossier: VehicleDossier): String {
        val sigLines = dossier.knownAcousticSignatures.joinToString("\n") { s ->
            "  - Symptom: ${s.symptom} [${s.frequencyOrCadence}] -> Likely: ${s.likelyComponent}. Check: ${s.distinguishingCheck}"
        }
        val guideLines = dossier.diagnosticGuidance.joinToString("\n") { "  - $it" }
        return """
            MODEL-SPECIFIC TECHNICAL REFERENCE (${dossier.displayName}):
            - Chassis: ${dossier.chassisCode} | Engine: ${dossier.engineCode} | Transmission: ${dossier.transmissionCode}
            - Suspension / Hydraulics: ${dossier.suspensionSystem}
            - Platform Diagnostic Guidance:
            $guideLines
            - Known Model-Specific Acoustic Signatures (evaluate against what you actually hear & see):
            $sigLines
        """.trimIndent()
    }
}
