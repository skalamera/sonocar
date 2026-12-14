import { describe, expect, it } from "vitest";
import {
  parseChatBlocks,
  parseInlineTokens,
  type InlineToken,
} from "@/lib/chatMarkdown";

function flattenText(tokens: InlineToken[]): string {
  return tokens
    .map((t) => {
      if (t.type === "text" || t.type === "code") return t.text;
      if (t.type === "link") return t.label;
      return flattenText(t.children);
    })
    .join("");
}

describe("chatMarkdown", () => {
  it("parses Gemini-style mechanic responses into headings, bullets, numbered steps, and bold/code tokens", () => {
    const sample = `Yes, a failing pulley—**can** cause a high-pitched squeal like this.

Here is how it fits:

* **Why it's possible:** A failing **front shaft bearing** on the power steering pump produces 3.1-6.4 kHz squeal.
* **Why it's less likely than an idler:** Pure *hydraulic pump* whines sit lower in frequency and use \`CHF 11S\`.

### Quick Checks to Confirm or Rule It Out

1. **Confirm you have a hydraulic pump:** Look under the hood near the serpentine belt.
2. **Do a steering load test:** Listen while turning wheel at idle.

Safety Warning: Keep hands clear of moving serpentine belts while inspecting at idle.`;

    const blocks = parseChatBlocks(sample);

    expect(blocks.map((b) => b.type)).toEqual([
      "paragraph",
      "paragraph",
      "bulletList",
      "heading",
      "orderedList",
      "callout",
    ]);

    const bulletBlock = blocks[2];
    expect(bulletBlock.type).toBe("bulletList");
    if (bulletBlock.type === "bulletList") {
      expect(bulletBlock.items).toHaveLength(2);
      const tokens0 = parseInlineTokens(bulletBlock.items[0].text);
      expect(tokens0[0].type).toBe("bold");
      expect(flattenText(tokens0)).not.toContain("**");

      const tokens1 = parseInlineTokens(bulletBlock.items[1].text);
      expect(tokens1.some((t) => t.type === "italic")).toBe(true);
      expect(tokens1.some((t) => t.type === "code" && t.text === "CHF 11S")).toBe(
        true
      );
    }

    const heading = blocks[3];
    expect(heading).toEqual({
      type: "heading",
      level: 3,
      text: "Quick Checks to Confirm or Rule It Out",
    });

    const ordered = blocks[4];
    expect(ordered.type).toBe("orderedList");
    if (ordered.type === "orderedList") {
      expect(ordered.items).toHaveLength(2);
      expect(ordered.items[0].number).toBe("1");
      expect(flattenText(parseInlineTokens(ordered.items[0].text))).not.toContain(
        "**"
      );
    }

    const callout = blocks[5];
    expect(callout.type).toBe("callout");
    if (callout.type === "callout") {
      expect(callout.kind).toBe("warning");
    }
  });

  it("preserves snake_case identifiers without turning underscores into italics", () => {
    const tokens = parseInlineTokens("Check variable foo_bar_baz and *real italic*.");
    expect(flattenText(tokens)).toBe("Check variable foo_bar_baz and real italic.");
    expect(tokens.some((t) => t.type === "italic")).toBe(true);
    expect(
      tokens.some((t) => t.type === "text" && t.text.includes("foo_bar_baz"))
    ).toBe(true);
  });
});
