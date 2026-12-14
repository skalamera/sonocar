package com.sonocar.app.data

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.sonocar.app.model.VehicleProfile
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class SettingsRepository(context: Context) {

    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    fun getApiKey(): String {
        val cipherB64 = prefs.getString(KEY_API_KEY_ENC, null)
        val ivB64 = prefs.getString(KEY_API_KEY_IV, null)
        if (!cipherB64.isNullOrBlank() && !ivB64.isNullOrBlank()) {
            val decrypted = runCatching { decryptWithKeystore(cipherB64, ivB64) }.getOrNull()
            if (decrypted != null) return decrypted
        }
        return prefs.getString(KEY_API_KEY_FALLBACK, "") ?: ""
    }

    fun saveApiKey(rawKey: String) {
        val trimmed = rawKey.trim()
        if (trimmed.isEmpty()) {
            prefs.edit()
                .remove(KEY_API_KEY_ENC)
                .remove(KEY_API_KEY_IV)
                .remove(KEY_API_KEY_FALLBACK)
                .apply()
            return
        }
        val encrypted = runCatching { encryptWithKeystore(trimmed) }.getOrNull()
        if (encrypted != null) {
            prefs.edit()
                .putString(KEY_API_KEY_ENC, encrypted.first)
                .putString(KEY_API_KEY_IV, encrypted.second)
                .remove(KEY_API_KEY_FALLBACK)
                .apply()
        } else {
            prefs.edit()
                .putString(KEY_API_KEY_FALLBACK, trimmed)
                .apply()
        }
    }

    fun hasApiKey(): Boolean = getApiKey().isNotBlank()

    fun getSelectedModel(): String {
        return prefs.getString(KEY_MODEL, DEFAULT_MODEL) ?: DEFAULT_MODEL
    }

    fun saveSelectedModel(model: String) {
        prefs.edit().putString(KEY_MODEL, model).apply()
    }

    fun getGarageVehicles(): List<VehicleProfile> {
        val raw = prefs.getString(KEY_GARAGE_VEHICLES, null)
        if (!raw.isNullOrBlank()) {
            val parsed = runCatching { json.decodeFromString<List<VehicleProfile>>(raw) }.getOrNull()
            if (parsed != null) return parsed
        }
        // Migrate legacy single default vehicle if present
        val legacyRaw = prefs.getString(KEY_DEFAULT_VEHICLE, null)
        if (!legacyRaw.isNullOrBlank()) {
            val legacy = runCatching { json.decodeFromString<VehicleProfile>(legacyRaw) }.getOrNull()
            if (legacy != null && legacy.displayName() != "Unspecified Vehicle") {
                val migrated = legacy.copy(id = legacy.id.ifBlank { UUID.randomUUID().toString() })
                saveGarageVehicles(listOf(migrated))
                saveActiveVehicleId(migrated.id)
                return listOf(migrated)
            }
        }
        return emptyList()
    }

    fun saveGarageVehicles(vehicles: List<VehicleProfile>) {
        prefs.edit().putString(KEY_GARAGE_VEHICLES, json.encodeToString(vehicles)).apply()
    }

    fun getActiveVehicleId(): String? = prefs.getString(KEY_ACTIVE_VEHICLE_ID, null)

    fun saveActiveVehicleId(id: String?) {
        prefs.edit().apply {
            if (id.isNullOrBlank()) remove(KEY_ACTIVE_VEHICLE_ID)
            else putString(KEY_ACTIVE_VEHICLE_ID, id)
        }.apply()
    }

    fun getActiveVehicle(): VehicleProfile {
        val list = getGarageVehicles()
        if (list.isEmpty()) return VehicleProfile()
        val activeId = getActiveVehicleId()
        return list.firstOrNull { it.id == activeId } ?: list.first()
    }

    fun getDefaultVehicle(): VehicleProfile = getActiveVehicle()

    fun saveDefaultVehicle(vehicle: VehicleProfile) {
        val existing = getGarageVehicles().toMutableList()
        val targetId = vehicle.id.ifBlank { UUID.randomUUID().toString() }
        val normalized = vehicle.copy(id = targetId)
        val idx = existing.indexOfFirst { it.id == targetId }
        if (idx >= 0) existing[idx] = normalized else existing.add(0, normalized)
        saveGarageVehicles(existing)
        saveActiveVehicleId(targetId)
    }

    fun getLastActiveMs(): Long = prefs.getLong(KEY_LAST_ACTIVE_MS, 0L)

    fun updateLastActiveMs(nowMs: Long = System.currentTimeMillis()) {
        prefs.edit().putLong(KEY_LAST_ACTIVE_MS, nowMs).apply()
    }

    fun shouldShowIntro(nowMs: Long = System.currentTimeMillis()): Boolean {
        val last = getLastActiveMs()
        if (last <= 0L) return true
        return (nowMs - last) >= INTRO_COOLDOWN_MS
    }

    private fun getOrCreateKey(): SecretKey {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        val existing = (keyStore.getEntry(KEYSTORE_ALIAS, null) as? KeyStore.SecretKeyEntry)?.secretKey
        if (existing != null) return existing

        val keyGenerator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        val spec = KeyGenParameterSpec.Builder(
            KEYSTORE_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        keyGenerator.init(spec)
        return keyGenerator.generateKey()
    }

    private fun encryptWithKeystore(plaintext: String): Pair<String, String> {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
        val cipherBytes = cipher.doFinal(plaintext.toByteArray(Charsets.UTF_8))
        val ivBytes = cipher.iv
        return Base64.encodeToString(cipherBytes, Base64.NO_WRAP) to
            Base64.encodeToString(ivBytes, Base64.NO_WRAP)
    }

    private fun decryptWithKeystore(cipherB64: String, ivB64: String): String {
        val cipherBytes = Base64.decode(cipherB64, Base64.NO_WRAP)
        val ivBytes = Base64.decode(ivB64, Base64.NO_WRAP)
        val cipher = Cipher.getInstance(TRANSFORMATION)
        val spec = GCMParameterSpec(128, ivBytes)
        cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), spec)
        return String(cipher.doFinal(cipherBytes), Charsets.UTF_8)
    }

    companion object {
        const val MODEL_HYDROGEN = "gemini-4-hydrogen"
        const val MODEL_NEON = "gemini-4-neon"
        const val DEFAULT_MODEL = MODEL_HYDROGEN

        private const val PREFS_NAME = "sonocar_settings"
        private const val KEY_API_KEY_ENC = "gemini_api_key_enc"
        private const val KEY_API_KEY_IV = "gemini_api_key_iv"
        private const val KEY_API_KEY_FALLBACK = "gemini_api_key_raw"
        private const val KEY_MODEL = "selected_model"
        private const val KEY_DEFAULT_VEHICLE = "default_vehicle"
        private const val KEY_GARAGE_VEHICLES = "garage_vehicles_json"
        private const val KEY_ACTIVE_VEHICLE_ID = "active_vehicle_id"
        private const val KEY_LAST_ACTIVE_MS = "last_active_ms"
        private const val INTRO_COOLDOWN_MS = 15L * 60L * 1000L
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val KEYSTORE_ALIAS = "sonocar_api_key_aes"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
    }
}
