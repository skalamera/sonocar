package com.sonocar.app.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val SonoCarCyanColorScheme = darkColorScheme(
    primary = CyanPrimary,
    onPrimary = OnCyan,
    primaryContainer = CyanDeep,
    onPrimaryContainer = CyanSoft,
    secondary = ElectricBlue,
    onSecondary = OnCyan,
    secondaryContainer = Color(0xFF0C4A6E),
    onSecondaryContainer = CyanSoft,
    tertiary = IndigoPulse,
    onTertiary = Color(0xFF1E1B4B),
    background = VoidBlack,
    onBackground = TextPrimary,
    surface = GlassSurface,
    onSurface = TextPrimary,
    surfaceVariant = GlassSurfaceElevated,
    onSurfaceVariant = TextSecondary,
    outline = HairlineBorder,
    outlineVariant = Color(0xFF162030),
    error = CrimsonDanger,
    onError = Color.White
)

@Composable
fun SonoCarTheme(
    content: @Composable () -> Unit
) {
    MaterialTheme(
        colorScheme = SonoCarCyanColorScheme,
        typography = Typography,
        content = content
    )
}
