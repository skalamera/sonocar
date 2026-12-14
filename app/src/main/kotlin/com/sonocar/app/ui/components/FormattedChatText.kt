package com.sonocar.app.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sonocar.app.ui.theme.AmberCaution
import com.sonocar.app.ui.theme.CyanPrimary
import com.sonocar.app.ui.theme.ElectricBlue
import com.sonocar.app.ui.theme.HairlineBorder
import com.sonocar.app.ui.theme.TextPrimary
import com.sonocar.app.ui.theme.VoidBlack

private sealed interface ChatUiBlock {
    data class Heading(val level: Int, val text: String) : ChatUiBlock
    data class Paragraph(val text: String) : ChatUiBlock
    data class BulletList(val items: List<Pair<Int, String>>) : ChatUiBlock
    data class OrderedList(val items: List<Pair<String, String>>) : ChatUiBlock
    data class Callout(val isWarning: Boolean, val text: String) : ChatUiBlock
    data class CodeBlock(val code: String) : ChatUiBlock
    data object Divider : ChatUiBlock
}

private val INLINE_TOKEN_REGEX = Regex(
    """(`[^`\n]+`|\*\*[^\n*](?:[\s\S]*?[^\n*])?\*\*|__[^\n_](?:[\s\S]*?[^\n_])?__|\[[^\]\n]+\]\(https?://[^\s)]+\)|\*[^*\s][^*\n]*?\*)"""
)

private val WARNING_PREFIX_REGEX = Regex(
    """^(?:\*\*\s*)?(?:safety\s+warning|warning|caution)\s*:(?:\s*\*\*)?""",
    RegexOption.IGNORE_CASE
)

private val HEADING_REGEX = Regex("""^(#{1,4})\s+(.+)$""")
private val BULLET_REGEX = Regex("""^(\s*)(?:[*-]|•)\s+(.+)$""")
private val ORDERED_REGEX = Regex("""^\s*(\d+)[.)]\s+(.+)$""")
private val DIVIDER_REGEX = Regex("""^[-*_]{3,}$""")

private fun appendInlineStyled(
    builder: AnnotatedString.Builder,
    text: String,
    depth: Int = 0
) {
    if (text.isEmpty()) return
    if (depth > 3) {
        builder.append(text)
        return
    }
    var lastIdx = 0
    for (match in INLINE_TOKEN_REGEX.findAll(text)) {
        if (match.range.first > lastIdx) {
            builder.append(text.substring(lastIdx, match.range.first))
        }
        val raw = match.value
        when {
            raw.startsWith("`") && raw.endsWith("`") && raw.length >= 2 -> {
                builder.pushStyle(
                    SpanStyle(
                        fontFamily = FontFamily.Monospace,
                        color = ElectricBlue,
                        background = VoidBlack.copy(alpha = 0.55f),
                        fontSize = 13.sp
                    )
                )
                builder.append(" ${raw.substring(1, raw.length - 1)} ")
                builder.pop()
            }
            (raw.startsWith("**") && raw.endsWith("**")) ||
                (raw.startsWith("__") && raw.endsWith("__")) -> {
                builder.pushStyle(SpanStyle(fontWeight = FontWeight.SemiBold, color = Color.White))
                appendInlineStyled(builder, raw.substring(2, raw.length - 2), depth + 1)
                builder.pop()
            }
            raw.startsWith("*") && raw.endsWith("*") && raw.length >= 2 -> {
                builder.pushStyle(SpanStyle(fontStyle = FontStyle.Italic))
                appendInlineStyled(builder, raw.substring(1, raw.length - 1), depth + 1)
                builder.pop()
            }
            raw.startsWith("[") -> {
                val label = raw.substringAfter("[").substringBefore("]")
                builder.pushStyle(
                    SpanStyle(
                        color = CyanPrimary,
                        fontWeight = FontWeight.Medium,
                        textDecoration = TextDecoration.Underline
                    )
                )
                builder.append(label)
                builder.pop()
            }
            else -> builder.append(raw)
        }
        lastIdx = match.range.last + 1
    }
    if (lastIdx < text.length) {
        builder.append(text.substring(lastIdx))
    }
}

