package com.sonocar.app.model

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class VehicleKnowledgeRegistryTest {

    @Test
    fun `matches 2003 CL 600 variants with M275 C215 dossier`() {
        val v1 = VehicleProfile(year = "2003", make = "Mercedes-Benz", model = "CL 600")
        val d1 = VehicleKnowledgeRegistry.match(v1)
        assertNotNull(d1)
        assertEquals("mercedes-c215-cl600-m275", d1!!.id)
        assertTrue(d1.engineCode.contains("M275"))

        val v2 = VehicleProfile(year = "2003", make = "Mercedes", model = "CL600")
        val d2 = VehicleKnowledgeRegistry.match(v2)
        assertNotNull(d2)
        assertEquals("mercedes-c215-cl600-m275", d2!!.id)

        val promptBlock = VehicleKnowledgeRegistry.formatForPrompt(d1)
        assertTrue(promptBlock.contains("ABC Pulsation Damper"))
        assertTrue(promptBlock.contains("A2203270215"))
    }

    @Test
    fun `does not false-match unrelated models`() {
        val honda = VehicleProfile(year = "2012", make = "Honda", model = "Civic")
        assertNull(VehicleKnowledgeRegistry.match(honda))

        val unknown = VehicleProfile()
        assertNull(VehicleKnowledgeRegistry.match(unknown))
    }

    @Test
    fun `VehicleProfile displayName and summaryLine handle trim and new fields cleanly`() {
        val profile = VehicleProfile(
            id = "car-1",
            year = "2003",
            make = "Mercedes-Benz",
            model = "CL 600",
            trim = "C215 Biturbo",
            engine = "5.5L V12",
            mileage = "133,000"
        )
        assertEquals("2003 Mercedes-Benz CL 600 C215 Biturbo", profile.displayName())
        assertTrue(profile.summaryLine().contains("5.5L V12"))
        assertTrue(profile.summaryLine().contains("133,000 mi"))
    }
}
