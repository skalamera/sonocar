package com.sonocar.app.ui.screens

import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.annotation.OptIn
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.slideInVertically
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.automirrored.rounded.VolumeOff
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.GraphicEq
import androidx.compose.material.icons.rounded.Replay
import androidx.compose.material.icons.rounded.Videocam
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.RawResourceDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import com.sonocar.app.R
import com.sonocar.app.ui.components.CyanGradientButton
import com.sonocar.app.ui.theme.CyanPrimary
import com.sonocar.app.ui.theme.CyanSoft
import com.sonocar.app.ui.theme.TextSecondary
import kotlinx.coroutines.delay

private val RevealBg = Color(0xFF030A10)
private const val REVEAL_CTA_MS = 3350L

@OptIn(UnstableApi::class, ExperimentalLayoutApi::class)
@Composable
fun LandingRevealScreen(
    onEnterApp: () -> Unit
) {
    val context = LocalContext.current
    var muted by remember { mutableStateOf(false) }
    var showLandingCta by remember { mutableStateOf(false) }
    var videoEnded by remember { mutableStateOf(false) }
    var useStaticFallback by remember { mutableStateOf(false) }

    val exoPlayer = remember {
        ExoPlayer.Builder(context).build().apply {
            val uri = RawResourceDataSource.buildRawResourceUri(R.raw.sonocar_logo_reveal)
            setMediaItem(MediaItem.fromUri(uri))
            repeatMode = Player.REPEAT_MODE_OFF
            playWhenReady = true
            prepare()
        }
    }

    DisposableEffect(exoPlayer) {
        val listener = object : Player.Listener {
            override fun onPlaybackStateChanged(playbackState: Int) {
                if (playbackState == Player.STATE_ENDED) {
                    videoEnded = true
                    showLandingCta = true
                }
            }

            override fun onPlayerError(error: PlaybackException) {
                useStaticFallback = true
                videoEnded = true
                showLandingCta = true
            }
        }
        exoPlayer.addListener(listener)
        onDispose {
            exoPlayer.removeListener(listener)
            exoPlayer.release()
        }
    }

    LaunchedEffect(exoPlayer) {
        while (!showLandingCta) {
            if (exoPlayer.currentPosition >= REVEAL_CTA_MS) {
                showLandingCta = true
                break
            }
            delay(80)
        }
    }

    // Safety timer so CTA always appears even if hardware decoder stalls
    LaunchedEffect(Unit) {
        delay(4500L)
        showLandingCta = true
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(RevealBg)
    ) {
        if (useStaticFallback) {
            Image(
                painter = painterResource(id = R.drawable.logo_reveal_end_frame),
                contentDescription = "SonoCar AI Vehicle Diagnostics",
                modifier = Modifier.fillMaxSize(),
                contentScale = ContentScale.Crop
            )
        } else {
            AndroidView(
                factory = { ctx ->
                    PlayerView(ctx).apply {
                        player = exoPlayer
                        useController = false
                        resizeMode = AspectRatioFrameLayout.RESIZE_MODE_ZOOM
                        setShutterBackgroundColor(android.graphics.Color.parseColor("#030A10"))
                        layoutParams = FrameLayout.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.MATCH_PARENT
                        )
                    }
                },
                update = { pv ->
                    if (pv.player !== exoPlayer) {
                        pv.player = exoPlayer
                    }
                },
                modifier = Modifier.fillMaxSize()
            )
        }

        // Top HUD controls (Mute/Replay & Skip)
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .align(Alignment.TopCenter)
                .safeDrawingPadding()
                .padding(horizontal = 16.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            if (videoEnded) {
                GlassTopPill(
                    label = "Replay",
                    icon = Icons.Rounded.Replay,
                    onClick = {
                        useStaticFallback = false
                        videoEnded = false
                        showLandingCta = false
                        exoPlayer.seekTo(0L)
                        exoPlayer.playWhenReady = true
                    }
                )
            } else {
                GlassTopPill(
                    label = if (muted) "Sound Off" else "Sound On",
                    icon = if (muted) Icons.AutoMirrored.Rounded.VolumeOff else Icons.AutoMirrored.Rounded.VolumeUp,
                    onClick = {
                        val next = !muted
                        muted = next
                        exoPlayer.volume = if (next) 0f else 1f
                    }
                )
            }

            if (!showLandingCta) {
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(20.dp))
                        .background(Color(0xB806131E))
                        .border(1.dp, Color.White.copy(alpha = 0.16f), RoundedCornerShape(20.dp))
                        .clickable {
                            exoPlayer.pause()
                            videoEnded = true
                            showLandingCta = true
                        }
                        .padding(horizontal = 14.dp, vertical = 7.dp)
                ) {
                    Text(
                        text = "Skip",
                        style = MaterialTheme.typography.labelMedium,
                        color = TextSecondary,
                        fontWeight = FontWeight.SemiBold
                    )
                }
            }
        }

        // Bottom landing overlay over the reflective dark floor below AI VEHICLE DIAGNOSTICS
        AnimatedVisibility(
            visible = showLandingCta,
            enter = fadeIn() + slideInVertically(initialOffsetY = { it / 4 }),
            modifier = Modifier
                .fillMaxWidth()
                .align(Alignment.BottomCenter)
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(
                        Brush.verticalGradient(
                            colors = listOf(
                                Color.Transparent,
                                RevealBg.copy(alpha = 0.85f),
                                RevealBg
                            )
                        )
                    )
                    .safeDrawingPadding()
                    .padding(horizontal = 20.dp, vertical = 22.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    RevealCapabilityChip("Audio FFT", Icons.Rounded.GraphicEq)
                    RevealCapabilityChip("Video Vision", Icons.Rounded.Videocam)
                    RevealCapabilityChip("AI Mechanic", Icons.Rounded.AutoAwesome)
                }

                Spacer(Modifier.height(16.dp))

                CyanGradientButton(
                    text = "Enter SonoCar",
                    icon = Icons.AutoMirrored.Rounded.ArrowForward,
                    onClick = onEnterApp
                )

                Spacer(Modifier.height(10.dp))

                Text(
                    text = "Pinpoint car noises with audio spectrum & video AI.",
                    style = MaterialTheme.typography.bodySmall,
                    color = TextSecondary,
                    textAlign = TextAlign.Center
                )
            }
        }
    }
}