fun parseInlineAnnotatedString(text: String): AnnotatedString = buildAnnotatedString {
    appendInlineStyled(this, text)
}

private fun isBlockBoundary(line: String): Boolean {
    val trimmed = line.trim()
    return HEADING_REGEX.matches(trimmed) ||
        trimmed.startsWith("```") ||
        trimmed.startsWith(">") ||
        BULLET_REGEX.matches(line) ||
        ORDERED_REGEX.matches(line) ||
        DIVIDER_REGEX.matches(trimmed) ||
        WARNING_PREFIX_REGEX.containsMatchIn(trimmed)
}

private fun parseChatBlocks(raw: String): List<ChatUiBlock> {
    val lines = raw.replace("\r\n", "\n").trim().split("\n")
    if (lines.isEmpty() || (lines.size == 1 && lines[0].isEmpty())) return emptyList()

    val blocks = mutableListOf<ChatUiBlock>()
    var i = 0
    while (i < lines.size) {
        val line = lines[i]
        val trimmed = line.trim()
        if (trimmed.isEmpty()) {
            i++
            continue
        }

        if (trimmed.startsWith("```")) {
            val codeLines = mutableListOf<String>()
            i++
            while (i < lines.size && !lines[i].trim().startsWith("```")) {
                codeLines.add(lines[i])
                i++
            }
            if (i < lines.size) i++
            blocks.add(ChatUiBlock.CodeBlock(codeLines.joinToString("\n")))
            continue
        }

        if (DIVIDER_REGEX.matches(trimmed)) {
            blocks.add(ChatUiBlock.Divider)
            i++
            continue
        }

        HEADING_REGEX.matchEntire(trimmed)?.let { m ->
            blocks.add(ChatUiBlock.Heading(m.groupValues[1].length.coerceAtMost(3), m.groupValues[2].trim()))
            i++
            return@let
        }?.also { continue }

        if (trimmed.startsWith(">")) {
            val quoteLines = mutableListOf<String>()
            while (i < lines.size && lines[i].trim().startsWith(">")) {
                quoteLines.add(lines[i].trim().removePrefix(">").trim())
                i++
            }
            val joined = quoteLines.joinToString(" ").trim()
            if (joined.isNotEmpty()) {
                val warn = WARNING_PREFIX_REGEX.containsMatchIn(joined) || joined.contains("safety", ignoreCase = true)
                blocks.add(ChatUiBlock.Callout(warn, joined))
            }
            continue
        }

        if (BULLET_REGEX.matches(line)) {
            val items = mutableListOf<Pair<Int, String>>()
            while (i < lines.size) {
                val m = BULLET_REGEX.matchEntire(lines[i]) ?: break
                val indent = if (m.groupValues[1].length >= 2) 1 else 0
                items.add(indent to m.groupValues[2].trim())
                i++
            }
            blocks.add(ChatUiBlock.BulletList(items))
            continue
        }

        if (ORDERED_REGEX.matches(line)) {
            val items = mutableListOf<Pair<String, String>>()
            while (i < lines.size) {
                val m = ORDERED_REGEX.matchEntire(lines[i]) ?: break
                items.add(m.groupValues[1] to m.groupValues[2].trim())
                i++
            }
            blocks.add(ChatUiBlock.OrderedList(items))
            continue
        }

        if (WARNING_PREFIX_REGEX.containsMatchIn(trimmed)) {
            val parts = mutableListOf(trimmed)
            i++
            while (i < lines.size && lines[i].trim().isNotEmpty() && !isBlockBoundary(lines[i])) {
                parts.add(lines[i].trim())
                i++
            }
            blocks.add(ChatUiBlock.Callout(isWarning = true, text = parts.joinToString(" ")))
            continue
        }

        val para = mutableListOf(trimmed)
        i++
        while (i < lines.size && lines[i].trim().isNotEmpty() && !isBlockBoundary(lines[i])) {
            para.add(lines[i].trim())
            i++
        }
        blocks.add(ChatUiBlock.Paragraph(para.joinToString(" ")))
    }
    return blocks
}

