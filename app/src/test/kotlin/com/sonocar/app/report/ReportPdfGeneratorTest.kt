package com.sonocar.app.report

import com.sonocar.app.model.DiagnosticSession
import com.sonocar.app.model.VehicleProfile
import org.junit.Assert.assertTrue
import org.junit.Test

class ReportPdfGeneratorTest {

    @Test
    fun `buildPdfFileName sanitizes vehicle display name and ends cleanly`() {
        val session = DiagnosticSession(
            id = "s-1",
            createdAtMs = 1797206400000L, // Dec 13, 2026
            videoFilePath = "/tmp/clip.mp4",
            vehicle = VehicleProfile(year = "2012", make = "Honda/Acura", model = "Civic Si (2.4L)")
        )

        val fileName = ReportPdfGenerator.buildPdfFileName(session)
        assertTrue(fileName.startsWith("SonoCar-2012-honda-acura-civic-si-2-4l"))
        assertTrue(fileName.endsWith(".pdf"))
        assertTrue(!fileName.contains(" "))
        assertTrue(!fileName.contains("/"))
    }

    @Test
    fun `buildPdfFileName falls back cleanly for unspecified vehicle`() {
        val session = DiagnosticSession(
            id = "s-2",
            createdAtMs = 1797206400000L,
            videoFilePath = "/tmp/clip.mp4",
            vehicle = VehicleProfile()
        )

        val fileName = ReportPdfGenerator.buildPdfFileName(session)
        assertTrue(fileName.startsWith("SonoCar-Diagnostic-Report-"))
        assertTrue(fileName.endsWith(".pdf"))
    }
}