@Composable
private fun GlassTopPill(
    label: String,
    icon: ImageVector,
    onClick: () -> Unit
) {
    Row(
        modifier = Modifier
            .clip(RoundedCornerShape(20.dp))
            .background(Color(0xB806131E))
            .border(1.dp, CyanPrimary.copy(alpha = 0.35f), RoundedCornerShape(20.dp))
            .clickable { onClick() }
            .padding(horizontal = 12.dp, vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = CyanPrimary,
            modifier = Modifier.size(16.dp)
        )
        Spacer(Modifier.width(6.dp))
        Text(
            text = label,
            style = MaterialTheme.typography.labelMedium,
            color = CyanSoft,
            fontWeight = FontWeight.SemiBold
        )
    }
}

@Composable
private fun RevealCapabilityChip(
    label: String,
    icon: ImageVector
) {
    Row(
        modifier = Modifier
            .clip(RoundedCornerShape(20.dp))
            .background(Color(0xCC061826))
            .border(1.dp, CyanPrimary.copy(alpha = 0.32f), RoundedCornerShape(20.dp))
            .padding(horizontal = 11.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = CyanPrimary,
            modifier = Modifier.size(14.dp)
        )
        Spacer(Modifier.width(5.dp))
        Text(
            text = label,
            style = MaterialTheme.typography.labelMedium,
            color = CyanSoft,
            fontWeight = FontWeight.SemiBold
        )
    }
}
