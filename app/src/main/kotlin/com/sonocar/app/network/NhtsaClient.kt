package com.sonocar.app.network

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.OkHttpClient
import okhttp3.Request
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

data class DecodedVinResult(
    val vin: String,
    val year: String,
    val make: String,
    val model: String,
    val trim: String,
    val engine: String
)

data class VehicleRecall(
    val campaignNumber: String,
    val reportDate: String,
    val component: String,
    val summary: String,
    val consequence: String,
    val remedy: String
)

class NhtsaClient {

    private val client = OkHttpClient.Builder()
        .connectTimeout(6, TimeUnit.SECONDS)
        .readTimeout(8, TimeUnit.SECONDS)
        .build()

    private val json = Json { ignoreUnknownKeys = true }

    fun isValidVin(vin: String): Boolean {
        val clean = vin.trim().uppercase()
        return Regex("^[A-HJ-NPR-Z0-9]{17}$").matches(clean)
    }

    suspend fun decodeVin(vin: String): Result<DecodedVinResult> = withContext(Dispatchers.IO) {
        runCatching {
            val clean = vin.trim().uppercase()
            require(isValidVin(clean)) {
                "Enter a valid 17-character VIN (letters and digits, excluding I, O, Q)."
            }
            val url = "https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValuesExtended/${encode(clean)}?format=json"
            val req = Request.Builder().url(url).addHeader("Accept", "application/json").get().build()
            val body = client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) throw IllegalStateException("VPIC returned HTTP ${resp.code}")
                resp.body?.string().orEmpty()
            }

            val root = json.parseToJsonElement(body).jsonObject
            val row = root["Results"]?.jsonArray?.firstOrNull()?.jsonObject
                ?: throw IllegalStateException("No VIN record returned by NHTSA VPIC.")

            val rawMake = row["Make"]?.jsonPrimitive?.contentOrNull?.trim().orEmpty()
            val model = row["Model"]?.jsonPrimitive?.contentOrNull?.trim().orEmpty()
            val year = row["ModelYear"]?.jsonPrimitive?.contentOrNull?.trim().orEmpty()
            require(rawMake.isNotEmpty() && year.isNotEmpty()) {
                "VIN decoded without recognizable Make or Year."
            }

            val trim = row["Trim"]?.jsonPrimitive?.contentOrNull?.trim().orEmpty()
                .ifEmpty { row["Series"]?.jsonPrimitive?.contentOrNull?.trim().orEmpty() }
            val dispL = row["DisplacementL"]?.jsonPrimitive?.contentOrNull?.trim().orEmpty()
            val cyl = row["EngineCylinders"]?.jsonPrimitive?.contentOrNull?.trim().orEmpty()
            val turbo = row["Turbo"]?.jsonPrimitive?.contentOrNull?.trim().orEmpty().lowercase()
            val engineModel = row["EngineModel"]?.jsonPrimitive?.contentOrNull?.trim().orEmpty()

            val engineParts = mutableListOf<String>()
            if (dispL.isNotEmpty()) {
                val parsed = dispL.toDoubleOrNull()
                engineParts.add(if (parsed != null) String.format("%.1fL", parsed) else "${dispL}L")
            }
            if (turbo.contains("yes") || turbo.contains("twin") || turbo.contains("bi")) {
                engineParts.add("Biturbo")
            }
            if (cyl.isNotEmpty()) {
                engineParts.add("V$cyl")
            }
            if (engineModel.isNotEmpty()) {
                engineParts.add("($engineModel)")
            }

