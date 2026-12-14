package com.sonocar.app.data

import android.content.ContentResolver
import android.content.Context
import android.net.Uri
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
        }
        val remaining = existing.filterNot { it.id == sessionId }
        persistAtomic(remaining)
        remaining
    }

    fun createRecordingFile(sessionId: String): File {
        recordingsDir.mkdirs()
        return File(recordingsDir, "$sessionId.mp4")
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
        val dest = createRecordingFile(sessionId)
        contentResolver.openInputStream(uri)?.use { input ->
            FileOutputStream(dest).use { output ->
                input.copyTo(output, bufferSize = 64 * 1024)
            }
        } ?: throw IllegalStateException("Unable to read selected video file")
        return dest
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
