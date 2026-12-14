"use client";

import { AlertTriangle, Info } from "lucide-react";
import {
  parseChatBlocks,
  parseInlineTokens,
  type InlineToken,
} from "@/lib/chatMarkdown";

function renderInline(tokens: InlineToken[], keyPrefix: string) {
  return tokens.map((tok, i) => {
    const key = `${keyPrefix}-${i}`;
    switch (tok.type) {
      case "text":
        return <span key={key}>{tok.text}</span>;
      case "bold":
        return (
          <strong key={key} className="font-semibold text-white">
            {renderInline(tok.children, key)}
          </strong>
        );
      case "italic":
        return (
          <em key={key} className="italic text-[#E2E8F0]">
            {renderInline(tok.children, key)}
          </em>
        );
      case "code":
        return (
          <code
            key={key}
            className="rounded-md border border-[#1E2B3E] bg-[#0B121E] px-1.5 py-0.5 font-mono text-[12px] text-[#38BDF8]"
          >
            {tok.text}
          </code>
        );
      case "link":
        return (
          <a
            key={key}
            href={tok.url}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-[#00E5FF] underline decoration-[#00E5FF]/50 underline-offset-2 hover:text-[#38BDF8]"
          >
            {tok.label}
          </a>
        );
    }
  });
}

export function ChatMessageRenderer({ text }: { text: string }) {
  const blocks = parseChatBlocks(text);

  if (blocks.length === 0) {
    return (
      <p className="text-[14px] leading-[1.62] text-[#E2E8F0]">{text}</p>
    );
  }

  return (
    <div className="space-y-2.5 text-[14px] leading-[1.62] text-[#E2E8F0]">
      {blocks.map((block, bIdx) => {
        const key = `b-${bIdx}`;
        switch (block.type) {
          case "heading": {
            const cls =
              block.level === 1
                ? "mt-3.5 first:mt-0 text-[16px] font-bold tracking-tight text-white"
                : block.level === 2
                  ? "mt-3 first:mt-0 text-[15px] font-bold tracking-tight text-[#F8FAFC]"
                  : "mt-2.5 first:mt-0 text-[13.5px] font-bold uppercase tracking-[0.04em] text-[#00E5FF]";
            return (
              <h4 key={key} className={cls}>
                {renderInline(parseInlineTokens(block.text), key)}
              </h4>
            );
          }

          case "paragraph":
            return (
              <p key={key} className="text-[14px] leading-[1.62] text-[#E2E8F0]">
                {renderInline(parseInlineTokens(block.text), key)}
              </p>
            );

          case "bulletList":
            return (
              <ul key={key} className="space-y-1.5 pl-0.5">
                {block.items.map((item, iIdx) => (
                  <li
                    key={`${key}-${iIdx}`}
                    className={`flex items-start gap-2.5 ${
                      item.indent > 0 ? "pl-4" : ""
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#00E5FF]"
                    />
                    <span className="min-w-0 flex-1 leading-[1.6]">
                      {renderInline(
                        parseInlineTokens(item.text),
                        `${key}-${iIdx}`
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            );

          case "orderedList":
            return (
              <ol key={key} className="space-y-2 pl-0.5">
                {block.items.map((item, iIdx) => (
                  <li
                    key={`${key}-${iIdx}`}
                    className="flex items-start gap-2.5"
                  >
                    <span className="mt-[1px] min-w-[20px] shrink-0 text-right font-mono text-[13px] font-bold text-[#00E5FF]">
                      {item.number}.
                    </span>
                    <span className="min-w-0 flex-1 leading-[1.6]">
                      {renderInline(
                        parseInlineTokens(item.text),
                        `${key}-${iIdx}`
                      )}
                    </span>
                  </li>
                ))}
              </ol>
            );

          case "callout": {
            const isWarn = block.kind === "warning";
            return (
              <div
                key={key}
                className={`flex items-start gap-2.5 rounded-xl border p-3 text-[13px] leading-relaxed ${
                  isWarn
                    ? "border-[#FBBF24]/35 bg-[#FBBF24]/10 text-[#FDE68A]"
                    : "border-[#00E5FF]/30 bg-[#00E5FF]/10 text-[#E0F7FA]"
                }`}
              >
                {isWarn ? (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FBBF24]" />
                ) : (
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#00E5FF]" />
                )}
                <div className="min-w-0 flex-1">
                  {renderInline(parseInlineTokens(block.text), key)}
                </div>
              </div>
            );
          }

          case "codeBlock":
            return (
              <pre
                key={key}
                className="overflow-x-auto rounded-xl border border-[#1E2B3E] bg-[#080D16] p-3 font-mono text-[12px] leading-relaxed text-[#E2E8F0]"
              >
                <code>{block.code}</code>
              </pre>
            );

          case "divider":
            return (
              <hr key={key} className="my-2 border-t border-[#1E2B3E]/80" />
            );
        }
      })}
    </div>
  );
}