            DecodedVinResult(
                vin = clean,
                year = year,
                make = formatMake(rawMake),
                model = model,
                trim = trim,
                engine = engineParts.joinToString(" ")
            )
        }
    }

    suspend fun fetchRecalls(
        vin: String = "",
        make: String,
        model: String,
        year: String
    ): List<VehicleRecall> = withContext(Dispatchers.IO) {
        runCatching {
            var resolvedMake = make.trim()
            var resolvedModel = model.trim()
            var yearInt = year.trim().toIntOrNull()

            if (isValidVin(vin)) {
                decodeVin(vin).getOrNull()?.let { decoded ->
                    if (decoded.make.isNotEmpty()) resolvedMake = decoded.make
                    if (decoded.model.isNotEmpty()) resolvedModel = decoded.model
                    decoded.year.toIntOrNull()?.let { yearInt = it }
                }
            }

            val validYear = yearInt
            if (resolvedMake.isEmpty() || resolvedModel.isEmpty() || validYear == null || validYear < 1900) {
                return@runCatching emptyList()
            }

            val candidates = linkedSetOf<String>()
            val officials = fetchOfficialModels(resolvedMake, validYear)
            matchOfficialModel(resolvedModel, officials)?.let { candidates.add(it) }
            candidates.add(resolvedModel)
            if (resolvedModel.contains(" ")) {
                candidates.add(resolvedModel.replace(Regex("\\s+"), ""))
            }
            val normUpper = resolvedModel.uppercase().replace(Regex("\\s+"), "")
            if (normUpper == "CL600") {
                candidates.add("CL-CLASS")
                candidates.add("CL600")
            }

            for (cand in candidates) {
                val url = "https://api.nhtsa.gov/recalls/recallsByVehicle?make=${encode(resolvedMake)}&model=${encode(cand)}&modelYear=$yearInt"
                val req = Request.Builder().url(url).addHeader("Accept", "application/json").get().build()
                val raw = client.newCall(req).execute().use { resp -> resp.body?.string().orEmpty() }
                if (raw.isBlank()) continue
                val results = runCatching {
                    json.parseToJsonElement(raw).jsonObject["results"]?.jsonArray
                }.getOrNull()
                if (results != null && results.isNotEmpty()) {
                    return@runCatching results.map { elem ->
                        val obj = elem.jsonObject
                        VehicleRecall(
                            campaignNumber = obj["NHTSACampaignNumber"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                            reportDate = obj["ReportReceivedDate"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                            component = obj["Component"]?.jsonPrimitive?.contentOrNull ?: "General",
                            summary = obj["Summary"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                            consequence = obj["Consequence"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                            remedy = obj["Remedy"]?.jsonPrimitive?.contentOrNull.orEmpty()
                        )
                    }
                }
            }
            emptyList()
        }.getOrDefault(emptyList())
    }

    private fun fetchOfficialModels(make: String, year: Int): List<String> {
        return runCatching {
            val url = "https://api.nhtsa.gov/vehicles/models?make=${encode(make)}&modelYear=$year&max=100"
            val req = Request.Builder().url(url).addHeader("Accept", "application/json").get().build()
            val body = client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return emptyList()
                resp.body?.string().orEmpty()
            }
            val arr = json.parseToJsonElement(body).jsonObject["results"]?.jsonArray ?: return emptyList()
            arr.mapNotNull { it.jsonObject["vehicleModel"]?.jsonPrimitive?.contentOrNull?.trim() }
                .filter { it.isNotEmpty() }
        }.getOrDefault(emptyList())
    }

    private fun matchOfficialModel(userModel: String, officialModels: List<String>): String? {
        val u = userModel.trim().uppercase().replace(Regex("\\s+"), " ")
        val uCompact = u.replace(" ", "")
        return officialModels
            .sortedByDescending { it.length }
            .firstOrNull { raw ->
                val o = raw.uppercase().replace(Regex("\\s+"), " ")
                val oCompact = o.replace(" ", "")
                u == o || u.startsWith("$o ") || uCompact == oCompact
            }
    }

    private fun formatMake(raw: String): String {
        val u = raw.trim().uppercase()
        if (u == "MERCEDES-BENZ") return "Mercedes-Benz"
        if (u == "BMW") return "BMW"
        return raw.trim().lowercase().split(Regex("\\s+"))
            .joinToString(" ") { w -> w.replaceFirstChar { ch -> ch.uppercase() } }
    }

    private fun encode(v: String): String = URLEncoder.encode(v, "UTF-8")
}
