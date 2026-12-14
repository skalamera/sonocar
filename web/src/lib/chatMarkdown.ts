export type InlineToken =
  | { type: "text"; text: string }
  | { type: "bold"; children: InlineToken[] }
  | { type: "italic"; children: InlineToken[] }
  | { type: "code"; text: string }
  | { type: "link"; label: string; url: string };

export type ChatBlock =
  | { type: "heading"; level: 1 | 2 | 3; text: string }
  | { type: "paragraph"; text: string }
  | { type: "bulletList"; items: Array<{ text: string; indent: number }> }
  | { type: "orderedList"; items: Array<{ number: string; text: string }> }
  | { type: "callout"; kind: "warning" | "info"; text: string }
  | { type: "codeBlock"; code: string }
  | { type: "divider" };

const INLINE_RE =
  /(`[^`\n]+`|\*\*[^\n*](?:[\s\S]*?[^\n*])?\*\*|__[^\n_](?:[\s\S]*?[^\n_])?__|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|\*[^*\s][^*\n]*?\*|(?<![a-zA-Z0-9])_[^_\s][^_\n]*?_(?![a-zA-Z0-9]))/g;

export function parseInlineTokens(text: string, depth = 0): InlineToken[] {
  if (!text) return [];
  if (depth > 3) return [{ type: "text", text }];

  const tokens: InlineToken[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(INLINE_RE)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      tokens.push({ type: "text", text: text.slice(lastIndex, idx) });
    }
    const raw = match[0];

    if (raw.startsWith("`") && raw.endsWith("`") && raw.length >= 2) {
      tokens.push({ type: "code", text: raw.slice(1, -1) });
    } else if (
      (raw.startsWith("**") && raw.endsWith("**")) ||
      (raw.startsWith("__") && raw.endsWith("__"))
    ) {
      tokens.push({
        type: "bold",
        children: parseInlineTokens(raw.slice(2, -2), depth + 1),
      });
    } else if (
      (raw.startsWith("*") && raw.endsWith("*")) ||
      (raw.startsWith("_") && raw.endsWith("_"))
    ) {
      tokens.push({
        type: "italic",
        children: parseInlineTokens(raw.slice(1, -1), depth + 1),
      });
    } else if (raw.startsWith("[")) {
      const linkMatch = /^\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(raw);
      if (linkMatch) {
        tokens.push({ type: "link", label: linkMatch[1], url: linkMatch[2] });
      } else {
        tokens.push({ type: "text", text: raw });
      }
    } else {
      tokens.push({ type: "text", text: raw });
    }

    lastIndex = idx + raw.length;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: "text", text: text.slice(lastIndex) });
  }

  return tokens;
}

const WARNING_PREFIX_RE = /^(?:\*\*\s*)?(?:safety\s+warning|warning|caution)\s*:(?:\s*\*\*)?/i;

export function parseChatBlocks(raw: string): ChatBlock[] {
  const normalized = raw.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  const lines = normalized.split("\n");
  const blocks: ChatBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith("```")) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push({ type: "codeBlock", code: codeLines.join("\n") });
      continue;
    }

    // Horizontal divider
    if (/^[-*_]{3,}$/.test(trimmed)) {
      blocks.push({ type: "divider" });
      i++;
      continue;
    }

    // Headings
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = Math.min(3, headingMatch[1].length) as 1 | 2 | 3;
      blocks.push({ type: "heading", level, text: headingMatch[2].trim() });
      i++;
      continue;
    }

    // Blockquotes / callouts
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      const combined = quoteLines.join(" ").trim();
      if (combined) {
        const isWarn = WARNING_PREFIX_RE.test(combined) || /\bsafety\b/i.test(combined);
        blocks.push({
          type: "callout",
          kind: isWarn ? "warning" : "info",
          text: combined,
        });
      }
      continue;
    }

    // Bulleted list (*, -, •)
    if (/^\s*(?:[*-]|•)\s+.+$/.test(line)) {
      const items: Array<{ text: string; indent: number }> = [];
      while (i < lines.length) {
        const m = /^(\s*)(?:[*-]|•)\s+(.+)$/.exec(lines[i]);
        if (!m) break;
        const indent = m[1].length >= 2 ? 1 : 0;
        items.push({ text: m[2].trim(), indent });
        i++;
      }
      blocks.push({ type: "bulletList", items });
      continue;
    }

    // Ordered list (1. / 1))
    if (/^\s*\d+[.)]\s+.+$/.test(line)) {
      const items: Array<{ number: string; text: string }> = [];
      while (i < lines.length) {
        const m = /^\s*(\d+)[.)]\s+(.+)$/.exec(lines[i]);
        if (!m) break;
        items.push({ number: m[1], text: m[2].trim() });
        i++;
      }
      blocks.push({ type: "orderedList", items });
      continue;
    }

    // Standalone Safety / Warning callout paragraph
    if (WARNING_PREFIX_RE.test(trimmed)) {
      const paraLines = [trimmed];
      i++;
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^(#{1,4}\s+|```|>|\s*(?:[*-]|•|\d+[.)])\s+|[-*_]{3,}$)/.test(lines[i])
      ) {
        paraLines.push(lines[i].trim());
        i++;
      }
      blocks.push({
        type: "callout",
        kind: "warning",
        text: paraLines.join(" "),
      });
      continue;
    }

    // Standard paragraph merging consecutive plain lines
    const paraLines = [trimmed];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,4}\s+|```|>|\s*(?:[*-]|•|\d+[.)])\s+|[-*_]{3,}$)/.test(lines[i]) &&
      !WARNING_PREFIX_RE.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    blocks.push({ type: "paragraph", text: paraLines.join(" ") });
  }

  return blocks;
}
