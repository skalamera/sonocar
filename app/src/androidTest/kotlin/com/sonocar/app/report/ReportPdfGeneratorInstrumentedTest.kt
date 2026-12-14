package com.sonocar.app.report

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import androidx.core.content.FileProvider
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.sonocar.app.model.AcousticTelemetry
import com.sonocar.app.model.CaptureContext
import com.sonocar.app.model.ChatMessage
import com.sonocar.app.model.DiagnosticReport
import com.sonocar.app.model.DiagnosticSession
import com.sonocar.app.model.DrivingCondition
import com.sonocar.app.model.PeakAcousticEvent
import com.sonocar.app.model.ProbableCause
import com.sonocar.app.model.RecordingZone
import com.sonocar.app.model.TimelineMoment
import com.sonocar.app.model.TroubleshootingStep
import com.sonocar.app.model.UrgencyLevel
import com.sonocar.app.model.VehicleProfile
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.io.FileOutputStream

@RunWith(AndroidJUnit4::class)
class ReportPdfGeneratorInstrumentedTest {

    @Test
    fun generatePdf_rendersMultiPagePdfAndResolvesFileProviderUri() {
        val context = ApplicationProvider.getApplicationContext<android.content.Context>()

        val thumbFile = File(context.cacheDir, "test_thumb.jpg")
        val bmp = Bitmap.createBitmap(160, 120, Bitmap.Config.ARGB_8888)
        Canvas(bmp).drawColor(Color.rgb(0, 140, 180))
        FileOutputStream(thumbFile).use { fos ->
            bmp.compress(Bitmap.CompressFormat.JPEG, 85, fos)
        }
        bmp.recycle()

        val session = DiagnosticSession(
            id = "inst-sess-1",
            createdAtMs = 1797206400000L,
            videoFilePath = "/tmp/clip.mp4",
            thumbnailPath = thumbFile.absolutePath,
            vehicle = VehicleProfile(
                year = "2018",
                make = "Toyota",
                model = "RAV4",
                engine = "2.5L I4",
                mileage = "88,400"
            ),
            context = CaptureContext(
                zone = RecordingZone.UNDERBODY_EXHAUST,
                conditions = listOf(DrivingCondition.ACCELERATING, DrivingCondition.UPHILL_LOAD),
                notes = "Metallic buzz under load going uphill at ~2,400 RPM.",
                windFilterEnabled = true
            ),
            telemetry = AcousticTelemetry(
                durationMs = 14200L,
                sampleRateHz = 48000,
                peakDbFs = -5.4f,
                rmsDbFs = -18.2f,
                dominantFrequencyHz = 2140.0,
                secondaryPeakHz = 890.0,
                spectralCentroidHz = 1810.0,
                lowBandRatio = 0.21f,
                midBandRatio = 0.54f,
                highBandRatio = 0.25f,
                estimatedPulseHz = 10.5,
                estimatedBpm = 630.0,
                isRhythmic = true,
                acousticCharacter = "Metallic resonance buzz",
                waveformEnvelope = List(64) { idx -> if (idx % 3 == 0) 0.85f else 0.3f },
                spectrumBands = List(32) { idx -> if (idx == 17) 0.95f else 0.25f },
                peakEvents = listOf(PeakAcousticEvent(4.1, 2140.0, 0.92f)),
                windFilterApplied = true,
                windClippingDetected = false
            ),
            report = DiagnosticReport(
                headline = "Loose Exhaust Heat Shield Clamp Under Load",
                urgencyLevel = UrgencyLevel.SERVICE_SOON,
                driveabilityVerdict = "Safe for short trips; inspect clamp before long highway drives.",
                pinpointedSourceArea = "Front Y-Pipe Heat Shield",
                audioSummary = "Sharp 2.1 kHz metallic buzz triggered under throttle load.",
                audioCharacteristics = listOf("2.14 kHz metallic buzz", "RPM-linked resonance"),
                visualSummary = "Visible rusted heat shield clamp along front exhaust pipe.",
                visualObservations = listOf("Corroded steel band clamp", "Gap opens under load"),
                timelineMoments = listOf(
                    TimelineMoment(4.1, "Uphill onset", "audio_and_video", "Metallic rattle starts sharply."),
                    TimelineMoment(9.5, "Peak resonance", "audio", "Sustained buzz around 2.2 kHz.")
                ),
                probableCauses = listOf(
                    ProbableCause(
                        name = "Rusted Heat Shield Clamp",
                        system = "Exhaust",
                        likelihoodPercent = 82,
                        explanation = "Steel strap rusted loose and rattles against the pipe under load.",
                        audioEvidence = "2.14 kHz metallic resonance.",
                        visualEvidence = "Corroded clamp on exhaust flange.",
                        diyCostRange = "$8–$15",
                        shopCostRange = "$75–$140",
                        difficulty = "Easy"
                    ),
                    ProbableCause(
                        name = "Worn Exhaust Manifold Donut Gasket",
                        system = "Exhaust",
                        likelihoodPercent = 12,
                        explanation = "Compression ring allows micro-vibration under heavy engine torque.",
                        audioEvidence = "Slight exhaust flutter.",
                        visualEvidence = "Soot line near joint.",
                        diyCostRange = "$20–$45",
                        shopCostRange = "$150–$320",
                        difficulty = "Moderate"
                    ),
                    ProbableCause(
                        name = "Loose Catalyst Internal Substrate",
                        system = "Emissions",
                        likelihoodPercent = 6,
                        explanation = "Ceramic core can rattle inside housing at resonant RPM.",
                        audioEvidence = "Dry metallic clatter.",
                        visualEvidence = "Converter housing intact.",
                        diyCostRange = "$250–$600",
                        shopCostRange = "$700–$1,500",
                        difficulty = "Advanced"
                    )
                ),
                troubleshootingSteps = listOf(
                    TroubleshootingStep(
                        stepNumber = 1,
                        title = "Cold Tap Test Along Heat Shields",
                        instructions = "Once exhaust is cool, support safely on jack stands and tap shields gently.",
                        ifConfirmed = "Install a stainless steel worm-gear hose clamp around the shield.",
                        ifRuledOut = "Check manifold flange bolts and flex pipe mesh.",
                        safetyNote = "Never crawl under a vehicle supported only by a floor jack."
                    ),
                    TroubleshootingStep(
                        stepNumber = 2,
                        title = "Inspect Flange Bolts & Hangers",
                        instructions = "Wiggle exhaust system sideways by hand while cold to locate play.",
                        ifConfirmed = "Tighten spring bolts or replace torn rubber isolator hanger.",
                        ifRuledOut = "Capture another clip while stationary revving in Park.",
                        safetyNote = "Ensure parking brake is locked and wheels are chocked."
                    )
                ),
                followUpRecordingTips = listOf("Record stationary rev to 2,500 RPM from beside front wheel well.")
            ),
            interactionId = "inst-int-1",
            modelUsed = "gemini-4-hydrogen",
            checkedSteps = setOf(1),
            chatMessages = listOf(
                ChatMessage("c1", "user", "What size stainless clamp fits best?", 1797206410000L),
                ChatMessage("c2", "model", "A 3.5-inch to 4.5-inch 304 stainless worm-gear clamp usually fits cleanly.", 1797206420000L)
            )
        )

        val pdfFile = ReportPdfGenerator.generatePdf(context, session)
        try {
            assertTrue("PDF file should exist", pdfFile.exists())
            assertTrue("PDF file should be > 3KB, was ${pdfFile.length()}", pdfFile.length() > 3000L)

            val header = pdfFile.inputStream().use {
                val buf = ByteArray(5)
                it.read(buf)
                String(buf, Charsets.US_ASCII)
            }
            assertTrue("Expected %PDF- header, got $header", header == "%PDF-")

            val pfd = ParcelFileDescriptor.open(pdfFile, ParcelFileDescriptor.MODE_READ_ONLY)
            pfd.use {
                PdfRenderer(it).use { renderer ->
                    assertTrue(
                        "Expected multi-page PDF (>= 2 pages), got ${renderer.pageCount}",
                        renderer.pageCount >= 2
                    )
                }
            }

            val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", pdfFile)
            assertTrue("Expected content:// URI, got $uri", uri.scheme == "content")
        } finally {
            pdfFile.delete()
            thumbFile.delete()
        }
    }
}
