package com.sonocar.app.audio

import android.graphics.Bitmap
import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import com.sonocar.app.model.AcousticTelemetry
import com.sonocar.app.model.isAudioFilePath
import java.io.File
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder

object AudioAnalyzer {

    private const val MAX_ANALYZE_SECONDS = 60

    data class DecodedPcm(
        val samples: FloatArray,
        val sampleRateHz: Int
    )

    fun extractMonoPcm(videoFile: File): DecodedPcm {
        if (!videoFile.exists() || videoFile.length() == 0L) {
            return DecodedPcm(FloatArray(0), 44100)
        }

        val extractor = MediaExtractor()
        var codec: MediaCodec? = null
        try {
            extractor.setDataSource(videoFile.absolutePath)
            var audioTrackIndex = -1
            var inputFormat: MediaFormat? = null
            for (i in 0 until extractor.trackCount) {
                val format = extractor.getTrackFormat(i)
                val mime = format.getString(MediaFormat.KEY_MIME) ?: continue
                if (mime.startsWith("audio/")) {
                    audioTrackIndex = i
                    inputFormat = format
                    break
                }
            }

            if (audioTrackIndex < 0 || inputFormat == null) {
                return DecodedPcm(FloatArray(0), 44100)
            }

            extractor.selectTrack(audioTrackIndex)
            val mime = inputFormat.getString(MediaFormat.KEY_MIME)!!
            var sampleRate = if (inputFormat.containsKey(MediaFormat.KEY_SAMPLE_RATE)) {
                inputFormat.getInteger(MediaFormat.KEY_SAMPLE_RATE)
            } else {
                44100
            }
            var channelCount = if (inputFormat.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) {
                inputFormat.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
            } else {
                1
            }
            var pcmEncoding = AudioFormat.ENCODING_PCM_16BIT

            val maxMonoSamples = sampleRate * MAX_ANALYZE_SECONDS
            val monoList = FloatArray(minOf(maxMonoSamples, sampleRate * 35))
            var collected = 0
            var bufferCapacity = monoList.size
            var dynamicBuffer = monoList

            // Uncompressed WAV / raw PCM path (no MediaCodec needed)
            if (mime.equals("audio/raw", ignoreCase = true)) {
                val safeChannels = channelCount.coerceAtLeast(1)
                val rawEnc = if (inputFormat.containsKey(MediaFormat.KEY_PCM_ENCODING)) {
                    inputFormat.getInteger(MediaFormat.KEY_PCM_ENCODING)
                } else {
                    AudioFormat.ENCODING_PCM_16BIT
                }
                val chunk = ByteBuffer.allocateDirect(64 * 1024).order(ByteOrder.LITTLE_ENDIAN)
                while (collected < maxMonoSamples) {
                    chunk.clear()
                    val bytesRead = extractor.readSampleData(chunk, 0)
                    if (bytesRead <= 0) break
                    chunk.position(0)
                    chunk.limit(bytesRead)
                    if (rawEnc == AudioFormat.ENCODING_PCM_FLOAT) {
                        val floatBuf = chunk.asFloatBuffer()
                        val frameCount = floatBuf.remaining() / safeChannels
                        for (f in 0 until frameCount) {
                            var sum = 0f
                            for (c in 0 until safeChannels) sum += floatBuf.get()
                            if (collected >= bufferCapacity) {
                                bufferCapacity = (bufferCapacity * 2).coerceAtMost(maxMonoSamples)
                                if (collected >= bufferCapacity) break
                                dynamicBuffer = dynamicBuffer.copyOf(bufferCapacity)
                            }
                            dynamicBuffer[collected++] = (sum / safeChannels).coerceIn(-1f, 1f)
                        }
                    } else {
                        val shortBuf = chunk.asShortBuffer()
                        val frameCount = shortBuf.remaining() / safeChannels
                        for (f in 0 until frameCount) {
                            var sum = 0f
                            for (c in 0 until safeChannels) sum += shortBuf.get() / 32768f
                            if (collected >= bufferCapacity) {
                                bufferCapacity = (bufferCapacity * 2).coerceAtMost(maxMonoSamples)
                                if (collected >= bufferCapacity) break
                                dynamicBuffer = dynamicBuffer.copyOf(bufferCapacity)
                            }
                            dynamicBuffer[collected++] = (sum / safeChannels).coerceIn(-1f, 1f)
                        }
                    }
                    extractor.advance()
                }
                val trimmed = if (collected == dynamicBuffer.size) dynamicBuffer else dynamicBuffer.copyOf(collected)
                return DecodedPcm(trimmed, sampleRate)
            }

            codec = MediaCodec.createDecoderByType(mime)
            codec.configure(inputFormat, null, null, 0)
            codec.start()

            val bufferInfo = MediaCodec.BufferInfo()
            var inputDone = false
            var outputDone = false
            val timeoutUs = 10_000L

            while (!outputDone && collected < maxMonoSamples) {
                if (!inputDone) {
                    val inIndex = codec.dequeueInputBuffer(timeoutUs)
                    if (inIndex >= 0) {
                        val inBuf = codec.getInputBuffer(inIndex)!!
                        val sampleSize = extractor.readSampleData(inBuf, 0)
                        if (sampleSize < 0) {
                            codec.queueInputBuffer(
                                inIndex,
                                0,
                                0,
                                0L,
                                MediaCodec.BUFFER_FLAG_END_OF_STREAM
                            )
                            inputDone = true
                        } else {
                            codec.queueInputBuffer(
                                inIndex,
                                0,
                                sampleSize,
                                extractor.sampleTime,
                                0
                            )
                            extractor.advance()
                        }
                    }
                }

                val outIndex = codec.dequeueOutputBuffer(bufferInfo, timeoutUs)
                when {
                    outIndex == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
                        val outFmt = codec.outputFormat
                        if (outFmt.containsKey(MediaFormat.KEY_SAMPLE_RATE)) {
                            sampleRate = outFmt.getInteger(MediaFormat.KEY_SAMPLE_RATE)
                        }
                        if (outFmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) {
                            channelCount = outFmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
                        }
                        if (outFmt.containsKey(MediaFormat.KEY_PCM_ENCODING)) {
                            pcmEncoding = outFmt.getInteger(MediaFormat.KEY_PCM_ENCODING)
                        }
                    }
                    outIndex >= 0 -> {
                        val outBuf = codec.getOutputBuffer(outIndex)
                        if (outBuf != null && bufferInfo.size > 0) {
                            outBuf.position(bufferInfo.offset)
                            outBuf.limit(bufferInfo.offset + bufferInfo.size)
                            outBuf.order(ByteOrder.LITTLE_ENDIAN)

                            val safeChannels = channelCount.coerceAtLeast(1)
                            if (pcmEncoding == AudioFormat.ENCODING_PCM_FLOAT) {
                                val floatBuf = outBuf.asFloatBuffer()
                                val totalFloats = floatBuf.remaining()
                                val frameCount = totalFloats / safeChannels
                                for (f in 0 until frameCount) {
                                    var sum = 0f
                                    for (c in 0 until safeChannels) {
                                        sum += floatBuf.get()
                                    }
                                    if (collected >= bufferCapacity) {
                                        bufferCapacity = (bufferCapacity * 2).coerceAtMost(maxMonoSamples)
                                        if (collected >= bufferCapacity) break
                                        dynamicBuffer = dynamicBuffer.copyOf(bufferCapacity)
                                    }
                                    dynamicBuffer[collected++] = (sum / safeChannels).coerceIn(-1f, 1f)
                                }
                            } else {
                                val shortBuf = outBuf.asShortBuffer()
                                val totalShorts = shortBuf.remaining()
                                val frameCount = totalShorts / safeChannels
                                for (f in 0 until frameCount) {
                                    var sum = 0f
                                    for (c in 0 until safeChannels) {
                                        sum += shortBuf.get() / 32768f
                                    }
                                    if (collected >= bufferCapacity) {
                                        bufferCapacity = (bufferCapacity * 2).coerceAtMost(maxMonoSamples)
                                        if (collected >= bufferCapacity) break
                                        dynamicBuffer = dynamicBuffer.copyOf(bufferCapacity)
                                    }
                                    dynamicBuffer[collected++] = (sum / safeChannels).coerceIn(-1f, 1f)
                                }
                            }
                        }
                        codec.releaseOutputBuffer(outIndex, false)
                        if ((bufferInfo.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) {
                            outputDone = true
                        }
                    }
                }
            }

            val trimmed = if (collected == dynamicBuffer.size) dynamicBuffer else dynamicBuffer.copyOf(collected)
            return DecodedPcm(trimmed, sampleRate)
        } catch (_: Exception) {
            return DecodedPcm(FloatArray(0), 44100)
        } finally {
            runCatching { codec?.stop() }
            runCatching { codec?.release() }
            runCatching { extractor.release() }
        }
    }

