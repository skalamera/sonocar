package com.sonocar.app.data

import android.content.ContentResolver
import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import com.sonocar.app.model.DiagnosticSession
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.io.File
import java.io.FileOutputStream

class SessionRepository(context: Context) {

    private val filesDir = context.filesDir
    private val sessionsFile = File(filesDir, "sessions.json")
    private val recordingsDir = File(filesDir, "recordings").apply { mkdirs() }
    private val thumbnailsDir = File(filesDir, "thumbnails").apply { mkdirs() }
    private val filteredAudioDir = File(filesDir, "filtered_audio").apply { mkdirs() }

    private val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
        prettyPrint = false
    }

    private val ioLock = Any()

    fun loadSessions(): List<DiagnosticSession> = synchronized(ioLock) {
        if (!sessionsFile.exists()) return emptyList()
        return runCatching {
            val raw = sessionsFile.readText()
            if (raw.isBlank()) emptyList()
            else json.decodeFromString<List<DiagnosticSession>>(raw)
                .sortedByDescending { it.createdAtMs }
        }.getOrDefault(emptyList())
    }

    fun upsertSession(session: DiagnosticSession): List<DiagnosticSession> = synchronized(ioLock) {
        val current = loadSessions().filterNot { it.id == session.id }.toMutableList()
        current.add(0, session)
        val sorted = current.sortedByDescending { it.createdAtMs }
        persistAtomic(sorted)
        sorted
    }

    fun deleteSession(sessionId: String): List<DiagnosticSession> = synchronized(ioLock) {
        val existing = loadSessions()
        val target = existing.firstOrNull { it.id == sessionId }
        if (target != null) {
            runCatching { File(target.videoFilePath).delete() }
            target.filteredAudioPath?.let { path -> runCatching { File(path).delete() } }
            target.thumbnailPath?.let { path -> runCatching { File(path).delete() } }
            target.extraAttachments.forEach { att ->
                if (att.filePath.isNotBlank()) runCatching { File(att.filePath).delete() }
            }
            target.chatMessages.flatMap { it.attachments }.forEach { att ->
                if (att.filePath.isNotBlank()) runCatching { File(att.filePath).delete() }
            }
        }
        val remaining = existing.filterNot { it.id == sessionId }
        persistAtomic(remaining)
        remaining
    }

    fun importAttachmentUri(contentResolver: ContentResolver, uri: Uri, attachmentId: String): Triple<File, String, Boolean> {
        val mime = contentResolver.getType(uri)?.lowercase().orEmpty()
        var displayName = ""
        runCatching {
            contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idx >= 0) displayName = cursor.getString(idx).orEmpty()
                }
            }
        }
        val nameExt = displayName.substringAfterLast('.', "").lowercase()
        val isAudio = mime.startsWith("audio/") || nameExt in setOf("m4a", "mp3", "wav", "wave", "ogg", "oga", "opus", "flac", "aac", "amr", "weba")
        val ext = when {
            nameExt in setOf("mp4", "m4v", "mov", "mkv", "3gp", "webm", "m4a", "mp3", "wav", "ogg", "oga", "opus", "flac", "aac", "amr") -> nameExt
            isAudio -> "m4a"
            else -> "mp4"
        }
        recordingsDir.mkdirs()
        val dest = File(recordingsDir, "att_$attachmentId.$ext")
        contentResolver.openInputStream(uri)?.use { input ->
            FileOutputStream(dest).use { output ->
                input.copyTo(output, bufferSize = 64 * 1024)
            }
        } ?: throw IllegalStateException("Unable to read selected attachment file")
        val finalName = displayName.ifBlank { "attachment.$ext" }
        return Triple(dest, finalName, isAudio)
    }

    fun createRecordingFile(sessionId: String): File {
        recordingsDir.mkdirs()
        return File(recordingsDir, "$sessionId.mp4")
    }

    fun createAudioRecordingFile(sessionId: String): File {
        recordingsDir.mkdirs()
        return File(recordingsDir, "$sessionId.m4a")
    }

    fun createThumbnailFile(sessionId: String): File {
        thumbnailsDir.mkdirs()
        return File(thumbnailsDir, "$sessionId.jpg")
    }

    fun createFilteredAudioFile(sessionId: String): File {
        filteredAudioDir.mkdirs()
        return File(filteredAudioDir, "$sessionId.wav")
    }

    fun importVideoUri(contentResolver: ContentResolver, uri: Uri, sessionId: String): File {
        return importMediaUri(contentResolver, uri, sessionId).first
    }

    fun importMediaUri(contentResolver: ContentResolver, uri: Uri, sessionId: String): Pair<File, Boolean> {
        val mime = contentResolver.getType(uri)?.lowercase().orEmpty()
        var displayName = ""
        runCatching {
            contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idx >= 0) displayName = cursor.getString(idx).orEmpty()
                }
            }
        }
        val nameExt = displayName.substringAfterLast('.', "").lowercase()
        val isAudio = mime.startsWith("audio/") || nameExt in setOf("m4a", "mp3", "wav", "wave", "ogg", "oga", "opus", "flac", "aac", "amr", "weba")
        val ext = when {
            nameExt in setOf("mp4", "m4v", "mov", "mkv", "3gp", "webm", "m4a", "mp3", "wav", "ogg", "oga", "opus", "flac", "aac", "amr") -> nameExt
            mime == "audio/mpeg" -> "mp3"
            mime == "audio/wav" || mime == "audio/x-wav" || mime == "audio/wave" -> "wav"
            mime == "audio/ogg" || mime == "audio/opus" -> "ogg"
            mime == "audio/flac" -> "flac"
            mime == "audio/aac" -> "aac"
            mime == "audio/mp4" || mime == "audio/x-m4a" -> "m4a"
            mime == "audio/webm" -> "webm"
            mime == "video/quicktime" -> "mov"
            mime.isNotBlank() -> MimeTypeMap.getSingleton().getExtensionFromMimeType(mime)?.lowercase()
                ?: if (isAudio) "m4a" else "mp4"
            isAudio -> "m4a"
            else -> "mp4"
        }
        recordingsDir.mkdirs()
        val dest = File(recordingsDir, "$sessionId.$ext")
        contentResolver.openInputStream(uri)?.use { input ->
            FileOutputStream(dest).use { output ->
                input.copyTo(output, bufferSize = 64 * 1024)
            }
        } ?: throw IllegalStateException("Unable to read selected media file")
        return dest to isAudio
    }

    private fun persistAtomic(sessions: List<DiagnosticSession>) {
        val tmpFile = File(filesDir, "sessions.json.tmp")
        tmpFile.writeText(json.encodeToString(sessions))
        if (!tmpFile.renameTo(sessionsFile)) {
            sessionsFile.writeText(tmpFile.readText())
            tmpFile.delete()
        }
    }
}
