package com.sonocar.app.network

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.util.concurrent.TimeUnit

data class WorkshopSnippet(
    val sourcePath: String,
    val chunkIndex: Int,
    val content: String,
    val similarity: Double,
    val url: String? = null
)

data class CharmManualMatch(
    val label: String,
    val url: String
)

data class WorkshopKeysResult(
    val configured: Boolean,
    val keys: List<String>,
    val error: String? = null
)

class WorkshopClient {

    private val client = OkHttpClient.Builder()
        .connectTimeout(6, TimeUnit.SECONDS)
        .readTimeout(18, TimeUnit.SECONDS)
        .build()

    private val json = Json { ignoreUnknownKeys = true }

    suspend fun listLibraryKeys(): WorkshopKeysResult = withContext(Dispatchers.IO) {
        runCatching {
            val req = Request.Builder()
                .url("$SONOCAR_WEB_BASE/api/workshop/keys")
                .get()
                .build()
            val body = client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    throw IllegalStateException("HTTP ${resp.code}")
                }
                resp.body?.string().orEmpty()
            }
            val root = json.parseToJsonElement(body).jsonObject
            val configured = root["configured"]?.jsonPrimitive?.booleanOrNull ?: false
            val keys = root["keys"]?.jsonArray?.mapNotNull {
                it.jsonPrimitive.contentOrNull?.trim()?.takeIf { k -> k.isNotEmpty() }
            }.orEmpty()
            val err = root["error"]?.jsonPrimitive?.contentOrNull
            WorkshopKeysResult(configured = configured, keys = keys, error = err)
        }.getOrElse { err ->
            WorkshopKeysResult(configured = false, keys = emptyList(), error = err.message)
        }
    }

    suspend fun searchChunks(
        libraryKey: String,
        query: String,
        matchCount: Int = 6
    ): List<WorkshopSnippet> = withContext(Dispatchers.IO) {
        val key = libraryKey.trim()
        val q = query.trim()
        if (key.isEmpty() || q.isEmpty()) return@withContext emptyList()

        runCatching {
            val payload = buildJsonObject {
                put("libraryKey", key)
                put("query", q)
                put("matchCount", matchCount)
            }.toString()

            val req = Request.Builder()
                .url("$SONOCAR_WEB_BASE/api/workshop/search")
                .post(payload.toRequestBody(JSON_MEDIA))
                .build()

            val body = client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@runCatching emptyList()
                resp.body?.string().orEmpty()
            }

            val root = json.parseToJsonElement(body).jsonObject
            val snippetsArr = root["snippets"]?.jsonArray ?: return@runCatching emptyList()
            snippetsArr.mapNotNull { elem ->
                val obj = elem.jsonObject
                val content = obj["content"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                WorkshopSnippet(
                    sourcePath = obj["source_path"]?.jsonPrimitive?.contentOrNull ?: "workshop",
                    chunkIndex = obj["chunk_index"]?.jsonPrimitive?.intOrNull ?: 0,
                    content = content,
                    similarity = obj["similarity"]?.jsonPrimitive?.doubleOrNull ?: 0.0,
                    url = obj["url"]?.jsonPrimitive?.contentOrNull
                )
            }
        }.getOrDefault(emptyList())
    }

    suspend fun lookupCharmManuals(
        make: String,
        year: String,
        model: String
    ): List<CharmManualMatch> = withContext(Dispatchers.IO) {
        val m = make.trim()
        val y = year.trim()
        if (m.isEmpty() || y.isEmpty()) return@withContext emptyList()

        runCatching {
            val enc = { s: String -> URLEncoder.encode(s, StandardCharsets.UTF_8.name()) }
            val url = "$SONOCAR_WEB_BASE/api/workshop/charm-lookup?make=${enc(m)}&year=${enc(y)}&model=${enc(model.trim())}"
            val req = Request.Builder().url(url).get().build()
            val body = client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@runCatching emptyList()
                resp.body?.string().orEmpty()
            }
            val matches = json.parseToJsonElement(body).jsonObject["matches"]?.jsonArray ?: return@runCatching emptyList()
            matches.mapNotNull { elem ->
                val obj = elem.jsonObject
                val label = obj["label"]?.jsonPrimitive?.contentOrNull?.trim() ?: return@mapNotNull null
                val manualUrl = obj["url"]?.jsonPrimitive?.contentOrNull?.trim() ?: return@mapNotNull null
                CharmManualMatch(label = label, url = manualUrl)
            }
        }.getOrDefault(emptyList())
    }

    companion object {
        private const val SONOCAR_WEB_BASE = "https://sonocar.vercel.app"
        private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()
    }
}