@Composable
fun FormattedChatText(
    text: String,
    modifier: Modifier = Modifier
) {
    val blocks = remember(text) { parseChatBlocks(text) }
    if (blocks.isEmpty()) {
        Text(
            text = text,
            style = MaterialTheme.typography.bodyMedium,
            color = TextPrimary,
            modifier = modifier
        )
        return
    }

    Column(
        modifier = modifier,
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        blocks.forEachIndexed { idx, block ->
            when (block) {
                is ChatUiBlock.Heading -> {
                    if (idx > 0) Spacer(Modifier.height(2.dp))
                    Text(
                        text = parseInlineAnnotatedString(block.text),
                        style = when (block.level) {
                            1 -> MaterialTheme.typography.titleMedium
                            2 -> MaterialTheme.typography.titleSmall
                            else -> MaterialTheme.typography.labelLarge
                        },
                        fontWeight = FontWeight.Bold,
                        color = if (block.level >= 3) CyanPrimary else Color.White
                    )
                }

                is ChatUiBlock.Paragraph -> {
                    Text(
                        text = parseInlineAnnotatedString(block.text),
                        style = MaterialTheme.typography.bodyMedium.copy(lineHeight = 22.sp),
                        color = TextPrimary.copy(alpha = 0.92f)
                    )
                }

                is ChatUiBlock.BulletList -> {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        block.items.forEach { (indent, itemText) ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(start = if (indent > 0) 14.dp else 0.dp),
                                verticalAlignment = Alignment.Top
                            ) {
                                Box(
                                    modifier = Modifier
                                        .padding(top = 8.dp)
                                        .size(6.dp)
                                        .clip(CircleShape)
                                        .background(CyanPrimary)
                                )
                                Spacer(Modifier.width(10.dp))
                                Text(
                                    text = parseInlineAnnotatedString(itemText),
                                    style = MaterialTheme.typography.bodyMedium.copy(lineHeight = 22.sp),
                                    color = TextPrimary.copy(alpha = 0.92f),
                                    modifier = Modifier.weight(1f)
                                )
                            }
                        }
                    }
                }

                is ChatUiBlock.OrderedList -> {
                    Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
                        block.items.forEach { (num, itemText) ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.Top
                            ) {
                                Text(
                                    text = "$num.",
                                    style = MaterialTheme.typography.bodyMedium,
                                    fontWeight = FontWeight.Bold,
                                    color = CyanPrimary,
                                    textAlign = TextAlign.End,
                                    modifier = Modifier.width(24.dp)
                                )
                                Spacer(Modifier.width(8.dp))
                                Text(
                                    text = parseInlineAnnotatedString(itemText),
                                    style = MaterialTheme.typography.bodyMedium.copy(lineHeight = 22.sp),
                                    color = TextPrimary.copy(alpha = 0.92f),
                                    modifier = Modifier.weight(1f)
                                )
                            }
                        }
                    }
                }

                is ChatUiBlock.Callout -> {
                    val accent = if (block.isWarning) AmberCaution else CyanPrimary
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(accent.copy(alpha = 0.12f))
                            .border(1.dp, accent.copy(alpha = 0.38f), RoundedCornerShape(12.dp))
                            .padding(11.dp),
                        verticalAlignment = Alignment.Top
                    ) {
                        Icon(
                            imageVector = if (block.isWarning) Icons.Rounded.WarningAmber else Icons.Rounded.Info,
                            contentDescription = null,
                            tint = accent,
                            modifier = Modifier
                                .padding(top = 2.dp)
                                .size(17.dp)
                        )
                        Spacer(Modifier.width(9.dp))
                        Text(
                            text = parseInlineAnnotatedString(block.text),
                            style = MaterialTheme.typography.bodySmall.copy(lineHeight = 19.sp),
                            color = TextPrimary,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }

                is ChatUiBlock.CodeBlock -> {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(VoidBlack.copy(alpha = 0.85f))
                            .border(1.dp, HairlineBorder, RoundedCornerShape(12.dp))
                            .padding(10.dp)
                    ) {
                        Text(
                            text = block.code,
                            style = MaterialTheme.typography.bodySmall.copy(fontFamily = FontFamily.Monospace),
                            color = TextPrimary
                        )
                    }
                }

                ChatUiBlock.Divider -> {
                    HorizontalDivider(color = HairlineBorder, modifier = Modifier.padding(vertical = 2.dp))
                }
            }
        }
    }
}