    fun analyzeVideoAudio(videoFile: File, applyWindFilter: Boolean = false): AcousticTelemetry {
        val pcm = extractMonoPcm(videoFile)
        val quality = AudioWindFilter.assessAudioQuality(pcm.samples, pcm.sampleRateHz)
        val targetSamples = if (applyWindFilter && pcm.samples.isNotEmpty()) {
            AudioWindFilter.applyRoadWindFilter(pcm.samples, pcm.sampleRateHz)
        } else {
            pcm.samples
        }
        return FftMath.analyzePcm(targetSamples, pcm.sampleRateHz).copy(
            windFilterApplied = applyWindFilter && pcm.samples.isNotEmpty(),
            windClippingDetected = quality.severity == WindSeverity.SEVERE
        )
    }

    fun extractThumbnail(videoFile: File, outputFile: File): String? {
        if (!videoFile.exists() || isAudioFilePath(videoFile.absolutePath)) return null
        val retriever = MediaMetadataRetriever()
        return try {
            retriever.setDataSource(videoFile.absolutePath)
            val bitmap = retriever.getFrameAtTime(500_000L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
                ?: retriever.frameAtTime
                ?: return null
            outputFile.parentFile?.mkdirs()
            FileOutputStream(outputFile).use { out ->
                bitmap.compress(Bitmap.CompressFormat.JPEG, 82, out)
            }
            bitmap.recycle()
            outputFile.absolutePath
        } catch (_: Exception) {
            null
        } finally {
            runCatching { retriever.release() }
        }
    }

    fun extractDurationMs(videoFile: File): Long {
        if (!videoFile.exists()) return 0L
        val retriever = MediaMetadataRetriever()
        return try {
            retriever.setDataSource(videoFile.absolutePath)
            retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L
        } catch (_: Exception) {
            0L
        } finally {
            runCatching { retriever.release() }
        }
    }
}
